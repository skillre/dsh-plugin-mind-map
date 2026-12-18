/**
 * Shared vocabulary of the mind map, imported by both halves of the plugin.
 *
 * The Host owns the documents; the Client owns the view. Everything both need
 * to agree on — the tree shape, the id shapes, the limits, the wire endpoint —
 * lives here so the two halves cannot drift.
 */

/** Endpoint name the Client calls; the Host route is `/api/<ENDPOINT>`. */
export const ENDPOINT = 'mind-map'

/** Directory under the DSH home that holds the maps when config names none. */
export const DEFAULT_DIR_NAME = 'mind-maps'

/** Locale namespace, shared so the Client binds the same dictionary the Host documents. */
export const NAMESPACE = 'mind-map'

/** The `kind` a right-sidebar tab type registers under. */
export const TAB_KIND = 'mind-map'

/** The `id` of the tab type in the sidebar registry (a package name is the natural value). */
export const TAB_TYPE_ID = '@skillre/dsh-plugin-mind-map'

/** The `main` panel key the wide canvas occupies. */
export const PANEL_KEY = 'skillre-mind-map-canvas'

/** Semantic text colours; mapped to theme variables by the client stylesheet. */
export type NodeTextColor = 'default' | 'muted' | 'accent' | 'success' | 'warning' | 'danger'

/** Fill palettes; each palette pairs a readable foreground with its background. */
export type NodeFillColor = 'default' | 'blue' | 'green' | 'amber' | 'rose' | 'violet' | 'slate'

/** Relative font-size presets, preserving the default size of each depth. */
export type NodeFontSize = 'sm' | 'md' | 'lg'

/** Horizontal alignment of wrapped node text. */
export type NodeAlign = 'left' | 'center' | 'right'

/** Optional visual and sizing overrides for one node. */
export interface NodeStyle {
  readonly bold?: boolean
  readonly italic?: boolean
  readonly underline?: boolean
  readonly strike?: boolean
  readonly textColor?: NodeTextColor
  readonly fontSize?: NodeFontSize
  readonly align?: NodeAlign
  readonly fillColor?: NodeFillColor
  /** Fixed width in world pixels; absent means automatic width. */
  readonly width?: number
  /** Minimum height in world pixels; never smaller than the natural content. */
  readonly minHeight?: number
}

/** One node of a map. */
export interface MindNode {
  /** Stable within its map; survives re-parenting and reordering. */
  readonly id: string
  /** Node title, one line, trimmed. */
  readonly title: string
  /** Optional longer note, Markdown-free plain text. */
  readonly note: string
  /** Parent node id; the root has none. */
  readonly parentId: string | null
  /** Sibling order within the parent, ascending. */
  readonly order: number
  /** Whether this node's children are hidden in the canvas. */
  readonly collapsed: boolean
  /** Where the node came from, when it was imported from a reply. */
  readonly source: NodeSource | null
  /** Optional appearance and size overrides; old maps simply omit it. */
  readonly style?: NodeStyle
}

/**
 * Where an imported node came from.
 *
 * Deliberately minimal: the session and the message are enough to navigate back
 * to the transcript, and storing anything else would let a stale copy of the
 * conversation live inside a map.
 */
export interface NodeSource {
  /** Session the reply lives in. */
  readonly sessionId: string
  /** Durable id of the assistant message. */
  readonly messageId: string
  /** Session sequence the message was anchored at, when known. */
  readonly seq: number | null
}

/** One mind map document. */
export interface MindMap {
  readonly id: string
  /** The workspace this map belongs to. Maps never cross workspaces. */
  readonly workspaceId: string
  readonly title: string
  /** Every node, root included, in no particular order. */
  readonly nodes: readonly MindNode[]
  readonly createdAt: string
  readonly updatedAt: string
  /** Set when the user archived the map; archived maps are hidden by default. */
  readonly archived: boolean
}

/** A map without its node payload, for the library list. */
export interface MindMapSummary {
  readonly id: string
  readonly title: string
  readonly nodeCount: number
  readonly archived: boolean
  readonly createdAt: string
  readonly updatedAt: string
}

/** One level of a parsed outline, before it becomes nodes. */
export interface OutlineEntry {
  readonly title: string
  readonly note: string
  readonly children: readonly OutlineEntry[]
}

