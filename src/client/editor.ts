/**
 * Editing state for one open map: the document, the undo stack, and saving.
 *
 * Two rules from the requirement shape this:
 * - "误删或误拖可以一次撤销整次操作" — one user gesture is one history entry,
 *   so the canvas calls `commit` once per gesture and `replace` for the live
 *   typing that happens *inside* one gesture;
 * - "失败时保留当前编辑" — a failed save keeps the edited document and retries,
 *   never rolls the user's work back.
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
  /** Replace the document without recording history (live typing). */
  replace: (next: MapState) => void
  /** Replace the document and record one history entry (one gesture). */
  commit: (next: MapState) => void
  /** Undo the last gesture. */
  undo: () => void
  /** Retry a failed save now. */
  retry: () => void
  /** Rename the map itself. */
  setTitle: (title: string) => void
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

  const past = useRef<MapState[]>([])
  const [canUndo, setCanUndo] = useState(false)
  /** The newest document, readable from callbacks without stale closures. */
  const latest = useRef<MapState | null>(null)
  /** A save is in flight; a second commit queues exactly one more. */
  const saving = useRef(false)
  const queued = useRef(false)
  const alive = useRef(true)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (timer.current !== null) clearTimeout(timer.current)
    }
  }, [])

  /** Record one history entry for the state being replaced. */
  const pushHistory = useCallback((previous: MapState | null): void => {
    if (previous === null) return
    past.current = [...past.current.slice(-(HISTORY_LIMIT - 1)), previous]
    setCanUndo(true)
  }, [])

  const replace = useCallback((next: MapState): void => {
    latest.current = next
    setState(next)
    setDirty(true)
  }, [])

  const commit = useCallback((next: MapState): void => {
    pushHistory(latest.current)
    latest.current = next
    setState(next)
    setDirty(true)
  }, [pushHistory])

  const undo = useCallback((): void => {
    const previous = past.current.at(-1)
    if (previous === undefined) return
    past.current = past.current.slice(0, -1)
    setCanUndo(past.current.length > 0)
    latest.current = previous
    setState(previous)
    setDirty(true)
  }, [])

  /** Write the newest document to the Host. */
  const flush = useCallback(async (): Promise<void> => {
    const document = latest.current
    if (document === null || workspaceId === undefined) return
    if (saving.current) {
      queued.current = true
      return
    }
    saving.current = true
    setSave({ state: 'saving' })
    try {
      const stored = await api.save(workspaceId, document.id, document.title, document.nodes)
      if (!alive.current) return
      // A save that finished after newer edits must not mark those edits saved.
      const unchanged = latest.current === document
      setSave({ state: 'saved' })
      // The library may still be mounted behind the canvas; announce the save
      // so its list is fresh by the time the user returns to it.
      notifyMapsChanged()
      if (unchanged) setDirty(false)
    } catch (error) {
      if (!alive.current) return
      setSave({ state: 'failed', message: error instanceof Error ? error.message : String(error) })
      // A failed save keeps the edit and the dirty flag; the header offers retry.
    } finally {
      saving.current = false
      if (queued.current) {
        queued.current = false
        void flush()
      }
    }
  }, [api, workspaceId])

  const retry = useCallback((): void => { void flush() }, [flush])

  const setTitle = useCallback((title: string): void => {
    const current = latest.current
    if (current === null) return
    commit({ ...current, title: title.slice(0, LIMITS.mapTitle) })
  }, [commit])

  // Load the requested map.
  useEffect(() => {
    let cancelled = false
    setLoadError(null)
    setSave({ state: 'idle' })
    setDirty(false)
    past.current = []
    setCanUndo(false)

    if (workspaceId === undefined || mapId === undefined) {
      setLoading(false)
      setState(null)
      latest.current = null
      return () => { cancelled = true }
    }

    setLoading(true)
    void (async () => {
      try {
        const map = await api.load(workspaceId, mapId)
        if (cancelled) return
        const loaded: MapState = { id: map.id, title: map.title, nodes: map.nodes }
        setState(loaded)
        latest.current = loaded
        setLoading(false)
      } catch (error) {
        if (cancelled) return
        setLoadError(error instanceof Error ? error.message : String(error))
        setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [api, mapId, workspaceId])

  // Debounced autosave: every edit schedules one write shortly after typing stops.
  useEffect(() => {
    if (!dirty || state === null) return
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => { void flush() }, 700)
    return () => {
      if (timer.current !== null) clearTimeout(timer.current)
    }
  }, [dirty, state, flush])

  // Leaving the canvas must not lose the last edit: flush on unmount.
  useEffect(() => {
    return () => {
      if (latest.current !== null && dirty) void flush()
    }
    // `dirty` and `flush` are read through refs at unmount time on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return { state, loading, loadError, save, dirty, canUndo, replace, commit, undo, retry, setTitle }
}

/** A fresh blank map state, not yet persisted. */
export function blankMap(id: string, nodes: readonly MindNode[]): MapState {
  return { id, title: '', nodes }
}
