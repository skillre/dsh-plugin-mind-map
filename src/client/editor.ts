/**
 * Editing state for one open map: the document, the undo/redo stacks, and saving.
 *
 * Two rules from the requirement shape this:
 * - "误删或误拖可以一次撤销整次操作" — one user gesture is one history entry,
 *   so the canvas calls `commit` once per gesture and `replace` for live typing
 *   that happens *inside* one gesture;
 * - "失败时保留当前编辑" — a failed save keeps the edited document and retries,
 *   never rolls the user's work back.
 *
 * Saving is deliberately a small serial queue instead of one in-flight request:
 * an edit can arrive while the previous save is still on the wire, and switching
 * maps can leave an unsaved snapshot behind. The queue keeps the newest snapshot
 * per document, serialises writes, and only clears `dirty` when the saved
 * snapshot is still the newest document. A save that returns after the canvas
 * moved to another map therefore cannot mark the new map as saved.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { MindNode } from '../types.js'
import { LIMITS } from '../types.js'
import type { ClientApi } from './api.js'
import { notifyMapsChanged } from './events.js'
import type { MapState } from './tree.js'

/** How many history steps are kept. */
const HISTORY_LIMIT = 80

/** Save lifecycle, plus the reason a save failed. */
export interface SaveStatus {
  readonly state: 'idle' | 'saving' | 'saved' | 'failed'
  readonly message?: string
}

/** Everything the canvas reads and drives. */
export interface Editor {
  readonly state: MapState | null
  readonly loading: boolean
  readonly loadError: string | null
  readonly save: SaveStatus
  readonly dirty: boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
  /** Replace the document without recording history (live typing). */
  replace: (next: MapState) => void
  /** Replace the document and record one history entry (one gesture). */
  commit: (next: MapState) => void
  /** Undo the last gesture. */
  undo: () => void
  /** Redo the last undone gesture. */
  redo: () => void
  /**
   * Close the current title-typing burst.
   *
   * `setTitle` coalesces consecutive calls into one history entry so typing a
   * 100-character map title cannot flush the whole undo stack. The input calls
   * this on blur (or Enter) so the next visit to the field starts a new step.
   */
  finishTitleEdit: () => void
  /** Retry a failed save now (also used for an explicit save shortcut). */
  retry: () => void
  /** Rename the map itself. Consecutive calls are one undo step. */
  setTitle: (title: string) => void
}

/** The document currently loaded, with the load generation that owns it. */
interface CurrentDocument {
  readonly workspaceId: string
  readonly document: MapState
  readonly epoch: number
}

/** One snapshot waiting to be written to the Host. */
interface SaveJob extends CurrentDocument {
  readonly key: string
}

/** Document key used to keep only the newest queued snapshot per map. */
function documentKey(workspaceId: string, mapId: string): string {
  return `${workspaceId}\u0000${mapId}`
}

/** Keep only the last save job for one document, preserving queue order. */
function enqueueJob(queue: SaveJob[], job: SaveJob): SaveJob[] {
  return [...queue.filter((entry) => entry.key !== job.key), job]
}

/** A human-readable save error. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Load one map and keep it saved.
 *
 * @param api - the Host API.
 * @param workspaceId - the map's workspace, or `undefined` while unknown.
 * @param mapId - the map to open, or `undefined` for a blank canvas.
 * @returns the editor state and its operations.
 */