/** The result of parsing pasted text into an outline. */
export type OutlineParse =
  | { readonly ok: true; readonly root: OutlineEntry; readonly nodeCount: number }
  | { readonly ok: false; readonly reason: 'empty' | 'prose' | 'too-large'; readonly message: string }

/** Options that choose the root and labels of a parsed outline. */
export interface OutlineParseOptions {
  /**
   * Root title supplied by the caller, e.g. the session title for a reply.
   * When omitted, the first top-level entry becomes the root (paste flow).
   */
  readonly rootTitle?: string
  /** Label for synthetic children that carry note text beyond the note limit. */
  readonly overflowTitle?: string
}

/** Hard limits, enforced on the Host and mirrored by the Client's affordances. */
export const LIMITS = Object.freeze({
  /** Maximum characters in one node title. */
  title: 200,
  /** Maximum characters in one node note. */
  note: 4000,
  /** Maximum characters in a map title. */
  mapTitle: 120,
  /** Maximum nodes in one map. */
  nodes: 800,
  /** Maximum characters accepted by the outline parser. */
  paste: 60_000,
  /** Maximum maps one workspace may hold. */
  mapsPerWorkspace: 200,
})

/** Size bounds for node boxes, in world pixels. */
export const STYLE_LIMITS = Object.freeze({
  /** Narrowest manual width; text wraps and the box grows taller. */
  widthMin: 160,
  /** Widest manual width. */
  widthMax: 720,
  /** Automatic width stops growing here and starts wrapping. */
  autoWidthMax: 320,
  /** Upper bound for an explicit minimum height. */
  minHeightMax: 2000,
})

/**
 * Collapse whitespace and clamp a node title.
 *
 * Shared by Host storage and Client commits so an in-memory title is already
 * in the shape a save/reload will produce (multiline paste cannot silently
 * change after saving).
 */
export function normaliseNodeTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim().slice(0, LIMITS.title)
}

const NODE_TEXT_COLORS: readonly NodeTextColor[] = ['default', 'muted', 'accent', 'success', 'warning', 'danger']
const NODE_FILL_COLORS: readonly NodeFillColor[] = ['default', 'blue', 'green', 'amber', 'rose', 'violet', 'slate']
const NODE_FONT_SIZES: readonly NodeFontSize[] = ['sm', 'md', 'lg']
const NODE_ALIGNS: readonly NodeAlign[] = ['left', 'center', 'right']

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : undefined
}

/**
 * Validate an untrusted style object and drop default/unknown fields.
 *
 * The returned object only contains non-default values, which keeps old files,
 * empty styles and freshly toggled styles comparable without noise.
 */
export function normaliseNodeStyle(raw: unknown): NodeStyle | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const source = raw as Record<string, unknown>
  const result: {
    bold?: boolean
    italic?: boolean
    underline?: boolean
    strike?: boolean
    textColor?: NodeTextColor
    fontSize?: NodeFontSize
    align?: NodeAlign
    fillColor?: NodeFillColor
    width?: number
    minHeight?: number
  } = {}
  if (source.bold === true) result.bold = true
  if (source.italic === true) result.italic = true
  if (source.underline === true) result.underline = true
  if (source.strike === true) result.strike = true
  const textColor = oneOf(source.textColor, NODE_TEXT_COLORS)
  if (textColor !== undefined && textColor !== 'default') result.textColor = textColor
  const fontSize = oneOf(source.fontSize, NODE_FONT_SIZES)
  if (fontSize !== undefined && fontSize !== 'md') result.fontSize = fontSize
  const align = oneOf(source.align, NODE_ALIGNS)
  if (align !== undefined && align !== 'left') result.align = align
  const fillColor = oneOf(source.fillColor, NODE_FILL_COLORS)
  if (fillColor !== undefined && fillColor !== 'default') result.fillColor = fillColor
  if (typeof source.width === 'number' && Number.isFinite(source.width)) {
    const width = Math.max(STYLE_LIMITS.widthMin, Math.min(STYLE_LIMITS.widthMax, Math.round(source.width)))
    result.width = width
  }
  if (typeof source.minHeight === 'number' && Number.isFinite(source.minHeight)) {
    const minHeight = Math.max(0, Math.min(STYLE_LIMITS.minHeightMax, Math.round(source.minHeight)))
    if (minHeight > 0) result.minHeight = minHeight
  }
  return Object.keys(result).length === 0 ? undefined : result
}

/** Save lifecycle shown in the canvas header. */
export type SaveState = 'idle' | 'saving' | 'saved' | 'failed'

