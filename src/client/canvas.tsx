/**
 * The wide canvas: the map editor.
 *
 * Structure follows the requirement's "content first" rule — a top bar with
 * back, title, save state, find and undo; the map itself; a bottom bar with the
 * node operations and zoom. Notes and source details open in a drawer on
 * demand rather than taking permanent space.
 *
 * Three interactions are the fiddly ones and are handled explicitly here:
 * - **Keyboard entry**: Enter adds a sibling, Tab a child (a child for the
 *   root), and a new node opens in edit mode immediately. While an input has
 *   focus — including an IME composition — the canvas shortcuts stay out of the
 *   way, which is what makes Chinese input work.
 * - **Drag to restructure**: dropping on a node makes it the parent, dropping on
 *   an insertion line reorders among siblings, and dropping into one's own
 *   subtree is refused before the drop commits.
 * - **Viewport stability**: editing keeps the selected node where it was on
 *   screen instead of re-centring the whole map.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MindNode } from '../types.js'
import { LIMITS } from '../types.js'
import type { ClientApi } from './api.js'
import type { ClientLocaleLike } from './contracts.js'
import type { Editor } from './editor.js'
import { format, type Translate } from './text.js'
import {
  addChild,
  addSibling,
  boxHeight,
  boxWidth,
  childrenOf,
  descendantsOf,
  layoutTree,
  pathTo,
  removeNode,
  rename,
  moveNode,
  setNote,
  toggleCollapsed,
  toMarkdown,
  type LayoutNode,
  type MapState,
} from './tree.js'
import {
  BackGlyph,
  ChevronGlyph,
  CloseGlyph,
  CopyGlyph,
  FitGlyph,
  MapGlyph,
  Menu,
  PanelGlyph,
  PencilGlyph,
  PlusGlyph,
  SearchGlyph,
  StyleHost,
  TrashGlyph,
  UndoGlyph,
  WarningGlyph,
  ZoomGlyph,
  type MenuItem,
} from './ui.js'
import type { Layout } from './tree.js'

/** Viewport transform. */
interface View {
  readonly x: number
  readonly y: number
  readonly scale: number
}

/** Which node is being edited, and what kind of edit. */
type Editing =
  | { readonly kind: 'title'; readonly id: string; readonly value: string }
  | { readonly kind: 'note'; readonly id: string; readonly value: string }

/** A drag in progress. */
interface Drag {
  readonly id: string
  /** Where the pointer is, in world coordinates. */
  readonly x: number
  readonly y: number
  /** The node the pointer is over, if any. */
  readonly over: string | null
  /** When over a node, whether the pointer is near its top or bottom edge. */
  readonly edge: 'top' | 'bottom' | 'center' | null
}

/**
 * Which branch colours the tree cycles through.
 *
 * These are references to theme variables rather than literal hex values, so
 * the same tree keeps a readable contrast in the light and the dark theme: the
 * host's state palette already has a light and a dark value for each hue.
 */
const BRANCH_COLORS = [
  'var(--mm-branch-1)',
  'var(--mm-branch-2)',
  'var(--mm-branch-3)',
  'var(--mm-branch-4)',
  'var(--mm-branch-5)',
  'var(--mm-branch-6)',
] as const

/** The canvas props. */
export interface CanvasProps {
  readonly api: ClientApi
  readonly locale: ClientLocaleLike
  readonly t: Translate
  readonly editor: Editor
  readonly workspaceId: string | undefined
  /** The session the canvas was opened from, for "back to the conversation". */
  readonly sessionId: string | undefined
  /** Return to the conversation. */
  readonly back: () => void
  /** Return to the library, reopening the right sidebar tab. */
  readonly openLibrary: () => void
  /** Navigate to a source message, when the Host can reach it. */
  readonly revealSource: ((sessionId: string, messageId: string) => boolean) | undefined
}

/**
 * The canvas.
 *
 * @param props - the editor state, copy, and navigation.
 * @returns the canvas.
 */