export function useEditor(
  api: ClientApi,
  workspaceId: string | undefined,
  mapId: string | undefined,
): Editor {
  const [state, setState] = useState<MapState | null>(null)
  const [loading, setLoading] = useState(mapId !== undefined)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [save, setSave] = useState<SaveStatus>({ state: 'idle' })
  const [dirty, setDirty] = useState(false)
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)

  /** The newest document, readable from callbacks without stale closures. */
  const current = useRef<CurrentDocument | null>(null)
  const past = useRef<MapState[]>([])
  const future = useRef<MapState[]>([])
  /** Whether the title field is in the middle of one coalesced typing burst. */
  const titleSession = useRef(false)
  /** The document before the coalesced title burst, so a no-op burst can be removed. */
  const titleBaseline = useRef<MapState | null>(null)
  /** Dirty flag mirrored for the unmount / map-switch flushes. */
  const dirtyRef = useRef(false)
  /** Bumped whenever loading starts, so stale responses/statuses are ignored. */
  const generation = useRef(0)

  /** The serial save queue. A job leaves the queue before its request starts. */
  const outbox = useRef<SaveJob[]>([])
  const inFlight = useRef(false)
  const drainRef = useRef<() => void>(() => {})
  const enqueueRef = useRef<(next: CurrentDocument) => void>(() => {})

  const markDirty = useCallback((): void => {
    dirtyRef.current = true
    setDirty(true)
  }, [])

  const resetHistory = useCallback((): void => {
    past.current = []
    future.current = []
    titleSession.current = false
    titleBaseline.current = null
    setCanUndo(false)
    setCanRedo(false)
  }, [])

  /** Put the newest snapshot for one document into the serial queue. */
  const enqueue = useCallback((next: CurrentDocument): void => {
    const key = documentKey(next.workspaceId, next.document.id)
    const job: SaveJob = { ...next, key }
    outbox.current = enqueueJob(outbox.current, job)
  }, [])

  /** Send queued snapshots one at a time, newest-per-document. */
  const drain = useCallback(async (): Promise<void> => {
    if (inFlight.current) return
    const job = outbox.current.shift()
    if (job === undefined) return

    inFlight.current = true
    const active = current.current
    const isCurrent = active !== null && active.epoch === job.epoch && active.workspaceId === job.workspaceId
    if (isCurrent) setSave({ state: 'saving' })

    try {
      await api.save(job.workspaceId, job.document.id, job.document.title, job.document.nodes)
      notifyMapsChanged()

      // Only the exact snapshot that was just written may clear dirty. A newer
      // edit or a different map keeps its own unsaved state.
      const newest = current.current
      const stillNewest = newest !== null
        && newest.epoch === job.epoch
        && newest.document === job.document
        && !outbox.current.some((entry) => entry.key === job.key)
      if (stillNewest) {
        dirtyRef.current = false
        setDirty(false)
        setSave({ state: 'saved' })
      }
    } catch (error) {
      const newest = current.current
      // A failure for a map that is no longer open must not paint the new
      // canvas with the old map's error. Keep its queue slot out of the way;
      // the user can retry if they return to it after another edit.
      if (newest !== null && newest.epoch === job.epoch) {
        const superseded = outbox.current.some((entry) => entry.key === job.key)
        if (!superseded) {
          setSave({ state: 'failed', message: errorMessage(error) })
        }
      }
    } finally {
      inFlight.current = false
      // `drain` was created once for this callback; recurse through the ref so
      // an edit queued while the request was in flight is always picked up.
      if (outbox.current.length > 0) drainRef.current()
    }
  }, [api])

  // Use refs so queue callbacks never rely on a stale render closure.
  drainRef.current = () => { void drain() }
  enqueueRef.current = enqueue

  /** Replace the current document and keep the ref, React state in lockstep. */
  const applyDocument = useCallback((next: MapState): void => {
    const active = current.current
    if (active === null) return
    current.current = { ...active, document: next }
    setState(next)
    markDirty()
  }, [markDirty])

  const replace = useCallback((next: MapState): void => {
    const active = current.current
    if (active === null || active.document === next) return
    if (active.document.id !== next.id) return
    future.current = []
    setCanRedo(false)
    applyDocument(next)
  }, [applyDocument])

  const commit = useCallback((next: MapState): void => {
    const active = current.current
    if (active === null || active.document === next) return
    if (active.document.id !== next.id) return
    titleSession.current = false
    titleBaseline.current = null
    past.current = [...past.current.slice(-(HISTORY_LIMIT - 1)), active.document]
    future.current = []
    setCanUndo(true)
    setCanRedo(false)
    applyDocument(next)
  }, [applyDocument])

  const undo = useCallback((): void => {
    const active = current.current
    const previous = past.current.at(-1)
    if (active === null || previous === undefined) return
    past.current = past.current.slice(0, -1)
    future.current = [...future.current, active.document]
    titleSession.current = false
    titleBaseline.current = null
    setCanUndo(past.current.length > 0)
    setCanRedo(true)
    current.current = { ...active, document: previous }
    setState(previous)
    markDirty()
  }, [markDirty])

  const redo = useCallback((): void => {
    const active = current.current
    const next = future.current.at(-1)
    if (active === null || next === undefined) return
    future.current = future.current.slice(0, -1)
    past.current = [...past.current.slice(-(HISTORY_LIMIT - 1)), active.document]
    titleSession.current = false
    titleBaseline.current = null
    setCanUndo(true)
    setCanRedo(future.current.length > 0)
    current.current = { ...active, document: next }
    setState(next)
    markDirty()
  }, [markDirty])

  const finishTitleEdit = useCallback((): void => {
    const baseline = titleBaseline.current
    const active = current.current
    if (
      titleSession.current
      && baseline !== null
      && active !== null
      && past.current.at(-1) === baseline
      && active.document.title === baseline.title
    ) {
      // Typing a title and then backspacing/native-undoing back to the original
      // must not leave an undo entry that changes nothing.
      past.current = past.current.slice(0, -1)
      setCanUndo(past.current.length > 0)
    }
    titleSession.current = false
    titleBaseline.current = null
  }, [])

  const setTitle = useCallback((title: string): void => {
    const active = current.current
    if (active === null) return
    const clamped = title.slice(0, LIMITS.mapTitle)
    if (clamped === active.document.title) return
    if (!titleSession.current) {
      past.current = [...past.current.slice(-(HISTORY_LIMIT - 1)), active.document]
      future.current = []
      setCanUndo(true)
      setCanRedo(false)
      titleSession.current = true
      titleBaseline.current = active.document
    }
    applyDocument({ ...active.document, title: clamped })
  }, [applyDocument])

  const retry = useCallback((): void => {
    const active = current.current
    if (active === null) return
    enqueue(active)
    void drain()
  }, [drain, enqueue])

  // Mark the component mounted and flush the last debounced edit on unmount.
  // `flush` reads refs, never the initial render's `dirty`/`workspaceId` values:
  // the old cleanup closure did both, so the last edit before leaving the canvas
  // was silently dropped.
  useEffect(() => {
    return () => {
      const active = current.current
      if (active !== null && dirtyRef.current) {
        enqueueRef.current(active)
        drainRef.current()
      }
    }
  }, [])

  // Load the requested map. Before replacing the current document, queue any
  // unsaved snapshot so changing maps cannot lose the last typing burst.
  useEffect(() => {
    const epoch = generation.current + 1
    generation.current = epoch
    let cancelled = false

    const previous = current.current
    if (previous !== null && dirtyRef.current) {
      enqueueRef.current(previous)
      drainRef.current()
    }

    current.current = null
    resetHistory()
    setState(null)
    setLoadError(null)
    setSave({ state: 'idle' })
    dirtyRef.current = false
    setDirty(false)
    setLoading(mapId !== undefined)
    setCanUndo(false)
    setCanRedo(false)

    if (workspaceId === undefined || mapId === undefined) {
      setLoading(false)
      return () => { cancelled = true }
    }

    void (async () => {
      try {
        const map = await api.load(workspaceId, mapId)
        if (cancelled || generation.current !== epoch) return
        const loaded: MapState = { id: map.id, title: map.title, nodes: map.nodes }
        current.current = { workspaceId, document: loaded, epoch }
        setState(loaded)
        setLoading(false)
      } catch (error) {
        if (cancelled || generation.current !== epoch) return
        setLoadError(errorMessage(error))
        setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [api, mapId, workspaceId, enqueue, resetHistory])

  // Debounced autosave: every edit schedules one write shortly after typing stops.
  useEffect(() => {
    if (!dirty || state === null) return
    const timer = setTimeout(() => {
      const active = current.current
      if (active !== null && active.document === state && dirtyRef.current) {
        enqueueRef.current(active)
        drainRef.current()
      }
    }, 700)
    return () => { clearTimeout(timer) }
  }, [dirty, state])

  // When the requested map id changes, the load effect runs after paint. Report
  // loading during that render too, so the old map is never painted under the
  // new request and callers do not mistake old state for the new map's load.
  const loadingRequestedMap = loading || (mapId !== undefined && state !== null && state.id !== mapId)

  return {
    state,
    loading: loadingRequestedMap,
    loadError,
    save,
    dirty,
    canUndo,
    canRedo,
    replace,
    commit,
    undo,
    redo,
    finishTitleEdit,
    retry,
    setTitle,
  }
}

/** A fresh blank map state, not yet persisted. */
export function blankMap(id: string, nodes: readonly MindNode[]): MapState {
  return { id, title: '', nodes }
}