/** Stable error codes the Client switches on. */
export type MindMapErrorCode =
  | 'bad-request'
  | 'not-found'
  | 'conflict'
  | 'too-large'
  | 'invalid-tree'
  | 'storage'
  | 'cancelled'
  | 'internal'

/** One request the Client may send. */
export type MindMapRequest =
  | { readonly action: 'list'; readonly workspaceId: string; readonly includeArchived?: boolean }
  | {
    /**
     * Resolve the workspace for a session directory and list its maps.
     *
     * A right-sidebar tab knows its session but not its workspace id, and the
     * workspace registry lives on the Host, so the Host answers both in one
     * call instead of the Client guessing an id from the DOM.
     */
    readonly action: 'workspace'
    readonly cwd: string
    readonly includeArchived?: boolean
  }
  | { readonly action: 'load'; readonly workspaceId: string; readonly id: string }
  | { readonly action: 'create'; readonly workspaceId: string; readonly title: string; readonly nodes?: readonly MindNode[] }
  | { readonly action: 'save'; readonly workspaceId: string; readonly id: string; readonly title: string; readonly nodes: readonly MindNode[] }
  | { readonly action: 'rename'; readonly workspaceId: string; readonly id: string; readonly title: string }
  | { readonly action: 'archive'; readonly workspaceId: string; readonly id: string; readonly archived: boolean }
  | { readonly action: 'delete'; readonly workspaceId: string; readonly id: string }
  /**
   * Read one assistant reply's text, so the Client can offer "turn into a map"
   * without being trusted to supply the transcript itself.
   */
  | { readonly action: 'reply'; readonly sessionId: string; readonly messageId: string }

/** One mutation's acknowledgement: the stored map, so a Client needs no re-read. */
export interface MutationResult {
  readonly map: MindMap
}

/** One assistant reply as the import flow reads it. */
export interface ReplyResult {
  /** The reply's text blocks joined in order. */
  readonly markdown: string
  /** Snapshot of the session title at import time, when the session has one. */
  readonly title: string | null
  /** Session sequence of the reply, so an imported node can point back at it. */
  readonly seq: number | null
  /** The session's directory, so the client can resolve its workspace. */
  readonly cwd: string | null
}

/** The list response. */
export interface ListResult {
  readonly maps: readonly MindMapSummary[]
}

/**
 * The workspace-resolving list response.
 *
 * `workspaceId` is `null` when the directory is not a registered workspace,
 * which is a normal state for a session started outside one; the Client then
 * shows its "no workspace" notice instead of an empty library.
 */
export interface WorkspaceResult {
  readonly workspaceId: string | null
  readonly maps: readonly MindMapSummary[]
}

/**
 * A fresh root node.
 *
 * Kept here rather than in either half so a map created by the Client and one
 * created by an import have the same shape down to the field order.
 */
export function rootNode(title: string): MindNode {
  return { id: newNodeId(), title, note: '', parentId: null, order: 0, collapsed: false, source: null }
}

/**
 * A node id.
 *
 * `crypto.randomUUID` exists in both the Host and the browser, so one generator
 * serves both halves without a dependency.
 */
export function newNodeId(): string {
  return globalThis.crypto.randomUUID()
}

/** Whether a node tree has exactly one root and no dangling parents. */
export function validateTree(nodes: readonly MindNode[]): string | null {
  if (nodes.length === 0) return 'a map needs a root node'
  const ids = new Set<string>()
  for (const node of nodes) {
    if (node.id === '') return 'a node has an empty id'
    if (ids.has(node.id)) return `duplicate node id ${node.id}`
    ids.add(node.id)
  }
  const roots = nodes.filter((node) => node.parentId === null)
  if (roots.length !== 1) return `a map needs exactly one root, found ${String(roots.length)}`
  for (const node of nodes) {
    if (node.parentId === null) continue
    if (!ids.has(node.parentId)) return `node ${node.id} points at missing parent ${node.parentId}`
  }
  // A cycle can only exist among nodes that all have parents; walking up from
  // every node with a bounded step count catches it without recursion.
  for (const node of nodes) {
    let cursor: MindNode | undefined = node
    let steps = 0
    while (cursor !== undefined && cursor.parentId !== null) {
      cursor = nodes.find((candidate) => candidate.id === cursor?.parentId)
      steps += 1
      if (steps > nodes.length) return `node ${node.id} is in a parent cycle`
    }
  }
  return null
}