export function Canvas(props: CanvasProps): JSX.Element {
  const { editor, t } = props
  const state = editor.state
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [view, setView] = useState<View>({ x: 40, y: 40, scale: 1 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [copied, setCopied] = useState(false)
  const viewport = useRef<HTMLDivElement | null>(null)
  /** Set while a pan gesture is running. */
  const pan = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null)
  /** The world position the selected node had before the last edit. */
  const anchor = useRef<{ id: string; screenX: number; screenY: number } | null>(null)
  /** The map whose initial framing has already run. */
  const framedFor = useRef<string | null>(null)

  const layout = useMemo(() => (state === null ? null : layoutTree(state.nodes)), [state])
  const rootId = useMemo(() => state?.nodes.find((node) => node.parentId === null)?.id ?? null, [state])

  // Select the root when a map first loads, so the keyboard works immediately.
  useEffect(() => {
    if (rootId !== null && (selected === null || layout?.byId.get(selected) === undefined)) setSelected(rootId)
  }, [rootId, selected, layout])

  /**
   * Frame a freshly opened map — once.
   *
   * The previous version re-centred on every layout change (and also tried to
   * anchor the selection after an edit), so adding a node could move the whole
   * map. The map id remembers which document has been framed; edits reuse the
   * current view. A map wider than the panel is scaled down to fit instead of
   * being cropped at the right edge.
   */
  useEffect(() => {
    if (layout === null || state === null || layout.width === 0) return
    if (framedFor.current === state.id) return
    const node = viewport.current
    if (node === null) return
    const rect = node.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const padX = 64
    const padY = 56
    const scale = clampScale(Math.min(
      1,
      (rect.width - padX * 2) / layout.width,
      (rect.height - padY * 2) / layout.height,
    ))
    framedFor.current = state.id
    anchor.current = null
    setView({
      scale,
      x: Math.max(24, (rect.width - layout.width * scale) / 2),
      y: Math.max(24, (rect.height - layout.height * scale) / 2),
    })
  }, [layout, state])

  /**
   * Keep the selected node under the same screen point across an edit.
   *
   * Without this, adding a node re-centres the whole map and the user loses the
   * place they were working in.
   */
  useLayoutEffect(() => {
    const pinned = anchor.current
    if (pinned === null || layout === null) return
    const entry = layout.byId.get(pinned.id)
    if (entry === undefined) return
    anchor.current = null
    setView((current) => ({
      ...current,
      x: pinned.screenX - entry.x * current.scale,
      y: pinned.screenY - entry.y * current.scale,
    }))
  }, [layout])

  /** Remember where a node is on screen, then run an edit. */
  const withAnchor = useCallback((id: string, edit: () => void): void => {
    const entry = layout?.byId.get(id)
    if (entry !== undefined) {
      anchor.current = {
        id,
        screenX: entry.x * view.scale + view.x,
        screenY: entry.y * view.scale + view.y,
      }
    }
    edit()
  }, [layout, view])

  /** Add a child to the selected node and start editing it. */
  const addChildTo = useCallback((parentId: string): void => {
    if (state === null) return
    withAnchor(parentId, () => {
      const result = addChild(state, parentId)
      if (result.newNodeId === '') return
      editor.commit(result.state)
      setSelected(result.newNodeId)
      setEditing({ kind: 'title', id: result.newNodeId, value: '' })
    })
  }, [editor, state, withAnchor])

  /** Add a sibling of the selected node and start editing it. */
  const addSiblingTo = useCallback((id: string): void => {
    if (state === null) return
    withAnchor(id, () => {
      const result = addSibling(state, id)
      if (result.newNodeId === '') return
      editor.commit(result.state)
      setSelected(result.newNodeId)
      setEditing({ kind: 'title', id: result.newNodeId, value: '' })
    })
  }, [editor, state, withAnchor])

  /** Delete the selected node and its subtree. */
  const deleteSelected = useCallback((): void => {
    if (state === null || selected === null) return
    const node = state.nodes.find((entry) => entry.id === selected)
    if (node === undefined || node.parentId === null) return
    const count = descendantsOf(state.nodes, selected).length
    const message = count === 0
      ? format(t('canvas.delete.confirmLeaf'), { title: node.title })
      : format(t('canvas.delete.confirm'), { title: node.title, count })
    if (!window.confirm(message)) return
    const parent = node.parentId
    editor.commit(removeNode(state, selected))
    setSelected(parent)
    setDrawer(false)
  }, [editor, selected, state, t])

  /** Copy the selected branch as Markdown. */
  const copyBranch = useCallback(async (): Promise<void> => {
    if (state === null || selected === null) return
    const text = toMarkdown(state.nodes, selected)
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard access can be denied; fall back to a selectable prompt so the
      // text is still obtainable rather than silently lost.
      window.prompt(t('canvas.copy'), text)
    }
  }, [selected, state, t])

  /** Reveal a node that may be inside a collapsed branch. */
  const reveal = useCallback((id: string): void => {
    if (state === null) return
    const path = pathTo(state.nodes, id)
    const collapsed = path.filter((node) => node.collapsed && node.id !== id)
    if (collapsed.length > 0) {
      let next = state
      for (const node of collapsed) next = toggleCollapsed(next, node.id)
      editor.commit(next)
    }
    setSelected(id)
    // After the reveal the node has real coordinates; centre it next frame.
    requestAnimationFrame(() => {
      const entry = layoutTree(state.nodes).byId.get(id)
      const node = viewport.current
      if (entry === undefined || node === null) return
      const rect = node.getBoundingClientRect()
      setView((current) => ({
        ...current,
        x: rect.width / 2 - entry.x * current.scale,
        y: rect.height / 2 - entry.y * current.scale,
      }))
    })
  }, [editor, state])

  /** Move the selection by keyboard. */
  const moveSelection = useCallback((direction: 'up' | 'down' | 'left' | 'right'): void => {
    if (state === null || selected === null) return
    const node = state.nodes.find((entry) => entry.id === selected)
    if (node === undefined) return
    if (direction === 'left') {
      if (node.parentId !== null) setSelected(node.parentId)
      return
    }
    if (direction === 'right') {
      const kids = childrenOf(state.nodes, selected)
      if (kids.length > 0 && !node.collapsed) setSelected(kids[0]?.id ?? null)
      return
    }
    const parentId = node.parentId
    if (parentId === null) return
    const siblings = childrenOf(state.nodes, parentId)
    const index = siblings.findIndex((entry) => entry.id === selected)
    const next = siblings[direction === 'up' ? index - 1 : index + 1]
    if (next !== undefined) setSelected(next.id)
  }, [selected, state])

  // Canvas-wide keyboard handling.
  useEffect(() => {
    const node = viewport.current
    if (node === null) return
    const onKeyDown = (event: KeyboardEvent): void => {
      // Never take a key while text is being entered anywhere, and never while
      // an IME composition is running: that is what breaks Chinese input.
      const target = event.target as HTMLElement | null
      if (target !== null && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      if (event.isComposing || event.keyCode === 229) return
      if (selected === null) return

      switch (event.key) {
        case 'Enter':
          event.preventDefault()
          if (selected === rootId) addChildTo(selected)
          else addSiblingTo(selected)
          return
        case 'Tab':
          event.preventDefault()
          addChildTo(selected)
          return
        case 'F2':
          event.preventDefault()
          startEditingTitle(selected)
          return
        case 'Delete':
        case 'Backspace':
          event.preventDefault()
          deleteSelected()
          return
        case 'ArrowUp':
          event.preventDefault()
          moveSelection('up')
          return
        case 'ArrowDown':
          event.preventDefault()
          moveSelection('down')
          return
        case 'ArrowLeft':
          event.preventDefault()
          moveSelection('left')
          return
        case 'ArrowRight':
          event.preventDefault()
          moveSelection('right')
          return
        default:
          return
      }
    }
    node.addEventListener('keydown', onKeyDown)
    return () => { node.removeEventListener('keydown', onKeyDown) }
    // `startEditingTitle` is defined below and captured through the closure; the
    // dependency list stays on the values the handler actually reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addChildTo, addSiblingTo, deleteSelected, moveSelection, rootId, selected])

  /** Begin editing a node's title. */
  function startEditingTitle(id: string): void {
    const node = state?.nodes.find((entry) => entry.id === id)
    if (node === undefined) return
    setEditing({ kind: 'title', id, value: node.title })
  }

  /** Commit the in-progress edit. */
  const commitEditing = useCallback((): void => {
    if (state === null || editing === null) return
    if (editing.kind === 'title') {
      const node = state.nodes.find((entry) => entry.id === editing.id)
      const value = editing.value.trim()
      if (node !== undefined && value === '') {
        // An emptied title would render an unclickable box; fall back to a name.
        editor.commit(rename(state, editing.id, t('canvas.emptyNode')))
      } else if (node !== undefined && value !== node.title) {
        editor.commit(rename(state, editing.id, value))
      }
    } else {
      const node = state.nodes.find((entry) => entry.id === editing.id)
      if (node !== undefined && editing.value !== node.note) {
        editor.commit(setNote(state, editing.id, editing.value))
      }
    }
    setEditing(null)
  }, [editor, editing, state, t])

  /** Cancel the in-progress edit. */
  const cancelEditing = useCallback((): void => {
    // A node created and left unnamed should not survive a cancel.
    if (editing !== null && state !== null) {
      const node = state.nodes.find((entry) => entry.id === editing.id)
      if (node !== undefined && node.title === '' && editing.kind === 'title') {
        editor.commit(removeNode(state, editing.id))
        setSelected(node.parentId)
      }
    }
    setEditing(null)
  }, [editing, editor, state])

  // Pointer handling: pan on the background, drag nodes.
  const onPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    // A press on a node is that node's business, not the viewport's.
    if (target.closest('.mm-node') !== null) return
    if (target.closest('.mm-drawer') !== null) return
    setSelected(null)
    const node = viewport.current
    if (node === null) return
    pan.current = { x: event.clientX, y: event.clientY, originX: view.x, originY: view.y }
    node.setPointerCapture(event.pointerId)
    node.dataset.panning = 'true'
  }, [view.x, view.y])

  const onPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    const running = pan.current
    if (running === null) return
    setView((current) => ({
      ...current,
      x: running.originX + (event.clientX - running.x),
      y: running.originY + (event.clientY - running.y),
    }))
  }, [])

  const onPointerUp = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    if (pan.current === null) return
    pan.current = null
    const node = viewport.current
    if (node !== null) {
      node.releasePointerCapture(event.pointerId)
      delete node.dataset.panning
    }
  }, [])

  const onWheel = useCallback((event: React.WheelEvent<HTMLDivElement>): void => {
    const node = viewport.current
    if (node === null) return
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    const rect = node.getBoundingClientRect()
    const pointerX = event.clientX - rect.left
    const pointerY = event.clientY - rect.top
    setView((current) => {
      const next = clampScale(current.scale * (event.deltaY < 0 ? 1.08 : 0.92))
      // Zoom around the pointer so the point under the cursor stays put.
      return {
        scale: next,
        x: pointerX - ((pointerX - current.x) / current.scale) * next,
        y: pointerY - ((pointerY - current.y) / current.scale) * next,
      }
    })
  }, [])

  /** Fit the whole map into the viewport. */
  const fit = useCallback((): void => {
    if (layout === null || layout.width === 0) return
    const node = viewport.current
    if (node === null) return
    const rect = node.getBoundingClientRect()
    const scale = clampScale(Math.min(1.4, Math.min((rect.width - 64) / layout.width, (rect.height - 64) / layout.height)))
    setView({
      scale,
      x: (rect.width - layout.width * scale) / 2,
      y: (rect.height - layout.height * scale) / 2,
    })
  }, [layout])

  /** Zoom from the toolbar, around the viewport centre. */
  const zoomBy = useCallback((factor: number): void => {
    const node = viewport.current
    if (node === null) return
    const rect = node.getBoundingClientRect()
    const cx = rect.width / 2
    const cy = rect.height / 2
    setView((current) => {
      const next = clampScale(current.scale * factor)
      return {
        scale: next,
        x: cx - ((cx - current.x) / current.scale) * next,
        y: cy - ((cy - current.y) / current.scale) * next,
      }
    })
  }, [])

  /** Start dragging a node. */
  const beginDrag = useCallback((event: React.PointerEvent<HTMLElement>, id: string): void => {
    if (event.button !== 0) return
    // A press that starts an edit is not a drag.
    if ((event.target as HTMLElement).closest('input, button') !== null) return
    const node = viewport.current
    if (node === null) return
    setSelected(id)
    const rect = node.getBoundingClientRect()
    const point = { x: (event.clientX - rect.left - view.x) / view.scale, y: (event.clientY - rect.top - view.y) / view.scale }
    setDrag({ id, x: point.x, y: point.y, over: null, edge: null })
    node.setPointerCapture(event.pointerId)
  }, [view])

  /** Track a drag and resolve its target. */
  const trackDrag = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    if (drag === null || layout === null || state === null) return
    const node = viewport.current
    if (node === null) return
    const rect = node.getBoundingClientRect()
    const x = (event.clientX - rect.left - view.x) / view.scale
    const y = (event.clientY - rect.top - view.y) / view.scale
    // Hit-test against visible boxes only, and never against the dragged
    // subtree: the requirement forbids dropping a node into its own descendants.
    const forbidden = new Set([drag.id, ...descendantsOf(state.nodes, drag.id).map((entry) => entry.id)])
    let over: string | null = null
    let edge: Drag['edge'] = null
    for (const entry of layout.visible) {
      if (forbidden.has(entry.node.id)) continue
      const width = boxWidth(entry.node, (layout.childrenOf.get(entry.node.id) ?? []).length > 0)
      const height = boxHeight(entry.node)
      if (x >= entry.x && x <= entry.x + width && y >= entry.y && y <= entry.y + height) {
        over = entry.node.id
        const relative = (y - entry.y) / height
        // The outer thirds reorder; the middle makes the node a parent.
        edge = relative < 0.28 ? 'top' : relative > 0.72 ? 'bottom' : 'center'
        break
      }
    }
    setDrag({ id: drag.id, x, y, over, edge })
  }, [drag, layout, state, view])

  /** Finish a drag. */
  const endDrag = useCallback((): void => {
    if (drag === null || state === null) {
      setDrag(null)
      return
    }
    const { id, over, edge } = drag
    setDrag(null)
    if (over === null || over === id) return

    if (edge === 'center') {
      // Make `over` the parent, appending at the end of its children.
      const next = moveNode(state, id, over)
      if (next !== state) {
        withAnchor(over, () => { editor.commit(next) })
      }
      return
    }

    // Dropping on an edge reorders among the target's siblings, which also
    // re-parents when the target sits under a different parent.
    const target = state.nodes.find((entry) => entry.id === over)
    if (target === undefined || target.parentId === null) return
    const siblings = childrenOf(state.nodes, target.parentId)
    const index = siblings.findIndex((entry) => entry.id === over)
    const before = edge === 'top' ? over : siblings[index + 1]?.id
    const next = moveNode(state, id, target.parentId, before)
    if (next !== state) {
      withAnchor(target.parentId, () => { editor.commit(next) })
    }
  }, [drag, editor, state, withAnchor])

  // Escape cancels a drag; releasing outside the viewport ends it.
  useEffect(() => {
    if (drag === null) return
    const onUp = (): void => endDrag()
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') setDrag(null) }
    window.addEventListener('pointerup', onUp)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('keydown', onKey)
    }
  }, [drag, endDrag])

  const matches = useMemo(() => {
    if (state === null || query.trim() === '') return []
    const needle = query.trim().toLowerCase()
    return state.nodes.filter((node) => node.title.toLowerCase().includes(needle))
  }, [query, state])

  const selectedNode = state?.nodes.find((node) => node.id === selected) ?? null
  const dropLine = useMemo(() => {
    if (drag === null || drag.over === null || drag.edge === null || drag.edge === 'center' || layout === null) return null
    const target = layout.byId.get(drag.over)
    if (target === undefined) return null
    return {
      x: target.x,
      y: drag.edge === 'top' ? target.y - 6 : target.y + boxHeight(target.node) + 4,
      width: boxWidth(target.node, (layout.childrenOf.get(target.node.id) ?? []).length > 0),
    }
  }, [drag, layout])

  return (
    <div className="mm-canvas mm-root">
      <StyleHost />
      <div className="mm-canvas__bar">
        <div className="mm-canvas__nav">
          <button
            type="button"
            className="mm-btn mm-btn--icon mm-btn--ghost"
            onClick={props.back}
            title={t('canvas.backSession')}
            aria-label={t('canvas.backSession')}
          >
            <BackGlyph />
          </button>
          <button
            type="button"
            className="mm-canvas__library"
            onClick={props.openLibrary}
            title={t('canvas.back')}
            aria-label={t('canvas.back')}
          >
            <MapGlyph size={15} />
            <span>{t('library.title')}</span>
          </button>
          <span className="mm-canvas__slash" aria-hidden="true">/</span>
        </div>
        <input
          className="mm-canvas__title"
          value={state?.title ?? ''}
          placeholder={t('canvas.untitledMap')}
          aria-label={t('library.title')}
          onChange={(event) => editor.setTitle(event.target.value)}
          maxLength={LIMITS.mapTitle}
          disabled={state === null}
        />
        {editor.save.state === 'idle' ? null : (
          <span
            className={saveClass(editor.save.state)}
            role="status"
            aria-live="polite"
            title={editor.save.message}
          >
            <span className="mm-canvas__saveDot" aria-hidden="true" />
            {saveText(editor.save, t)}
          </span>
        )}
        {editor.save.state === 'failed' ? (
          <button type="button" className="mm-btn mm-btn--sm" onClick={editor.retry}>{t('canvas.save.retry')}</button>
        ) : null}
        <div className="mm-canvas__actions">
          <button
            type="button"
            className="mm-btn mm-btn--icon mm-btn--ghost"
            title={t('canvas.find')}
            aria-label={t('canvas.find')}
            aria-pressed={findOpen}
            onClick={() => setFindOpen((open) => !open)}
          >
            <SearchGlyph />
          </button>
          <button
            type="button"
            className="mm-btn mm-btn--sm mm-btn--ghost"
            onClick={editor.undo}
            disabled={!editor.canUndo}
            title={t('canvas.undo')}
            aria-label={t('canvas.undo')}
          >
            <UndoGlyph size={15} />
            <span>{t('canvas.undo')}</span>
          </button>
        </div>
      </div>

      {findOpen ? (
        <div className="mm-find" role="search">
          <div className="mm-find__field">
            <span className="mm-find__icon" aria-hidden="true"><SearchGlyph size={15} /></span>
            <input
              className="mm-input mm-find__input"
              autoFocus
              aria-label={t('canvas.find')}
              placeholder={t('canvas.find.placeholder')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && matches[0] !== undefined) reveal(matches[0].id)
                if (event.key === 'Escape') { setFindOpen(false); setQuery('') }
              }}
            />
            <span className="mm-find__count" aria-live="polite">
              {query.trim() === '' || matches.length === 0 ? '' : String(matches.length)}
            </span>
            <button
              type="button"
              className="mm-btn mm-btn--icon mm-btn--ghost mm-find__close"
              aria-label={t('canvas.close')}
              title={t('canvas.close')}
              onClick={() => { setFindOpen(false); setQuery('') }}
            >
              <CloseGlyph size={14} />
            </button>
          </div>
          {query.trim() === '' ? null : matches.length === 0 ? (
            <div className="mm-find__empty">{t('canvas.find.none')}</div>
          ) : (
            <div className="mm-find__results">
              {matches.map((node) => (
                <button key={node.id} type="button" className="mm-find__hit" onClick={() => reveal(node.id)}>
                  <span className="mm-find__hitIcon" aria-hidden="true"><MapGlyph size={14} /></span>
                  <span className="mm-find__hitText">
                    <span className="mm-find__hitTitle">
                      {node.title === '' ? t('canvas.emptyNode') : node.title}
                    </span>
                    <span className="mm-find__hitPath">{pathLabel(state, node.id, t)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <div
        className="mm-viewport"
        ref={viewport}
        tabIndex={0}
        role="application"
        aria-label={t('library.title')}
        onPointerDown={onPointerDown}
        onPointerMove={(event) => { onPointerMove(event); trackDrag(event) }}
        onPointerUp={(event) => { onPointerUp(event); endDrag() }}
        onWheel={onWheel}
      >
        {editor.loading ? (
          <div className="mm-viewport__state" role="status">
            <span className="mm-spinner" aria-hidden="true" />
            <span>{t('canvas.loading')}</span>
          </div>
        ) : editor.loadError !== null ? (
          <div className="mm-viewport__state mm-viewport__state--error" role="alert">
            <WarningGlyph size={18} />
            <span>{format(t('canvas.error'), { message: editor.loadError })}</span>
          </div>
        ) : state === null || layout === null ? (
          <div className="mm-viewport__state">{t('canvas.missing')}</div>
        ) : (
          <div className="mm-viewport__world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
            <svg className="mm-edges" width={layout.width + 200} height={layout.height + 200}>
              {layout.visible.map((entry) => {
                const parentId = entry.node.parentId
                if (parentId === null) return null
                const parent = layout.byId.get(parentId)
                if (parent === undefined || parent.hidden) return null
                const x1 = parent.x + boxWidth(parent.node, (layout.childrenOf.get(parent.node.id) ?? []).length > 0)
                const y1 = parent.y + boxHeight(parent.node) / 2
                const x2 = entry.x
                const y2 = entry.y + boxHeight(entry.node) / 2
                const mid = (x1 + x2) / 2
                const selectedEdge = selected !== null && (entry.node.id === selected || parentId === selected)
                const accent = branchAccentOf(state, entry.node.id)
                return (
                  <path
                    key={`${parentId}-${entry.node.id}`}
                    className={selectedEdge ? 'mm-edge mm-edge--to-selected' : 'mm-edge'}
                    style={accent === null ? undefined : ({ '--mm-edge-accent': accent } as React.CSSProperties)}
                    d={`M${String(x1)} ${String(y1)} C${String(mid)} ${String(y1)}, ${String(mid)} ${String(y2)}, ${String(x2)} ${String(y2)}`}
                  />
                )
              })}
            </svg>
            {layout.visible.map((entry) => (
              <NodeBox
                key={entry.node.id}
                entry={entry}
                t={t}
                selected={selected === entry.node.id}
                editing={editing !== null && editing.id === entry.node.id ? editing : null}
                dragging={drag?.id === entry.node.id}
                dropTarget={drag?.over === entry.node.id && drag.edge === 'center'}
                accent={accentOf(state, entry)}
                hasChildren={childrenOf(state.nodes, entry.node.id).length > 0}
                sourceReachable={props.revealSource !== undefined}
                onSelect={() => setSelected(entry.node.id)}
                onStartDrag={(event) => beginDrag(event, entry.node.id)}
                onToggle={() => {
                  withAnchor(entry.node.id, () => { editor.commit(toggleCollapsed(state, entry.node.id)) })
                }}
                onEditTitle={() => startEditingTitle(entry.node.id)}
                onEditChange={(value) => setEditing({ kind: 'title', id: entry.node.id, value })}
                onEditCommit={commitEditing}
                onEditCancel={cancelEditing}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setSelected(entry.node.id)
                  setMenu({ x: event.clientX, y: event.clientY })
                }}
              />
            ))}
            {dropLine === null ? null : (
              <div
                className="mm-drop-line"
                style={{ left: dropLine.x, top: dropLine.y, width: dropLine.width }}
              />
            )}
          </div>
        )}

        {drawer && selectedNode !== null && state !== null ? (
          <DetailDrawer
            node={selectedNode}
            t={t}
            editing={editing}
            onChangeNote={(value) => setEditing({ kind: 'note', id: selectedNode.id, value })}
            onCommit={commitEditing}
            onCancel={cancelEditing}
            onRevealSource={props.revealSource}
            onClose={() => setDrawer(false)}
          />
        ) : null}
      </div>

      <div className="mm-canvas__foot">
        <div className="mm-dock" role="toolbar" aria-label={t('canvas.toolbar')}>
          <div className="mm-dock__group">
            <button
              type="button"
              className="mm-dock__btn mm-dock__btn--accent"
              onClick={() => { if (selected !== null) addChildTo(selected) }}
              disabled={selected === null}
              title={`${t('canvas.child')} · Tab`}
            >
              <PlusGlyph size={15} />
              <span>{t('canvas.child')}</span>
            </button>
            <button
              type="button"
              className="mm-dock__btn"
              onClick={() => { if (selected !== null) addSiblingTo(selected) }}
              disabled={selected === null}
              title={`${t('canvas.sibling')} · Enter`}
            >
              <PlusGlyph size={15} />
              <span>{t('canvas.sibling')}</span>
            </button>
          </div>
          <span className="mm-dock__sep" aria-hidden="true" />
          <div className="mm-dock__group">
            <button
              type="button"
              className="mm-dock__btn"
              onClick={() => { if (selected !== null) startEditingTitle(selected) }}
              disabled={selected === null}
              title={`${t('canvas.rename')} · F2`}
            >
              <PencilGlyph size={15} />
              <span>{t('canvas.rename')}</span>
            </button>
            <button
              type="button"
              className="mm-dock__btn"
              onClick={() => setDrawer((open) => !open)}
              disabled={selected === null}
              aria-pressed={drawer}
            >
              <PanelGlyph size={15} />
              <span>{t('canvas.detail')}</span>
            </button>
            <button
              type="button"
              className="mm-dock__btn"
              onClick={() => { void copyBranch() }}
              disabled={selected === null}
            >
              <CopyGlyph size={15} />
              <span>{copied ? t('canvas.copied') : t('canvas.copy')}</span>
            </button>
            <button
              type="button"
              className="mm-dock__btn mm-dock__btn--danger"
              onClick={deleteSelected}
              disabled={selected === null || selected === rootId}
            >
              <TrashGlyph size={15} />
              <span>{t('canvas.delete')}</span>
            </button>
          </div>
          <span className="mm-dock__sep" aria-hidden="true" />
          <div className="mm-dock__zoom">
            <button
              type="button"
              className="mm-dock__icon"
              aria-label={t('canvas.zoomOut')}
              title={t('canvas.zoomOut')}
              onClick={() => zoomBy(0.9)}
            >
              <ZoomGlyph plus={false} />
            </button>
            <span className="mm-canvas__zoomValue">{String(Math.round(view.scale * 100))}%</span>
            <button
              type="button"
              className="mm-dock__icon"
              aria-label={t('canvas.zoomIn')}
              title={t('canvas.zoomIn')}
              onClick={() => zoomBy(1.1)}
            >
              <ZoomGlyph plus />
            </button>
            <button type="button" className="mm-dock__btn mm-dock__btn--fit" onClick={fit} title={t('canvas.fit')}>
              <FitGlyph size={15} />
              <span>{t('canvas.fit')}</span>
            </button>
          </div>
        </div>
      </div>

      {menu === null || state === null || selected === null ? null : (
        <Menu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={nodeMenuItems({
            state,
            id: selected,
            rootId,
            t,
            editor,
            onAddChild: () => addChildTo(selected),
            onAddSibling: () => addSiblingTo(selected),
            onRename: () => startEditingTitle(selected),
            onMoveTo: (parentId) => { withAnchor(parentId, () => { editor.commit(moveNode(state, selected, parentId)) }) },
            onCopy: () => { void copyBranch() },
            onDelete: deleteSelected,
          })}
        />
      )}
    </div>
  )
}

/** The menu shown when right-clicking a node. */
function nodeMenuItems(options: {
  readonly state: MapState
  readonly id: string
  readonly rootId: string | null
  readonly t: Translate
  readonly editor: Editor
  readonly onAddChild: () => void
  readonly onAddSibling: () => void
  readonly onRename: () => void
  readonly onMoveTo: (parentId: string) => void
  readonly onCopy: () => void
  readonly onDelete: () => void
}): MenuItem[] {
  const { state, id, rootId, t, editor, onAddChild, onAddSibling, onRename, onMoveTo, onCopy, onDelete } = options
  const node = state.nodes.find((entry) => entry.id === id)
  const items: MenuItem[] = [
    { label: t('canvas.child'), onSelect: onAddChild },
    { label: t('canvas.sibling'), onSelect: onAddSibling },
    { label: t('canvas.rename'), onSelect: onRename },
    { label: t('canvas.copy'), onSelect: onCopy },
    {
      label: node?.collapsed === true ? t('canvas.expand') : t('canvas.collapse'),
      onSelect: () => { editor.commit(toggleCollapsed(state, id)) },
    },
  ]
  // "Move to…" is the menu alternative to dragging, which the requirement asks
  // for. Every node outside the moved node's own subtree is a legal target, and
  // the entries are ordered root-first so the list reads like the map.
  const forbidden = new Set([id, ...descendantsOf(state.nodes, id).map((entry) => entry.id)])
  const targets = state.nodes.filter((candidate) => !forbidden.has(candidate.id))
  targets.forEach((candidate, index) => {
    items.push({
      label: `${t('canvas.moveTo')} ${candidate.title === '' ? t('canvas.emptyNode') : candidate.title}`,
      separated: index === 0,
      onSelect: () => onMoveTo(candidate.id),
    })
  })
  if (id !== rootId) {
    items.push({ label: t('canvas.delete'), danger: true, separated: true, onSelect: onDelete })
  }
  return items
}

/** One node box. */
function NodeBox(props: {
  readonly entry: LayoutNode
  readonly t: Translate
  readonly selected: boolean
  readonly editing: Editing | null
  readonly dragging: boolean
  readonly dropTarget: boolean
  readonly accent: string | null
  /** Whether this node has children, so the collapse control can be drawn. */
  readonly hasChildren: boolean
  /** Whether the Host can navigate back to this node's source message. */
  readonly sourceReachable: boolean
  readonly onSelect: () => void
  readonly onStartDrag: (event: React.PointerEvent<HTMLElement>) => void
  readonly onToggle: () => void
  readonly onEditTitle: () => void
  readonly onEditChange: (value: string) => void
  readonly onEditCommit: () => void
  readonly onEditCancel: () => void
  readonly onContextMenu: (event: React.MouseEvent<HTMLElement>) => void
}): JSX.Element {
  const { entry, t } = props
  const node = entry.node
  const input = useRef<HTMLInputElement | null>(null)
  /**
   * Only the *start* of an edit may select the whole title. Depending on the
   * editing object itself re-ran this effect after every keystroke, and the
   * select-all that followed meant each new character replaced the previous
   * one — typing 「新的节点」 left just 「点」. The id changes exactly when editing
   * begins for a node (or moves to another node), not when its value changes.
   */
  const editingTitleId = props.editing?.kind === 'title' ? props.editing.id : null

  useLayoutEffect(() => {
    if (editingTitleId === null) return
    input.current?.focus()
    input.current?.select()
  }, [editingTitleId])

  const width = boxWidth(node, props.hasChildren)
  const height = boxHeight(node)

  return (
    <div
      className="mm-node"
      data-depth={Math.min(entry.depth, 5)}
      data-selected={props.selected}
      data-droptarget={props.dropTarget}
      style={{
        left: entry.x,
        top: entry.y,
        width,
        height,
        opacity: props.dragging ? 0.45 : 1,
      }}
      role="treeitem"
      aria-selected={props.selected}
      aria-level={entry.depth + 1}
      aria-expanded={node.collapsed ? false : undefined}
      tabIndex={-1}
      onPointerDown={props.onStartDrag}
      onClick={(event) => { event.stopPropagation(); props.onSelect() }}
      onDoubleClick={(event) => { event.stopPropagation(); props.onEditTitle() }}
      onContextMenu={props.onContextMenu}
    >
      {props.accent === null ? null : <span className="mm-node__accent" style={{ background: props.accent }} aria-hidden="true" />}
      <span className="mm-node__text" style={{ flex: 1 }}>
        {props.editing?.kind === 'title' ? (
          <input
            ref={input}
            className="mm-node__input"
            value={props.editing.value}
            onChange={(event) => props.onEditChange(event.target.value)}
            onBlur={props.onEditCommit}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              if (event.key === 'Enter') { event.preventDefault(); props.onEditCommit() }
              if (event.key === 'Escape') { event.preventDefault(); props.onEditCancel() }
              // Tab inside an edit is the user's: stop it from also adding a node.
              if (event.key === 'Tab') event.stopPropagation()
            }}
            maxLength={LIMITS.title}
            aria-label={t('canvas.rename')}
            placeholder={t('canvas.emptyNode')}
          />
        ) : (
          <span className="mm-node__title">
            {node.title === '' ? (entry.depth === 0 ? t('canvas.rootPlaceholder') : t('canvas.emptyNode')) : node.title}
          </span>
        )}
        {node.note !== '' && props.editing?.kind !== 'note' ? <span className="mm-node__note">{node.note}</span> : null}
      </span>
      <span className="mm-node__badges">
        {node.source === null ? null : (
          <span
            className={props.sourceReachable ? 'mm-node__source' : 'mm-node__source mm-node__source--unavailable'}
            title={t('canvas.source')}
          >
            {t('canvas.source')}
          </span>
        )}
        {entry.hiddenCount > 0 ? (
          <button
            type="button"
            className="mm-node__fold"
            title={t('canvas.expand')}
            aria-label={t('canvas.expand')}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => { event.stopPropagation(); props.onToggle() }}
          >
            <ChevronGlyph open={false} />
            {String(entry.hiddenCount)}
          </button>
        ) : props.hasChildren ? (
          <button
            type="button"
            className="mm-node__fold"
            title={t('canvas.collapse')}
            aria-label={t('canvas.collapse')}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => { event.stopPropagation(); props.onToggle() }}
          >
            <ChevronGlyph open />
          </button>
        ) : null}
      </span>
    </div>
  )
}

