/**
 * Durable storage for mind maps: one JSON document per map on disk.
 *
 * Design notes, because the choice is not arbitrary:
 *
 * - **A directory of files, not a storage domain.** A map is a document a user
 *   may want to read, back up, or diff; one pretty-printed file per map is the
 *   only shape that stays legible outside DSH. It also means a map cannot be
 *   lost to a schema migration in a package this plugin does not own.
 * - **The workspace is a directory level.** The requirement puts maps in a
 *   workspace, not a session, and says they must not leak across workspaces. A
 *   directory per workspace makes that structural rather than a filter someone
 *   can forget.
 * - **Writes are atomic.** A save replaces the file through a temporary file in
 *   the same directory, so a crash mid-write leaves the previous map intact
 *   instead of a truncated one. The requirement calls for "saved content must
 *   survive a reload"; a half-written JSON file would break exactly that.
 * - **Reads tolerate a broken file.** One corrupt map must not make the library
 *   unopenable, so a bad file is reported for that entry and skipped.
 */

import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  LIMITS,
  newNodeId,
  normaliseNodeStyle,
  normaliseNodeTitle,
  validateTree,
  type MindMap,
  type MindMapSummary,
  type MindNode,
} from './types.js'

/** One map file's suffix; anything else in the directory is ignored. */
const SUFFIX = '.json'

/** The on-disk shape. Versioned so a future reader can migrate instead of guess. */
interface StoredMap {
  readonly version: 1
  readonly id: string
  readonly workspaceId: string
  readonly title: string
  readonly nodes: readonly MindNode[]
  readonly createdAt: string
  readonly updatedAt: string
  readonly archived: boolean
}

/** A storage failure with a stable code the route maps onto the wire. */
export class StoreError extends Error {
  constructor(
    readonly code: 'not-found' | 'conflict' | 'too-large' | 'invalid-tree' | 'storage',
    message: string,
  ) {
    super(message)
    this.name = 'StoreError'
  }
}

/** Whether an unknown error is a missing file. */
function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
}

/** The directory one workspace's maps live in. */
function workspaceDir(root: string, workspaceId: string): string {
  // The id is a generated uuid, but a caller controls the string on the wire.
  // Rejecting separators and dot segments keeps every write inside `root`
  // without needing to canonicalise paths.
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(workspaceId)) {
    throw new StoreError('storage', `invalid workspace id ${JSON.stringify(workspaceId)}`)
  }
  return join(root, workspaceId)
}

/** The file one map lives in. */
function mapPath(root: string, workspaceId: string, id: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    throw new StoreError('not-found', `invalid map id ${JSON.stringify(id)}`)
  }
  return join(workspaceDir(root, workspaceId), `${id}${SUFFIX}`)
}

/** Validate and narrow a stored document read back from disk. */
function decode(raw: unknown, fallbackId: string): StoredMap | null {
  if (typeof raw !== 'object' || raw === null) return null
  const record = raw as Record<string, unknown>
  if (record.version !== 1) return null
  if (typeof record.id !== 'string' || record.id === '') return null
  if (typeof record.workspaceId !== 'string') return null
  if (typeof record.title !== 'string') return null
  if (!Array.isArray(record.nodes)) return null
  const nodes: MindNode[] = []
  for (const entry of record.nodes) {
    if (typeof entry !== 'object' || entry === null) return null
    const node = entry as Record<string, unknown>
    if (typeof node.id !== 'string' || typeof node.title !== 'string') return null
    const parentId = node.parentId === null || typeof node.parentId === 'string' ? node.parentId : null
    const style = normaliseNodeStyle(node.style)
    const decoded: MindNode = {
      id: node.id,
      title: node.title,
      note: typeof node.note === 'string' ? node.note : '',
      parentId,
      order: typeof node.order === 'number' && Number.isFinite(node.order) ? node.order : 0,
      collapsed: node.collapsed === true,
      source: decodeSource(node.source),
      ...(style === undefined ? {} : { style }),
    }
    nodes.push(decoded)
  }
  if (validateTree(nodes) !== null) return null
  const now = new Date().toISOString()
  return {
    version: 1,
    // The file name is the identity; a disagreeing field is a stale copy.
    id: fallbackId,
    workspaceId: record.workspaceId,
    title: record.title,
    nodes,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : now,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : now,
    archived: record.archived === true,
  }
}

/** Narrow a stored source record. */
function decodeSource(raw: unknown): MindNode['source'] {
  if (typeof raw !== 'object' || raw === null) return null
  const record = raw as Record<string, unknown>
  if (typeof record.sessionId !== 'string' || typeof record.messageId !== 'string') return null
  return {
    sessionId: record.sessionId,
    messageId: record.messageId,
    seq: typeof record.seq === 'number' && Number.isFinite(record.seq) ? record.seq : null,
  }
}