/** The accent colour for a node, by its branch. */
function accentOf(state: MapState, entry: LayoutNode): string | null {
  if (entry.depth !== 1) return null
  return branchAccentOf(state, entry.node.id)
}

/** The colour of the top-level branch a node belongs to, or `null` for the root. */
function branchAccentOf(state: MapState, id: string): string | null {
  const branch = pathTo(state.nodes, id)[1]
  if (branch === undefined) return null
  const siblings = childrenOf(state.nodes, branch.parentId ?? '')
  const index = siblings.findIndex((node) => node.id === branch.id)
  return BRANCH_COLORS[Math.max(0, index) % BRANCH_COLORS.length] ?? null
}

/** The ancestors of a search hit, root first, for the result row's second line. */
function pathLabel(state: MapState | null, id: string, t: Translate): string {
  if (state === null) return ''
  const path = pathTo(state.nodes, id).slice(0, -1)
  if (path.length === 0) return t('canvas.rootPlaceholder')
  return path
    .map((node) => node.title === ''
      ? (node.parentId === null ? t('canvas.rootPlaceholder') : t('canvas.emptyNode'))
      : node.title)
    .join(' › ')
}

/** The detail drawer: note editing and source navigation. */
function DetailDrawer(props: {
  readonly node: MindNode
  readonly t: Translate
  readonly editing: Editing | null
  readonly onChangeNote: (value: string) => void
  readonly onCommit: () => void
  readonly onCancel: () => void
  readonly onRevealSource: ((sessionId: string, messageId: string) => boolean) | undefined
  readonly onClose: () => void
}): JSX.Element {
  const { node, t } = props
  const note = props.editing?.kind === 'note' && props.editing.id === node.id ? props.editing.value : node.note
  return (
    <div className="mm-drawer" role="complementary" aria-label={t('canvas.detail')}>
      <div className="mm-drawer__eyebrow">{t('canvas.detail')}</div>
      <div className="mm-drawer__head">
        <span className="mm-drawer__title">{node.title === '' ? t('canvas.emptyNode') : node.title}</span>
        <button
          type="button"
          className="mm-btn mm-btn--icon mm-btn--ghost"
          aria-label={t('canvas.close')}
          title={t('canvas.close')}
          onClick={props.onClose}
        >
          <CloseGlyph size={15} />
        </button>
      </div>
      <div className="mm-field">
        <div className="mm-field__top">
          <label className="mm-field__label" htmlFor="mm-node-note">{t('canvas.note')}</label>
          <span className="mm-field__count">{String(note.length)} / {String(LIMITS.note)}</span>
        </div>
        <textarea
          id="mm-node-note"
          value={note}
          placeholder={t('canvas.note.placeholder')}
          maxLength={LIMITS.note}
          onChange={(event) => props.onChangeNote(event.target.value)}
          onBlur={props.onCommit}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return
            if (event.key === 'Escape') { event.preventDefault(); props.onCancel() }
          }}
        />
      </div>
      <div className="mm-source">
        <span className="mm-source__label">{t('canvas.source')}</span>
        {node.source === null ? (
          <span className="mm-source__empty">{t('canvas.source.none')}</span>
        ) : (
          <>
            <span className="mm-source__id">{node.source.messageId}</span>
            {props.onRevealSource === undefined ? (
              <span>{t('canvas.source.unavailable')}</span>
            ) : (
              <button
                type="button"
                className="mm-btn"
                onClick={() => {
                  const reached = props.onRevealSource?.(node.source?.sessionId ?? '', node.source?.messageId ?? '')
                  if (reached !== true) window.alert(t('canvas.source.unavailable'))
                }}
              >
                {t('canvas.source.back')}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Clamp the zoom to a usable range. */
function clampScale(scale: number): number {
  return Math.min(2.4, Math.max(0.25, scale))
}

/** The class for the save indicator. */
function saveClass(state: 'idle' | 'saving' | 'saved' | 'failed'): string {
  return `mm-canvas__save mm-canvas__save--${state}`
}

/** The save indicator's text. */
function saveText(save: { state: 'idle' | 'saving' | 'saved' | 'failed' }, t: Translate): string {
  switch (save.state) {
    case 'saving': return t('canvas.save.saving')
    case 'saved': return t('canvas.save.saved')
    case 'failed': return t('canvas.save.failed')
    default: return ''
  }
}