/** Present a stored document as the public map shape. */
function present(stored: StoredMap): MindMap {
  return {
    id: stored.id,
    workspaceId: stored.workspaceId,
    title: stored.title,
    nodes: stored.nodes,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
    archived: stored.archived,
  }
}

/** Summarise a map for the library list. */
function summarise(map: MindMap): MindMapSummary {
  return {
    id: map.id,
    title: map.title,
    nodeCount: map.nodes.length,
    archived: map.archived,
    createdAt: map.createdAt,
    updatedAt: map.updatedAt,
  }
}

/**
 * Write one document atomically.
 *
 * The temporary file lives in the same directory as its target, so the rename
 * is a same-filesystem move that cannot be observed half-done.
 */
async function writeAtomic(path: string, value: StoredMap): Promise<void> {
  const temporary = `${path}.tmp-${globalThis.crypto.randomUUID()}`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  try {
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

/** Everything the store needs to know about its environment. */
export interface StoreOptions {
  /** Root directory holding one subdirectory per workspace. */
  readonly root: string
  /** Absolute map limit across every workspace, to bound disk use. */
  readonly maxMaps?: number
}

/**
 * The map store.
 *
 * Stateless between calls on purpose: every operation reads what it needs and
 * writes what it changes, so two windows editing different maps never fight
 * over a cached index, and a map edited on disk is picked up on the next read.
 */
export class MindMapStore {
  readonly root: string
  private readonly maxMaps: number

  constructor(options: StoreOptions) {
    this.root = options.root
    this.maxMaps = options.maxMaps ?? 500
  }

  /** Create the root directory so a first save cannot fail on a missing parent. */
  async open(): Promise<void> {
    await mkdir(this.root, { recursive: true })
  }

  /** Every map in one workspace, newest first, skipping unreadable files. */
  async list(workspaceId: string, includeArchived = false): Promise<MindMapSummary[]> {
    const dir = workspaceDir(this.root, workspaceId)
    let names: string[]
    try {
      names = await readdir(dir)
    } catch (error) {
      if (isMissing(error)) return []
      throw new StoreError('storage', `cannot read the map directory: ${errorText(error)}`)
    }
    const maps: MindMapSummary[] = []
    for (const name of names) {
      if (!name.endsWith(SUFFIX)) continue
      const id = name.slice(0, -SUFFIX.length)
      const stored = await this.readFile(join(dir, name), id)
      if (stored === null) continue
      const map = present(stored)
      if (!includeArchived && map.archived) continue
      maps.push(summarise(map))
    }
    maps.sort((left, right) => (left.updatedAt < right.updatedAt ? 1 : left.updatedAt > right.updatedAt ? -1 : 0))
    return maps
  }

  /** One map, or `null` when it does not exist in that workspace. */
  async load(workspaceId: string, id: string): Promise<MindMap | null> {
    const stored = await this.readFile(mapPath(this.root, workspaceId, id), id)
    if (stored === null) return null
    if (stored.workspaceId !== workspaceId) return null
    return present(stored)
  }

  /** Create a map, optionally from an already-built node list. */
  async create(workspaceId: string, title: string, nodes?: readonly MindNode[]): Promise<MindMap> {
    const existing = await this.list(workspaceId, true)
    if (existing.length >= LIMITS.mapsPerWorkspace) {
      throw new StoreError('too-large', `this workspace already holds ${String(LIMITS.mapsPerWorkspace)} maps`)
    }
    if (existing.length >= this.maxMaps) {
      throw new StoreError('too-large', `the map store already holds ${String(this.maxMaps)} maps`)
    }
    // "New map" sends no nodes: the canvas opens a blank document and the user
    // names the root themselves. A stored map still has to be a tree decode()
    // accepts — that reader rejects a file with no root, so a written empty
    // node list would make the brand-new map vanish from the library (and make
    // its own load say "no such map"). Seed the single root node instead.
    const seed: readonly MindNode[] = nodes === undefined || nodes.length === 0 ? [blankRoot()] : nodes
    const problem = validateTree(seed)
    if (problem !== null) throw new StoreError('invalid-tree', problem)
    if (seed.length > LIMITS.nodes) {
      throw new StoreError('too-large', `a map holds at most ${String(LIMITS.nodes)} nodes`)
    }
    const now = new Date().toISOString()
    const id = globalThis.crypto.randomUUID()
    const stored: StoredMap = {
      version: 1,
      id,
      workspaceId,
      title: clampTitle(title, LIMITS.mapTitle),
      nodes: seed.map(normaliseNode),
      createdAt: now,
      updatedAt: now,
      archived: false,
    }
    await this.write(workspaceId, stored)
    return present(stored)
  }

  /** Replace a map's title and nodes. */
  async save(workspaceId: string, id: string, title: string, nodes: readonly MindNode[]): Promise<MindMap> {
    const current = await this.require(workspaceId, id)
    const problem = validateTree(nodes)
    if (problem !== null) throw new StoreError('invalid-tree', problem)
    if (nodes.length > LIMITS.nodes) {
      throw new StoreError('too-large', `a map holds at most ${String(LIMITS.nodes)} nodes`)
    }
    const stored: StoredMap = {
      ...current,
      title: clampTitle(title, LIMITS.mapTitle),
      nodes: nodes.map(normaliseNode),
      updatedAt: new Date().toISOString(),
    }
    await this.write(workspaceId, stored)
    return present(stored)
  }

  /** Change only the title. */
  async rename(workspaceId: string, id: string, title: string): Promise<MindMap> {
    const current = await this.require(workspaceId, id)
    const stored: StoredMap = {
      ...current,
      title: clampTitle(title, LIMITS.mapTitle),
      updatedAt: new Date().toISOString(),
    }
    await this.write(workspaceId, stored)
    return present(stored)
  }

  /** Archive or restore a map without touching its content. */
  async setArchived(workspaceId: string, id: string, archived: boolean): Promise<MindMap> {
    const current = await this.require(workspaceId, id)
    const stored: StoredMap = { ...current, archived, updatedAt: new Date().toISOString() }
    await this.write(workspaceId, stored)
    return present(stored)
  }

  /** Remove a map's file. */
  async remove(workspaceId: string, id: string): Promise<void> {
    try {
      await rm(mapPath(this.root, workspaceId, id), { force: false })
    } catch (error) {
      if (isMissing(error)) throw new StoreError('not-found', 'no such map')
      throw new StoreError('storage', `cannot delete the map: ${errorText(error)}`)
    }
  }

  /** Whether a map file exists, without decoding it. */
  async exists(workspaceId: string, id: string): Promise<boolean> {
    try {
      await stat(mapPath(this.root, workspaceId, id))
      return true
    } catch {
      return false
    }
  }

  /** Read and decode one file, returning `null` for a missing or corrupt one. */
  private async readFile(path: string, id: string): Promise<StoredMap | null> {
    let text: string
    try {
      text = await readFile(path, 'utf8')
    } catch (error) {
      if (isMissing(error)) return null
      throw new StoreError('storage', `cannot read a map: ${errorText(error)}`)
    }
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      return null
    }
    return decode(raw, id)
  }

  /** Load a map that must exist. */
  private async require(workspaceId: string, id: string): Promise<StoredMap> {
    const stored = await this.readFile(mapPath(this.root, workspaceId, id), id)
    if (stored === null || stored.workspaceId !== workspaceId) {
      throw new StoreError('not-found', 'no such map')
    }
    return stored
  }

  /** Persist one document, creating its workspace directory first. */
  private async write(workspaceId: string, stored: StoredMap): Promise<void> {
    const dir = workspaceDir(this.root, workspaceId)
    await mkdir(dir, { recursive: true })
    try {
      await writeAtomic(join(dir, `${stored.id}${SUFFIX}`), stored)
    } catch (error) {
      throw new StoreError('storage', `cannot write the map: ${errorText(error)}`)
    }
  }
}

/** The one empty root a blank map starts with; the canvas shows it as 中心主题. */
function blankRoot(): MindNode {
  return {
    id: newNodeId(),
    title: '',
    note: '',
    parentId: null,
    order: 0,
    collapsed: false,
    source: null,
  }
}

/** Keep a title inside its limit without leaving stray whitespace. */
function clampTitle(title: string, limit: number): string {
  const trimmed = title.replace(/\s+/g, ' ').trim()
  return trimmed.slice(0, limit)
}

/** Normalise one node's text fields to their limits. */
function normaliseNode(node: MindNode): MindNode {
  const style = normaliseNodeStyle(node.style)
  return {
    id: node.id,
    title: normaliseNodeTitle(node.title),
    note: node.note.slice(0, LIMITS.note),
    parentId: node.parentId,
    order: node.order,
    collapsed: node.collapsed,
    source: node.source,
    ...(style === undefined ? {} : { style }),
  }
}

/** A short message for a thrown value, safe to put on the wire. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
