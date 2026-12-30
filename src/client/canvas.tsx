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
import type { MindNode, NodeStyle } from '../types.js'
import { LIMITS, STYLE_LIMITS, normaliseNodeTitle } from '../types.js'
import type { ClientApi } from './api.js'
import type { ClientLocaleLike } from './contracts.js'
import {
  intentAt,
  planDrop,
  zoneAt,
  type DropIntent,
  type DropPlan,
  type DropZone,
} from './drag-preview.js'
import type { Editor } from './editor.js'
import { measureNodeElement, type NodeMeasure } from './measure.js'
import { NodeSurface, nodeTitleStyle } from './node-surface.js'
import { NodeToolbar, type NodeToolbarAction } from './node-toolbar.js'
import { format, type Translate } from './text.js'
import { TidyMeasureStage } from './tidy-measure.js'
import { uniformiseNodes, type TidyNodeMeasure, type UniformSize } from './tidy.js'
import {
  addChild,
  addSibling,
  childrenOf,
  descendantsOf,
  indentNode,
  layoutTree,
  outdentNode,
  patchNodeStyle,
  pathTo,
  removeNode,
  resetNodeTextStyle,
  reorderNode,
  rename,
  setNodeMinHeight,
  setNote,
  setNodeWidth,
  toggleNodeStyle,
  toggleCollapsed,
  toMarkdown,
  type LayoutNode,
  type MapState,
  type NodeMeasurement,
} from './tree.js'
import {
  BackGlyph,
  CloseGlyph,
  CopyGlyph,
  FitGlyph,
  KeyboardGlyph,
  MapGlyph,
  Menu,
  Modal,
  PanelGlyph,
  PencilGlyph,
  PlusGlyph,
  RedoGlyph,
  SearchGlyph,
  StyleHost,
  TidyGlyph,
  TrashGlyph,
  UndoGlyph,
  WarningGlyph,
  ZoomGlyph,
  type MenuItem,
} from './ui.js'

/** Viewport transform. */
interface View {
  readonly x: number
  readonly y: number
  readonly scale: number
}

/** Which node is being edited, and what kind of edit. */
type Editing =
  | {
    readonly kind: 'title'
    readonly id: string
    readonly value: string
    /** True only for a node created by this edit, so Esc can roll the add back. */
    readonly isNew?: boolean
    /** Where selection should return if this new node is cancelled. */
    readonly returnTo?: string
  }
  | { readonly kind: 'note'; readonly id: string; readonly value: string }

/** The live pointer session behind one drag (ref-only: no renders per move). */
interface DragSession {
  readonly id: string
  readonly pointerId: number
  readonly captureElement: HTMLElement
  /** Pointer position when the press (not the drag) started, in client pixels. */
  readonly startClientX: number
  readonly startClientY: number
  /** Pointer position inside the node box when grabbed, in screen pixels. */
  readonly grabScreenX: number
  readonly grabScreenY: number
  /** Latest pointer position, in client pixels. */
  lastClientX: number
  lastClientY: number
  /** False until the pointer has moved past the activation threshold. */
  active: boolean
  /** Nodes that can never be a target (the dragged subtree). */
  forbidden: ReadonlySet<string> | null
  over: string | null
  zone: DropZone | null
  invalid: boolean
  intent: DropIntent | null
  plan: DropPlan | null
  /** Identity of the last React view pushed, so redraws only happen on change. */
  reactKey: string
}

/** The render-facing drag state. Pointer coordinates stay in `dragRef`. */
interface DragView {
  readonly id: string
  readonly plan: DropPlan | null
  readonly targetId: string | null
  readonly zone: DropZone | null
  readonly invalid: boolean
}

/** One node box to draw, plus its committed anchor for the preview animation. */
interface NodeView {
  readonly key: string
  readonly entry: LayoutNode
  readonly baseEntry: LayoutNode | null
  readonly dragRole: 'source' | null
  readonly dropState: 'child' | 'before' | 'after' | null
  readonly entering: boolean
  readonly selected: boolean
}

/** Pointer travel before a press becomes a drag. */
const DRAG_THRESHOLD_PX = 4
/** Screen-pixel dead band around the 28% / 72% target zones. */
const DRAG_ZONE_HYSTERESIS_PX = 6
/** Preview reflow transition; keep in sync with the stylesheet. */
const DRAG_TRANSITION_MS = 170

/** A resize gesture in progress; transient until pointerup commits once. */
interface ResizeSession {
  readonly id: string
  readonly mode: 'width' | 'both'
  readonly pointerId: number
  readonly handle: HTMLElement
  readonly startX: number
  readonly startY: number
  readonly originWidth: number
  readonly originMinHeight: number | undefined
  readonly intrinsicHeight: number
  readonly width: number
  readonly minHeight: number | undefined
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

/** ARIA `aria-keyshortcuts` values shared by the canvas controls. */
const KEYSHORTCUTS = {
  undo: 'Control+Z Meta+Z',
  redo: 'Control+Shift+Z Meta+Shift+Z Control+Y',
  find: 'Control+F Meta+F',
  save: 'Control+S Meta+S',
  child: 'Tab',
  sibling: 'Enter',
  rename: 'Alt+Enter',
  delete: 'Delete Backspace',
  collapse: 'Space',
  menu: 'Shift+F10 ContextMenu',
  help: '?',
} as const

/** Button zoom step: 5% per click, deliberately gentler than the old 10%. */
const ZOOM_BUTTON_STEP = 0.05
/** Maximum scale change from one wheel event, even for a coarse mouse wheel. */
const WHEEL_ZOOM_MAX_STEP = 0.03
/** Exponential wheel curve constant so trackpads produce fine-grained changes. */
const WHEEL_ZOOM_SENSITIVITY = 0.0006

/** Stable empty map so switching documents never reuses stale measurements. */
const EMPTY_MEASUREMENTS: ReadonlyMap<string, NodeMeasurement> = new Map()

/** Normalise a wheel delta to CSS pixels (mode 0) regardless of deltaMode. */
function wheelDeltaPixels(delta: number, deltaMode: number): number {
  // deltaMode: 0 = pixels (most browsers), 1 = lines (Firefox), 2 = pages.
  return delta * (deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1)
}

/** Convert one wheel event into a small, smooth, bounded zoom factor. */
function wheelZoomFactor(deltaY: number, deltaMode: number): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1
  const pixels = wheelDeltaPixels(deltaY, deltaMode)
  const factor = Math.exp(-pixels * WHEEL_ZOOM_SENSITIVITY)
  return Math.min(1 + WHEEL_ZOOM_MAX_STEP, Math.max(1 - WHEEL_ZOOM_MAX_STEP, factor))
}

/** One row of the shortcut guide. */
interface ShortcutRow {
  readonly keys: string
  readonly label: string
}

/** The shortcut guide, built from the same dictionary as the controls. */
function shortcutRows(t: Translate): readonly ShortcutRow[] {
  return [
    { keys: 'Enter', label: t('canvas.shortcuts.enter') },
    { keys: 'Tab', label: t('canvas.child') },
    { keys: t('canvas.shortcuts.doubleClick'), label: t('canvas.rename') },
    { keys: 'Alt + Enter', label: t('canvas.shortcuts.edit') },
    { keys: 'Delete / Backspace', label: t('canvas.delete') },
    { keys: 'Space', label: t('canvas.toggleCollapse') },
    { keys: '↑ ↓ ← →', label: t('canvas.shortcuts.arrows') },
    { keys: 'Alt + ↑ / ↓', label: t('canvas.shortcuts.reorder') },
    { keys: 'Alt + →', label: t('canvas.shortcuts.indent') },
    { keys: 'Alt + ←', label: t('canvas.shortcuts.outdent') },
    { keys: 'Ctrl/⌘ + Z', label: t('canvas.undo') },
    { keys: 'Ctrl/⌘ + Shift + Z / Ctrl + Y', label: t('canvas.redo') },
    { keys: 'Ctrl/⌘ + F', label: t('canvas.find') },
    { keys: 'Ctrl/⌘ + S', label: t('canvas.shortcuts.save') },
    { keys: 'Ctrl/⌘ + B / I / U', label: t('canvas.shortcuts.format') },
    { keys: 'F6', label: t('canvas.shortcuts.toolbar') },
    { keys: 'Shift + F10', label: t('canvas.shortcuts.menu') },
    { keys: 'Escape', label: t('canvas.shortcuts.escape') },
    { keys: '?', label: t('canvas.shortcuts.help') },
  ]
}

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
  /** DOM measurement adapter; tests can inject deterministic sizes. */
  readonly measure?: NodeMeasure
  /** Measurement adapter for the hidden tidy stage; tests can inject heights. */
  readonly measureTidy?: TidyNodeMeasure
}

/**
 * The canvas.
 *
 * @param props - the editor state, copy, and navigation.
 * @returns the canvas.
 */
export function Canvas(props: CanvasProps): React.JSX.Element {
  const { editor, t } = props
  const state = editor.state
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditingState] = useState<Editing | null>(null)
  const [view, setView] = useState<View>({ x: 40, y: 40, scale: 1 })
  const [dragView, setDragView] = useState<DragView | null>(null)
  const [dragMotion, setDragMotion] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [measurements, setMeasurements] = useState<{
    readonly mapId: string | null
    readonly sizes: ReadonlyMap<string, NodeMeasurement>
  }>(() => ({ mapId: null, sizes: new Map() }))
  const [resize, setResizeState] = useState<ResizeSession | null>(null)
  const [tidy, setTidy] = useState<{ readonly jobId: number; readonly state: MapState } | null>(null)
  const [tidyNotice, setTidyNotice] = useState('')
  const [revealVersion, setRevealVersion] = useState(0)
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 })
  const canvasRoot = useRef<HTMLDivElement | null>(null)
  const viewport = useRef<HTMLDivElement | null>(null)
  /** Latest document, readable synchronously by command handlers. */
  const stateRef = useRef<MapState | null>(state)
  stateRef.current = state
  const editorRef = useRef(editor)
  editorRef.current = editor
  const stateIdRef = useRef<string | null>(state?.id ?? null)
  stateIdRef.current = state?.id ?? null
  /** Latest viewport transform for pointer listeners outside render. */
  const viewRef = useRef<View>(view)
  viewRef.current = view
  /** Map id whose legacy/default title has already been checked once on open. */
  const titleDefaultedFor = useRef<string | null>(null)
  const findInput = useRef<HTMLInputElement | null>(null)
  /** Editing state mirrored so Enter + blur in the same tick cannot commit twice. */
  const editingRef = useRef<Editing | null>(null)
  /** Live drag data for the window-level release listener. */
  const dragRef = useRef<DragSession | null>(null)
  /** Ghost DOM node, positioned directly on pointer moves. */
  const ghostRef = useRef<HTMLDivElement | null>(null)
  /** Viewport rect captured at pending start; the view is locked while dragging. */
  const viewportRectRef = useRef<DOMRect | null>(null)
  /** Keeps preview motion enabled for a moment after a cancelled drag. */
  const dragMotionTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Set while a pan gesture is running. */
  const pan = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null)
  /** The world position the selected node had before the last edit. */
  const anchor = useRef<{ id: string; screenX: number; screenY: number } | null>(null)
  /** The map whose initial framing has already run. */
  const framedFor = useRef<string | null>(null)
  /** Live resize session for window-level pointer listeners. */
  const resizeRef = useRef<ResizeSession | null>(null)
  const anchorTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tidySeq = useRef(0)
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingReveal = useRef<string | null>(null)

  const activeMeasurements = state !== null && measurements.mapId === state.id
    ? measurements.sizes
    : EMPTY_MEASUREMENTS
  const layout = useMemo(
    () => (state === null ? null : layoutTree(state.nodes, activeMeasurements)),
    [activeMeasurements, state],
  )
  const rootId = useMemo(() => state?.nodes.find((node) => node.parentId === null)?.id ?? null, [state])
  const rootTitle = useMemo(
    () => state?.nodes.find((node) => node.parentId === null)?.title ?? '',
    [state],
  )

  const changeEditing = useCallback((next: Editing | null): void => {
    editingRef.current = next
    setEditingState(next)
  }, [])

  const setResize = useCallback((next: ResizeSession | null): void => {
    resizeRef.current = next
    setResizeState(next)
  }, [])

  /** Show a short status message above the dock; screen readers hear it too. */
  const flashNotice = useCallback((message: string): void => {
    setTidyNotice(message)
    if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => {
      setTidyNotice('')
      noticeTimer.current = null
    }, 3200)
  }, [])

  const reportMeasure = useCallback((id: string, next: NodeMeasurement): void => {
    if (!Number.isFinite(next.width) || next.width <= 0 || !Number.isFinite(next.height) || next.height <= 0) return
    setMeasurements((previous) => {
      const mapId = stateIdRef.current
      if (mapId === null) return previous
      const base = previous.mapId === mapId ? previous.sizes : EMPTY_MEASUREMENTS
      const old = base.get(id)
      const oldIntrinsic = old?.intrinsicHeight ?? old?.height
      const nextIntrinsic = next.intrinsicHeight ?? next.height
      if (
        old !== undefined
        && Math.abs(old.width - next.width) < 0.5
        && Math.abs(old.height - next.height) < 0.5
        && oldIntrinsic !== undefined
        && Math.abs(oldIntrinsic - nextIntrinsic) < 0.5
      ) return previous
      const sizes = new Map(base)
      sizes.set(id, next)
      return { mapId, sizes }
    })
  }, [])

  const focusViewport = useCallback((): void => {
    viewport.current?.focus({ preventScroll: true })
  }, [])

  // Keep selection on a visible node: undo/redo or collapsing an ancestor can
  // otherwise leave it pointing into a hidden branch, where keyboard edits
  // would silently apply to something the user cannot see. When that happens,
  // move selection to the nearest visible ancestor.
  useEffect(() => {
    if (layout === null || state === null) return
    if (rootId === null) {
      if (selected !== null) setSelected(null)
      return
    }
    if (selected === null) {
      setSelected(rootId)
      return
    }
    const entry = layout.byId.get(selected)
    if (entry === undefined) {
      setSelected(rootId)
      return
    }
    if (!entry.hidden) return
    const path = pathTo(state.nodes, selected)
    for (let index = path.length - 1; index >= 0; index -= 1) {
      const ancestor = path[index]
      if (ancestor === undefined) continue
      if (layout.byId.get(ancestor.id)?.hidden === false) {
        setSelected(ancestor.id)
        return
      }
    }
    setSelected(rootId)
  }, [layout, rootId, selected, state])

  // Close an edit whose node vanished or became hidden underneath it.
  useEffect(() => {
    if (editing === null || layout === null) return
    const entry = layout.byId.get(editing.id)
    if (entry === undefined || entry.hidden) changeEditing(null)
  }, [changeEditing, editing, layout])

  // Give the viewport keyboard focus whenever the map is (re)laid out — opening
  // a map, folding, undo/redo — so single-key shortcuts keep working without
  // an extra click. Never steal focus from a field the user is typing in.
  useEffect(() => {
    if (state === null || layout === null || layout.width === 0) return
    const active = document.activeElement
    if (active instanceof HTMLElement && active.closest('.mm-canvas input, .mm-canvas textarea, .mm-node-toolbar, .mm-node-popover') !== null) return
    viewport.current?.focus({ preventScroll: true })
  }, [layout, state])

  // If removing an edit field drops focus to <body>, put it back on the map so
  // the next Tab/Enter (or Alt+Enter to edit again) still reaches the canvas.
  useEffect(() => {
    if (editing !== null) return
    const active = document.activeElement
    if (active === null || active === document.body) viewport.current?.focus({ preventScroll: true })
  }, [editing])

  // Track the viewport's CSS size for clamping the floating toolbar.
  useEffect(() => {
    const node = viewport.current
    if (node === null) return
    const update = (): void => {
      const width = node.clientWidth
      const height = node.clientHeight
      setViewportSize((previous) => (previous.width === width && previous.height === height ? previous : { width, height }))
    }
    update()
    window.addEventListener('resize', update)
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(update)
      observer.observe(node)
    }
    return () => {
      window.removeEventListener('resize', update)
      observer?.disconnect()
    }
  }, [])

  // Backfill existing maps saved before the default-title rule: a blank/default
  // map title follows an already-named root once on open. Replace deliberately
  // does not add an undo step, and the per-map guard stops the effect from
  // fighting the user when they intentionally clear the title field later.
  useEffect(() => {
    if (state === null || titleDefaultedFor.current === state.id) return
    titleDefaultedFor.current = state.id
    const root = state.nodes.find((node) => node.parentId === null)
    if (root === undefined || root.title === '') return
    if (state.title === '' || state.title === t('canvas.untitledMap')) {
      editor.replace({ ...state, title: root.title.slice(0, LIMITS.mapTitle) })
    }
  }, [editor, state, t])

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
    // Wait for real DOM sizes: fitting an estimated layout would be wrong and
    // `framedFor` would prevent a later correction.
    if (!layout.visible.every((entry) => activeMeasurements.has(entry.node.id))) return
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
  }, [activeMeasurements, layout, state])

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
    setView((current) => ({
      ...current,
      x: pinned.screenX - entry.x * current.scale,
      y: pinned.screenY - entry.y * current.scale,
    }))
    // Measurement updates can reflow the tree across several commits. Keep
    // pinning through that settle window instead of clearing on the first
    // layout; then release so later unrelated edits do not move the viewport.
    if (anchorTimer.current !== null) clearTimeout(anchorTimer.current)
    anchorTimer.current = setTimeout(() => {
      if (anchor.current === pinned) anchor.current = null
      anchorTimer.current = null
    }, 180)
  }, [layout])

  useEffect(() => () => {
    if (anchorTimer.current !== null) clearTimeout(anchorTimer.current)
    if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
    if (dragMotionTimer.current !== null) clearTimeout(dragMotionTimer.current)
    const active = dragRef.current
    if (active !== null) {
      dragRef.current = null
      releasePointerCapture(active.captureElement, active.pointerId)
    }
  }, [])

  // Search/reveal may expand collapsed branches. Centre only once the target
  // has real measured coordinates in a visible layout.
  useLayoutEffect(() => {
    const id = pendingReveal.current
    if (id === null || layout === null || !activeMeasurements.has(id)) return
    const entry = layout.byId.get(id)
    const node = viewport.current
    if (entry === undefined || entry.hidden || node === null) return
    pendingReveal.current = null
    const rect = node.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    setView((current) => ({
      ...current,
      x: rect.width / 2 - (entry.x + entry.width / 2) * current.scale,
      y: rect.height / 2 - (entry.y + entry.height / 2) * current.scale,
    }))
    node.focus({ preventScroll: true })
  }, [activeMeasurements, layout, revealVersion])

  /** Remember where a node is on screen, then run an edit. */
  const withAnchor = useCallback((id: string, edit: () => void): void => {
    const entry = layout?.byId.get(id)
    if (entry !== undefined) {
      anchor.current = {
        id,
        screenX: entry.x * view.scale + view.x,
        screenY: entry.y * view.scale + view.y,
      }
      if (anchorTimer.current !== null) clearTimeout(anchorTimer.current)
      anchorTimer.current = setTimeout(() => {
        if (anchor.current !== null && anchor.current.id === id) anchor.current = null
        anchorTimer.current = null
      }, 180)
    }
    edit()
  }, [layout, view])

  /** Add a child to the selected node and start editing it. */
  const addChildTo = useCallback((parentId: string): void => {
    const base = stateRef.current
    if (base === null) return
    withAnchor(parentId, () => {
      const result = addChild(base, parentId)
      if (result.newNodeId === '') return
      stateRef.current = result.state
      editor.commit(result.state)
      setSelected(result.newNodeId)
      changeEditing({ kind: 'title', id: result.newNodeId, value: '', isNew: true, returnTo: parentId })
    })
  }, [changeEditing, editor, withAnchor])

  /** Add a sibling of the selected node and start editing it. */
  const addSiblingTo = useCallback((id: string): void => {
    const base = stateRef.current
    if (base === null) return
    withAnchor(id, () => {
      const result = addSibling(base, id)
      if (result.newNodeId === '') return
      stateRef.current = result.state
      editor.commit(result.state)
      setSelected(result.newNodeId)
      changeEditing({ kind: 'title', id: result.newNodeId, value: '', isNew: true, returnTo: id })
    })
  }, [changeEditing, editor, withAnchor])

  /** Delete the selected node and its subtree. */
  const deleteSelected = useCallback((): void => {
    const base = stateRef.current
    if (base === null || selected === null) return
    const node = base.nodes.find((entry) => entry.id === selected)
    if (node === undefined || node.parentId === null) return
    const count = descendantsOf(base.nodes, selected).length
    const message = count === 0
      ? format(t('canvas.delete.confirmLeaf'), { title: node.title })
      : format(t('canvas.delete.confirm'), { title: node.title, count })
    if (!window.confirm(message)) return
    const parent = node.parentId
    const next = removeNode(base, selected)
    stateRef.current = next
    editor.commit(next)
    setSelected(parent)
    setDrawer(false)
    changeEditing(null)
    focusViewport()
  }, [changeEditing, editor, focusViewport, selected, t])

  /** Copy the selected branch as Markdown. */
  const copyBranch = useCallback(async (): Promise<void> => {
    const base = stateRef.current
    if (base === null || selected === null) return
    const text = toMarkdown(base.nodes, selected)
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard access can be denied; fall back to a selectable prompt so the
      // text is still obtainable rather than silently lost.
      window.prompt(t('canvas.copy'), text)
    }
  }, [selected, t])

  /** Reveal a node that may be inside a collapsed branch. */
  const reveal = useCallback((id: string): void => {
    const current = stateRef.current
    if (current === null) return
    const path = pathTo(current.nodes, id)
    const collapsed = path.filter((node) => node.collapsed && node.id !== id)
    let next = current
    if (collapsed.length > 0) {
      for (const node of collapsed) next = toggleCollapsed(next, node.id)
      if (next !== current) {
        stateRef.current = next
        editor.commit(next)
      }
    }
    setSelected(id)
    pendingReveal.current = id
    setRevealVersion((version) => version + 1)
    // The layout effect above centres the node once it is measured and visible.
  }, [editor])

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

  /** Begin editing a node's title. */
  const startEditingTitle = useCallback((id: string): void => {
    const node = stateRef.current?.nodes.find((entry) => entry.id === id)
    if (node === undefined) return
    // Any path into editing (double-click, menu, Alt+Enter) also makes this
    // the selected node, so finishing the edit keeps the keyboard on it.
    setSelected(id)
    changeEditing({ kind: 'title', id, value: node.title })
  }, [changeEditing])

  /**
   * Apply the in-progress edit to the editor and return the committed state.
   *
   * A brand-new node's first title commit uses `replace` rather than `commit`,
   * keeping "add + name" as one undo step; its initial add already recorded the
   * pre-add document in history.
   */
  const commitEditingState = useCallback((options?: { readonly keepTitleEditing?: boolean }): MapState | null => {
    const active = editingRef.current
    const base = stateRef.current
    if (base === null) return null
    if (active === null) return base
    let committed = base
    if (active.kind === 'title') {
      const node = base.nodes.find((entry) => entry.id === active.id)
      if (node === undefined) {
        changeEditing(null)
      } else {
        const value = normaliseNodeTitle(active.value)
        // An emptied title falls back to its visible placeholder so every node
        // has a real searchable/copyable title. For a new node this replacement
        // still does not add a history step, so "add + confirm" stays one undo.
        const nextTitle = value === ''
          ? (node.parentId === null ? t('canvas.rootPlaceholder') : t('canvas.emptyNode'))
          : value
        if (nextTitle !== node.title) {
          let next = rename(base, active.id, nextTitle)
          if (next !== base) {
            // The map title defaults to the root node's content: while the
            // header still shows that default (or mirrors the old root), a root
            // rename carries it along. A custom map title is never overwritten.
            if (node.parentId === null) {
              const stillDefault = base.title === ''
                || base.title === node.title
                || base.title === t('canvas.untitledMap')
              if (stillDefault) {
                const synced = nextTitle.slice(0, LIMITS.mapTitle)
                if (synced !== next.title) next = { ...next, title: synced }
              }
            }
            if (active.isNew === true) editor.replace(next)
            else editor.commit(next)
            committed = next
            stateRef.current = next
          }
        }
        if (options?.keepTitleEditing === true) {
          // Clear isNew/returnTo but keep the same raw value so the textarea
          // stays mounted and the caret/selection are preserved.
          changeEditing({ kind: 'title', id: active.id, value: active.value })
        } else {
          changeEditing(null)
        }
      }
    } else {
      const node = base.nodes.find((entry) => entry.id === active.id)
      if (node !== undefined && active.value !== node.note) {
        const next = setNote(base, active.id, active.value)
        if (next !== base) {
          editor.commit(next)
          committed = next
          stateRef.current = next
        }
      }
      changeEditing(null)
    }
    return committed
  }, [changeEditing, editor, t])

  /**
   * Commit the in-progress edit once.
   *
   * Reading through `editingRef` makes Enter followed by the input's blur (or
   * an unmount blur) idempotent. `expectedId` guards the narrow race where an
   * old input's blur lands after Tab has already opened the new child's input.
   */
  const commitEditing = useCallback((refocus = false, expectedId?: string): void => {
    const active = editingRef.current
    if (active === null) return
    if (expectedId !== undefined && active.id !== expectedId) return
    commitEditingState()
    changeEditing(null)
    if (refocus) focusViewport()
  }, [changeEditing, commitEditingState, focusViewport])

  /**
   * Tab inside a title field: commit that title and add a child in one action,
   * then focus the new child's input. This is the mind-map flow users expect
   * (type a topic → Tab → keep going deeper); previously Tab only moved focus.
   * The second commit still uses the freshly committed state, so the title
   * just typed is never lost from the child's parent.
   */
  const commitTitleAndAddChild = useCallback((id: string): void => {
    const active = editingRef.current
    if (active === null || active.kind !== 'title' || active.id !== id) return
    const committed = commitEditingState()
    if (committed === null) {
      changeEditing(null)
      focusViewport()
      return
    }
    const child = addChild(committed, id)
    if (child.newNodeId === '') {
      changeEditing(null)
      focusViewport()
      return
    }
    withAnchor(id, () => {
      stateRef.current = child.state
      editor.commit(child.state)
      setSelected(child.newNodeId)
      changeEditing({ kind: 'title', id: child.newNodeId, value: '', isNew: true, returnTo: id })
    })
  }, [changeEditing, commitEditingState, editor, focusViewport, withAnchor])

  /** Cancel the in-progress edit. */
  const cancelEditing = useCallback((): void => {
    const active = editingRef.current
    if (active === null) return
    // Esc on a node that was just created rolls back that add (including any
    // placeholder title) as a single undo step. The old code committed a
    // deletion on top, leaving two history entries and an untitled ghost.
    const base = stateRef.current
    if (active.kind === 'title' && active.isNew === true && base !== null) {
      const node = base.nodes.find((entry) => entry.id === active.id)
      setSelected(active.returnTo ?? node?.parentId ?? null)
      editor.undo()
    }
    changeEditing(null)
    focusViewport()
  }, [changeEditing, editor, focusViewport])

  /** Fold or expand one node with the same viewport anchor as the fold button. */
  const toggleCollapsedNode = useCallback((id: string): void => {
    const base = stateRef.current
    if (base === null) return
    if (childrenOf(base.nodes, id).length === 0) return
    withAnchor(id, () => {
      const next = toggleCollapsed(base, id)
      if (next === base) return
      stateRef.current = next
      editor.commit(next)
    })
  }, [editor, withAnchor])

  /** Start dragging a resize handle; preview is transient until pointerup. */
  const beginResize = useCallback((
    event: React.PointerEvent<HTMLElement>,
    id: string,
    mode: 'width' | 'both',
  ): void => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const base = stateRef.current
    const entry = layout?.byId.get(id)
    const node = base?.nodes.find((candidate) => candidate.id === id)
    const viewportNode = viewport.current
    if (base === null || entry === undefined || node === undefined || viewportNode === null) return
    setSelected(id)
    const rect = viewportNode.getBoundingClientRect()
    const scale = view.scale > 0 ? view.scale : 1
    const startX = (event.clientX - rect.left - view.x) / scale
    const startY = (event.clientY - rect.top - view.y) / scale
    const intrinsicHeight = activeMeasurements.get(id)?.intrinsicHeight ?? entry.height
    const session: ResizeSession = {
      id,
      mode,
      pointerId: event.pointerId,
      handle: event.currentTarget,
      startX,
      startY,
      originWidth: entry.width,
      originMinHeight: node.style?.minHeight,
      intrinsicHeight,
      width: entry.width,
      minHeight: node.style?.minHeight,
    }
    setResize(session)
    capturePointer(event.currentTarget, event.pointerId)
  }, [activeMeasurements, layout, setResize, view])

  const finishResize = useCallback((commitChange: boolean): void => {
    const active = resizeRef.current
    if (active === null) return
    resizeRef.current = null
    setResizeState(null)
    releasePointerCapture(active.handle, active.pointerId)
    if (commitChange) {
      const base = stateRef.current
      if (base !== null) {
        let next = base
        // Dragging only the corner vertically must not turn an automatic width
        // into a fixed width that merely happens to equal the old measurement.
        if (active.width !== active.originWidth) next = setNodeWidth(next, active.id, active.width)
        if (active.mode === 'both' && active.minHeight !== active.originMinHeight) {
          next = setNodeMinHeight(next, active.id, active.minHeight)
        }
        if (next !== base) {
          stateRef.current = next
          editorRef.current.commit(next)
        }
      }
    }
    focusViewport()
  }, [focusViewport])

  const cancelResize = useCallback((): void => {
    const active = resizeRef.current
    if (active === null) return
    resizeRef.current = null
    setResizeState(null)
    releasePointerCapture(active.handle, active.pointerId)
    focusViewport()
  }, [focusViewport])

  // Window-level listeners track the pointer even outside the handle; pointer
  // capture is helpful but not required (embedded/test DOMs may lack it).
  useEffect(() => {
    if (resize === null) return
    const onMove = (event: PointerEvent): void => {
      const active = resizeRef.current
      if (active === null || event.pointerId !== active.pointerId) return
      const node = viewport.current
      if (node === null) return
      const rect = node.getBoundingClientRect()
      const viewNow = viewRef.current
      const scale = viewNow.scale > 0 ? viewNow.scale : 1
      const x = (event.clientX - rect.left - viewNow.x) / scale
      const y = (event.clientY - rect.top - viewNow.y) / scale
      const width = Math.round(Math.max(
        STYLE_LIMITS.widthMin,
        Math.min(STYLE_LIMITS.widthMax, active.originWidth + (x - active.startX)),
      ))
      let minHeight: number | undefined = active.minHeight
      if (active.mode === 'both') {
        const baseline = Math.max(active.originMinHeight ?? active.intrinsicHeight, active.intrinsicHeight)
        const raw = baseline + (y - active.startY)
        minHeight = raw <= active.intrinsicHeight + 1
          ? undefined
          : Math.min(STYLE_LIMITS.minHeightMax, Math.round(raw))
      }
      if (width === active.width && minHeight === active.minHeight) return
      const next: ResizeSession = { ...active, width, minHeight }
      resizeRef.current = next
      setResizeState(next)
    }
    const onUp = (event: PointerEvent): void => {
      const active = resizeRef.current
      if (active === null || event.pointerId !== active.pointerId) return
      finishResize(true)
    }
    const onCancel = (event: PointerEvent): void => {
      const active = resizeRef.current
      if (active === null || event.pointerId !== active.pointerId) return
      cancelResize()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || resizeRef.current === null) return
      event.preventDefault()
      cancelResize()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
    }
  }, [cancelResize, finishResize, resize !== null])

  /** Start one whole-map tidy session from the latest committed document. */
  const startTidy = useCallback((): void => {
    if (tidy !== null || dragRef.current !== null || resizeRef.current !== null) return
    if (editingRef.current !== null) {
      const committed = commitEditingState()
      if (committed === null) return
    }
    const base = stateRef.current
    if (base === null || base.nodes.length === 0) return
    tidySeq.current += 1
    setTidy({ jobId: tidySeq.current, state: base })
  }, [commitEditingState, tidy])

  /** Apply the measured common size once; stale measurements are discarded. */
  const finishTidy = useCallback((size: UniformSize | null): void => {
    const job = tidy
    setTidy(null)
    if (job === null) return
    const current = stateRef.current
    if (current === null || current.id !== job.state.id) return
    if (current !== job.state) {
      flashNotice(t('canvas.tidy.stale'))
      return
    }
    if (size === null) {
      flashNotice(t('canvas.tidy.failed'))
      return
    }
    const next = uniformiseNodes(current, size.width, size.height)
    if (next === current) {
      flashNotice(t('canvas.tidy.already'))
      return
    }
    const anchorId = selected ?? rootId ?? ''
    withAnchor(anchorId, () => {
      stateRef.current = next
      editor.commit(next)
    })
    flashNotice(format(t('canvas.tidy.done'), {
      width: size.width,
      height: size.height,
      count: next.nodes.length,
    }))
  }, [editor, flashNotice, rootId, selected, t, tidy, withAnchor])

  const isStyleAction = (action: NodeToolbarAction): boolean => (
    action.type === 'toggleStyle'
    || action.type === 'textColor'
    || action.type === 'fontSize'
    || action.type === 'align'
    || action.type === 'fillColor'
    || action.type === 'clearFormat'
    || action.type === 'width'
    || action.type === 'minHeight'
  )

  /**
   * Shared command path for the floating toolbar, bottom dock and context menu.
   * Every branch reads the synchronously maintained `stateRef`, so committing a
   * title and then applying a style or adding a child never uses stale state.
   */
  const runNodeCommand = useCallback((action: NodeToolbarAction): void => {
    const currentEditing = editingRef.current
    const editingTitle = currentEditing?.kind === 'title'
    if (action.type === 'editText') {
      if (editingTitle && currentEditing.id === selected) {
        canvasRoot.current?.querySelector<HTMLTextAreaElement>('.mm-node__input')?.focus({ preventScroll: true })
        return
      }
      if (currentEditing !== null) commitEditingState()
      if (selected !== null) startEditingTitle(selected)
      return
    }
    if (action.type === 'delete') {
      // Deleting the edited node discards its uncommitted text; nothing to save.
      deleteSelected()
      return
    }
    if (currentEditing !== null) {
      const keepTitle = editingTitle && (isStyleAction(action) || action.type === 'copy')
      const committed = commitEditingState({ keepTitleEditing: keepTitle })
      if (committed === null) return
    }
    const base = stateRef.current
    const id = selected
    if (base === null || id === null) return
    const node = base.nodes.find((candidate) => candidate.id === id)
    if (node === undefined) return
    const commit = (next: MapState): void => {
      if (next === base) return
      stateRef.current = next
      editor.commit(next)
    }
    switch (action.type) {
      case 'addChild':
        addChildTo(id)
        return
      case 'addSibling':
        addSiblingTo(id)
        return
      case 'toggleStyle':
        commit(toggleNodeStyle(base, id, action.key))
        return
      case 'textColor':
        commit(patchNodeStyle(base, id, { textColor: action.value === 'default' ? undefined : action.value }))
        return
      case 'fontSize':
        commit(patchNodeStyle(base, id, { fontSize: action.value === undefined || action.value === 'md' ? undefined : action.value }))
        return
      case 'align':
        commit(patchNodeStyle(base, id, { align: action.value === 'left' ? undefined : action.value }))
        return
      case 'fillColor':
        commit(patchNodeStyle(base, id, { fillColor: action.value === 'default' ? undefined : action.value }))
        return
      case 'clearFormat':
        commit(resetNodeTextStyle(base, id))
        return
      case 'width':
        commit(setNodeWidth(base, id, action.value))
        return
      case 'minHeight':
        commit(setNodeMinHeight(base, id, action.value))
        return
      case 'details':
        setDrawer(true)
        focusViewport()
        return
      case 'copy':
        void copyBranch()
        return
      case 'toggleCollapse':
        toggleCollapsedNode(id)
        return
      case 'reorder': {
        const next = reorderNode(base, id, action.direction)
        if (next !== base) withAnchor(id, () => commit(next))
        return
      }
      case 'indent': {
        const next = indentNode(base, id)
        if (next !== base) withAnchor(id, () => commit(next))
        return
      }
      case 'outdent': {
        const next = outdentNode(base, id)
        if (next !== base) withAnchor(id, () => commit(next))
        return
      }
      default:
        return
    }
  }, [
    addChildTo,
    addSiblingTo,
    commitEditingState,
    copyBranch,
    deleteSelected,
    editor,
    focusViewport,
    selected,
    startEditingTitle,
    toggleCollapsedNode,
    withAnchor,
  ])

  const closeFind = useCallback((): void => {
    setFindOpen(false)
    setQuery('')
    focusViewport()
  }, [focusViewport])

  const openFind = useCallback((): void => {
    if (findOpen) {
      const input = findInput.current
      input?.focus()
      input?.select()
      return
    }
    setFindOpen(true)
  }, [findOpen])

  // The find input mounts when the panel opens; focus/select after that commit.
  useEffect(() => {
    if (!findOpen) return
    findInput.current?.focus()
    findInput.current?.select()
  }, [findOpen])

  /** Close the node menu and give focus back to the map when nothing else took it. */
  const closeMenu = useCallback((): void => {
    setMenu(null)
    window.requestAnimationFrame(() => {
      const active = document.activeElement
      // If a new menu has already opened and focused its first item (e.g. a
      // right-click on another node while the old menu closes), leave it alone.
      // Only pull focus back to the map when nothing else claimed it.
      if (active === null || active === document.body) focusViewport()
    })
  }, [focusViewport])

  /** Open the node menu at the selected node's on-screen corner (keyboard path). */
  const openMenuForSelection = useCallback((): void => {
    if (selected === null || state === null || layout === null) return
    const entry = layout.byId.get(selected)
    const node = viewport.current
    if (entry === undefined || entry.hidden || node === null) return
    const rect = node.getBoundingClientRect()
    const width = entry.width
    const height = entry.height
    setMenu({
      x: Math.round(rect.left + (entry.x + width) * view.scale + view.x),
      y: Math.round(rect.top + (entry.y + height) * view.scale + view.y),
    })
  }, [layout, selected, state, view])

  /** Keyboard router for the whole canvas surface. */
  const onCanvasKeyDown = useCallback((event: KeyboardEvent): void => {
    // Never take a key while an IME is composing: that is what breaks Chinese input.
    if (event.isComposing || event.keyCode === 229 || event.key === 'Process') return
    if (helpOpen || menu !== null || dragRef.current !== null || resizeRef.current !== null) return

    const target = event.target instanceof HTMLElement ? event.target : null
    const textEntry = target !== null
      && (target.isContentEditable
        || target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') !== null)
    const titleEntry = target !== null && target.closest('.mm-node__input') !== null
    const mod = event.metaKey || event.ctrlKey
    const key = event.key

    // Save is a document-level action: intercept even while a field has focus
    // so Ctrl/Cmd+S never opens the browser's "save page" dialog.
    if (mod && !event.altKey && key.toLowerCase() === 's') {
      event.preventDefault()
      editor.retry()
      return
    }
    // Whole-node formatting shortcuts work on the canvas and while a title
    // textarea is focused, but never during IME composition (guarded above).
    if (mod && !event.altKey && !event.shiftKey && (!textEntry || titleEntry)) {
      const lower = key.toLowerCase()
      if (lower === 'b' || lower === 'i' || lower === 'u') {
        event.preventDefault()
        if (selected !== null) {
          runNodeCommand({
            type: 'toggleStyle',
            key: lower === 'b' ? 'bold' : lower === 'i' ? 'italic' : 'underline',
          })
        }
        return
      }
    }
    // F6 provides a keyboard path into the floating toolbar. With the toolbar
    // visible only while editing, this must work from the title textarea too;
    // Tab inside that textarea keeps its "commit + add child" semantics.
    if (key === 'F6' && !mod && !event.altKey && !event.shiftKey) {
      const toolbar = canvasRoot.current?.querySelector<HTMLElement>('.mm-node-toolbar')
      if (toolbar === null || toolbar === undefined) return
      event.preventDefault()
      const activeElement = document.activeElement
      if (activeElement instanceof HTMLElement && toolbar.contains(activeElement)) {
        const titleInput = canvasRoot.current?.querySelector<HTMLTextAreaElement>('.mm-node__input')
        if (titleInput !== null && titleInput !== undefined) titleInput.focus({ preventScroll: true })
        else focusViewport()
        return
      }
      toolbar.querySelector<HTMLElement>('button:not([disabled])')?.focus({ preventScroll: true })
      return
    }

    // Text fields own their keys — native undo, word navigation, IME and
    // clipboard semantics must survive untouched.
    if (textEntry) return

    if (!event.altKey && mod) {
      const lower = key.toLowerCase()
      if (lower === 'z') {
        event.preventDefault()
        changeEditing(null)
        if (event.shiftKey) editor.redo()
        else editor.undo()
        return
      }
      if (lower === 'y' && !event.shiftKey) {
        event.preventDefault()
        changeEditing(null)
        editor.redo()
        return
      }
      if (lower === 'f' && !event.shiftKey) {
        event.preventDefault()
        openFind()
        return
      }
      return
    }
    // Alt-modified chords are structural moves, handled below after the
    // focused-control guard; Alt+Z/Y/F must not alias the plain shortcuts.
    if (event.altKey && mod) return

    // Let focused controls keep Enter/Space/arrow semantics. Without this guard
    // Enter on a fold button both toggled the fold and added a node, and Delete
    // on any toolbar control deleted the selected node.
    const interactive = target?.closest(
      'button, a, input, textarea, select, [role="menuitem"], [role="checkbox"], [role="button"], [role="switch"], [role="tab"]',
    ) ?? null

    if (key === 'Escape') {
      if (editingRef.current !== null) {
        event.preventDefault()
        cancelEditing()
      } else if (findOpen) {
        event.preventDefault()
        closeFind()
      } else if (drawer) {
        event.preventDefault()
        setDrawer(false)
        focusViewport()
      }
      return
    }
    if (interactive !== null) return
    if (key === 'ContextMenu' || (event.shiftKey && key === 'F10')) {
      if (selected !== null) {
        event.preventDefault()
        openMenuForSelection()
      }
      return
    }
    if (event.shiftKey && key === 'Tab') return
    if (key === '?' && !event.altKey) {
      event.preventDefault()
      setHelpOpen(true)
      return
    }
    if (selected === null) return

    if (event.altKey) {
      if (event.shiftKey || state === null) return
      if (key === 'Enter') {
        event.preventDefault()
        if (!event.repeat) startEditingTitle(selected)
        return
      }
      if (key !== 'ArrowUp' && key !== 'ArrowDown' && key !== 'ArrowLeft' && key !== 'ArrowRight') return
      // Claim the chord even at a boundary (first sibling / top level), so
      // Alt+Left cannot trigger the browser's Back navigation.
      event.preventDefault()
      let next = state
      switch (key) {
        case 'ArrowUp': next = reorderNode(state, selected, 'up'); break
        case 'ArrowDown': next = reorderNode(state, selected, 'down'); break
        case 'ArrowLeft': next = outdentNode(state, selected); break
        case 'ArrowRight': next = indentNode(state, selected); break
      }
      if (next !== state) {
        editor.commit(next)
        setSelected(selected)
      }
      return
    }

    if (event.shiftKey) return
    switch (key) {
      case 'Enter':
        event.preventDefault()
        if (event.repeat) return
        if (selected === rootId) addChildTo(selected)
        else addSiblingTo(selected)
        return
      case 'Tab':
        event.preventDefault()
        if (event.repeat) return
        addChildTo(selected)
        return
      case 'Delete':
      case 'Backspace':
        event.preventDefault()
        if (event.repeat) return
        deleteSelected()
        return
      case ' ':
        event.preventDefault()
        if (event.repeat) return
        toggleCollapsedNode(selected)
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
  }, [
    addChildTo,
    addSiblingTo,
    cancelEditing,
    changeEditing,
    closeFind,
    deleteSelected,
    drawer,
    editor,
    findOpen,
    focusViewport,
    helpOpen,
    menu,
    moveSelection,
    openFind,
    openMenuForSelection,
    rootId,
    runNodeCommand,
    selected,
    state,
    startEditingTitle,
    toggleCollapsedNode,
  ])

  /**
   * A window-level listener, scoped to this canvas, fixes the focus-hole bug:
   * when an edit input unmounts or the user clicks non-focusable canvas chrome,
   * focus can fall to <body>, where React's bubbled onKeyDown never fires —
   * Tab then moved focus instead of adding a child. Events from other panels
   * (sidebar inputs/buttons) are deliberately ignored.
   */
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const root = canvasRoot.current
      if (root === null) return
      const target = event.target
      const inside = target instanceof Node && root.contains(target)
      const unfocused = target === null || target === document.body || target === document.documentElement
      if (!inside && !unfocused) return
      onCanvasKeyDown(event)
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [onCanvasKeyDown])

  // Pointer handling: pan on the background, drag nodes.
  const onPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    // A press on a node is that node's business, not the viewport's.
    if (target.closest('.mm-node') !== null) return
    if (target.closest('.mm-drawer') !== null) return
    if (target.closest('.mm-node-toolbar') !== null) return
    if (target.closest('.mm-node-popover') !== null) return
    setSelected(null)
    const node = viewport.current
    if (node === null) return
    pan.current = { x: event.clientX, y: event.clientY, originX: view.x, originY: view.y }
    capturePointer(node, event.pointerId)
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
      releasePointerCapture(node, event.pointerId)
      delete node.dataset.panning
    }
  }, [])

  /** Schedule or stop the short window that keeps preview transforms animated. */
  const settleDragMotion = useCallback((keep: boolean): void => {
    if (dragMotionTimer.current !== null) {
      clearTimeout(dragMotionTimer.current)
      dragMotionTimer.current = null
    }
    if (!keep) {
      setDragMotion(false)
      return
    }
    dragMotionTimer.current = setTimeout(() => {
      dragMotionTimer.current = null
      setDragMotion(false)
    }, DRAG_TRANSITION_MS + 24)
  }, [])

  /** Drop the live session and its render state; optionally animate back. */
  const clearDragView = useCallback((keepMotion: boolean): void => {
    const active = dragRef.current
    dragRef.current = null
    setDragView(null)
    if (active !== null) releasePointerCapture(active.captureElement, active.pointerId)
    settleDragMotion(keepMotion)
  }, [settleDragMotion])

  const onPointerCancel = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    if (pan.current !== null) {
      pan.current = null
      const node = viewport.current
      if (node !== null) {
        releasePointerCapture(node, event.pointerId)
        delete node.dataset.panning
      }
    }
    if (dragRef.current !== null) clearDragView(true)
  }, [clearDragView])

  const onLostPointerCapture = useCallback((): void => {
    if (pan.current !== null) {
      pan.current = null
      const node = viewport.current
      if (node !== null) delete node.dataset.panning
    }
    // Releasing capture without a pointerup (browser gesture cancellation)
    // must not leave a ghost drag active.
    if (dragRef.current !== null) clearDragView(true)
  }, [clearDragView])

  // A native, non-passive wheel listener: React registers wheel on the root as
  // passive, which makes preventDefault ineffective and lets the page/trackpad
  // scroll underneath the canvas. Plain two-finger scrolling pans the map;
  // Ctrl/Cmd + wheel (including trackpad pinch) keeps zooming around the pointer.
  useEffect(() => {
    const node = viewport.current
    if (node === null) return
    const onWheel = (event: WheelEvent): void => {
      // A drag's hit-testing and ghost both assume the view is fixed.
      if (dragRef.current !== null) {
        event.preventDefault()
        return
      }
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const rect = node.getBoundingClientRect()
        const pointerX = event.clientX - rect.left
        const pointerY = event.clientY - rect.top
        const factor = wheelZoomFactor(event.deltaY, event.deltaMode)
        setView((current) => {
          const next = clampScale(current.scale * factor)
          // Zoom around the pointer so the point under the cursor stays put.
          return {
            scale: next,
            x: pointerX - ((pointerX - current.x) / current.scale) * next,
            y: pointerY - ((pointerY - current.y) / current.scale) * next,
          }
        })
        return
      }
      // The detail drawer contains its own scrollable note; let it scroll.
      const target = event.target instanceof Element ? event.target : null
      if (target !== null && target.closest('.mm-drawer, .mm-node-toolbar, .mm-node-popover') !== null) return
      if (event.deltaX === 0 && event.deltaY === 0) return
      event.preventDefault()
      const dx = wheelDeltaPixels(event.deltaX, event.deltaMode)
      const dy = wheelDeltaPixels(event.deltaY, event.deltaMode)
      setView((current) => ({ ...current, x: current.x - dx, y: current.y - dy }))
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => { node.removeEventListener('wheel', onWheel) }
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
    if ((event.target as HTMLElement).closest('input, textarea, button, select') !== null) return
    const base = stateRef.current
    const dragged = base?.nodes.find((entry) => entry.id === id)
    // The root has no parent and cannot be restructured by dragging.
    if (base === null || dragged === undefined || dragged.parentId === null) return
    const entry = layout?.byId.get(id)
    if (entry === undefined || entry.hidden) return
    const viewportNode = viewport.current
    if (viewportNode === null) return
    setSelected(id)
    focusViewport()
    const rect = viewportNode.getBoundingClientRect()
    const viewNow = viewRef.current
    const scale = viewNow.scale > 0 ? viewNow.scale : 1
    const nodeScreenLeft = rect.left + viewNow.x + entry.x * scale
    const nodeScreenTop = rect.top + viewNow.y + entry.y * scale
    viewportRectRef.current = rect
    if (dragMotionTimer.current !== null) {
      clearTimeout(dragMotionTimer.current)
      dragMotionTimer.current = null
    }
    setDragMotion(false)
    dragRef.current = {
      id,
      pointerId: event.pointerId,
      captureElement: event.currentTarget,
      startClientX: event.clientX,
      startClientY: event.clientY,
      grabScreenX: event.clientX - nodeScreenLeft,
      grabScreenY: event.clientY - nodeScreenTop,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
      active: false,
      forbidden: null,
      over: null,
      zone: null,
      invalid: false,
      intent: null,
      plan: null,
      reactKey: '',
    }
    // Capture on the NODE, never on the viewport. Capturing on the viewport
    // retargets pointerup to it, so the browser computes click/dblclick on the
    // common ancestor (viewport) and the node's onDoubleClick never fires.
    capturePointer(event.currentTarget, event.pointerId)
  }, [focusViewport, layout])

  /** Move the ghost to the latest pointer position, in viewport pixels. */
  const placeGhost = useCallback((clientX: number, clientY: number): void => {
    const active = dragRef.current
    const ghost = ghostRef.current
    const rect = viewportRectRef.current
    if (active === null || !active.active || ghost === null || rect === null) return
    const x = clientX - rect.left - active.grabScreenX
    const y = clientY - rect.top - active.grabScreenY
    ghost.style.transform = `translate3d(${String(x)}px, ${String(y)}px, 0)`
  }, [])

  /** Track a drag and resolve its target. */
  const trackDrag = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    const active = dragRef.current
    if (active === null || layout === null) return
    if (active.pointerId !== event.pointerId) return
    const base = stateRef.current
    const node = viewport.current
    if (node === null || base === null) return
    active.lastClientX = event.clientX
    active.lastClientY = event.clientY

    if (!active.active) {
      const dx = event.clientX - active.startClientX
      const dy = event.clientY - active.startClientY
      if (dx * dx + dy * dy <= DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) return
      active.active = true
      active.forbidden = new Set([
        active.id,
        ...descendantsOf(base.nodes, active.id).map((entry) => entry.id),
      ])
      const rect = viewportRectRef.current ?? node.getBoundingClientRect()
      viewportRectRef.current = rect
      active.reactKey = ''
      setDragMotion(true)
      setDragView({ id: active.id, plan: null, targetId: null, zone: null, invalid: false })
    }

    const rect = viewportRectRef.current ?? node.getBoundingClientRect()
    const viewNow = viewRef.current
    const scale = viewNow.scale > 0 ? viewNow.scale : 1
    const x = (event.clientX - rect.left - viewNow.x) / scale
    const y = (event.clientY - rect.top - viewNow.y) / scale
    placeGhost(event.clientX, event.clientY)

    // Hit-test the committed layout, never the moving preview. The dragged
    // subtree stays forbidden; hovering a descendant only shows the invalid cue.
    const forbidden = active.forbidden ?? new Set<string>()
    const previousOver = active.over
    const previousZone = active.zone
    const margin = DRAG_ZONE_HYSTERESIS_PX / scale
    let over: string | null = null
    let zone: DropZone | null = null
    let invalid = false
    for (const entry of layout.visible) {
      if (x < entry.x || x > entry.x + entry.width || y < entry.y || y > entry.y + entry.height) continue
      if (entry.node.id === active.id) continue
      if (forbidden.has(entry.node.id)) {
        invalid = true
        break
      }
      over = entry.node.id
      zone = zoneAt(entry, y, {
        root: entry.node.parentId === null,
        previous: previousOver === over ? previousZone : null,
        margin,
      })
      break
    }

    let intent: DropIntent | null = null
    let plan: DropPlan | null = null
    if (over !== null && zone !== null && !invalid) {
      intent = intentAt(zone, over)
      plan = planDrop(base, active.id, intent)
    }
    active.over = over
    active.zone = zone
    active.invalid = invalid
    active.intent = intent
    active.plan = plan

    const nextKey = plan !== null
      ? `plan:${plan.key}:${over ?? ''}:${zone ?? ''}`
      : invalid
        ? 'invalid'
        : over === null
          ? ''
          : `noop:${over}:${zone ?? ''}`
    if (nextKey !== active.reactKey) {
      active.reactKey = nextKey
      setDragView({ id: active.id, plan, targetId: over, zone, invalid })
    }
  }, [layout, placeGhost])

  /** Finish a drag. */
  const endDrag = useCallback((releaseClientX?: number, releaseClientY?: number): void => {
    const active = dragRef.current
    if (active === null) return
    if (!active.active) {
      clearDragView(false)
      return
    }
    // A release outside the viewport cancels instead of committing the last
    // hovered target. jsdom reports a 0x0 viewport, so only apply this when
    // the browser gave us real viewport geometry.
    const rect = viewportRectRef.current
    if (
      releaseClientX !== undefined
      && releaseClientY !== undefined
      && rect !== null
      && rect.width > 0
      && rect.height > 0
      && (
        releaseClientX < rect.left
        || releaseClientX > rect.right
        || releaseClientY < rect.top
        || releaseClientY > rect.bottom
      )
    ) {
      clearDragView(true)
      focusViewport()
      return
    }
    const base = stateRef.current
    let next: MapState | null = null
    if (base !== null && active.over !== null && active.zone !== null && !active.invalid) {
      const fresh = planDrop(base, active.id, intentAt(active.zone, active.over))
      if (fresh !== null && fresh.previewState !== base) next = fresh.previewState
    }
    // Commit and clearing happen in one event: the committed layout becomes
    // the previewed layout and offsets reset without a transition or jump.
    clearDragView(next === null)
    if (next !== null) {
      stateRef.current = next
      editor.commit(next)
    }
    focusViewport()
  }, [clearDragView, editor, focusViewport])

  const cancelDrag = useCallback((): void => {
    if (dragRef.current === null) return
    clearDragView(dragRef.current.active)
    focusViewport()
  }, [clearDragView, focusViewport])

  // Escape cancels a drag; releasing outside the viewport ends it. The pointer
  // capture usually delivers pointerup to the viewport, but this window-level
  // fallback covers releases outside the canvas; endDrag is guarded by dragRef
  // so the two delivery paths cannot commit twice.
  useEffect(() => {
    if (dragView === null) return
    const onUp = (event: PointerEvent): void => {
      if (dragRef.current !== null) endDrag(event.clientX, event.clientY)
    }
    const onCancel = (): void => {
      if (dragRef.current !== null) cancelDrag()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || dragRef.current === null) return
      event.preventDefault()
      cancelDrag()
    }
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
    }
  }, [cancelDrag, dragView, endDrag])

  // The ghost mounts just after activation, so position it from the latest
  // pointer coordinates as soon as its ref exists. Later moves update it
  // directly without going through React.
  useLayoutEffect(() => {
    const active = dragRef.current
    const ghost = ghostRef.current
    const rect = viewportRectRef.current
    if (dragView === null || active === null || !active.active || ghost === null || rect === null) return
    const x = active.lastClientX - rect.left - active.grabScreenX
    const y = active.lastClientY - rect.top - active.grabScreenY
    ghost.style.transform = `translate3d(${String(x)}px, ${String(y)}px, 0)`
  }, [dragView])

  // Switching maps invalidates the session's layout snapshot; discard it.
  useEffect(() => {
    if (dragRef.current !== null) clearDragView(false)
  }, [clearDragView, state?.id])

  const matches = useMemo(() => {
    if (state === null || query.trim() === '') return []
    const needle = query.trim().toLowerCase()
    return state.nodes.filter((node) => node.title.toLowerCase().includes(needle))
  }, [query, state])

  const selectedNode = state?.nodes.find((node) => node.id === selected) ?? null
  const selectedEntry = selected !== null && layout !== null ? layout.byId.get(selected) : undefined
  const toolbarAnchor = selectedEntry !== undefined && !selectedEntry.hidden
    ? {
        left: selectedEntry.x * view.scale + view.x,
        top: selectedEntry.y * view.scale + view.y,
        width: selectedEntry.width * view.scale,
        height: selectedEntry.height * view.scale,
      }
    : null
  const editingTitle = editing?.kind === 'title' && editing.id === selected
  const toolbarVisible = editingTitle
    && selectedNode !== null
    && toolbarAnchor !== null
    && dragView === null
    && menu === null
    && !helpOpen
    && resize === null

  const dragPlan = dragView?.plan ?? null
  const previewLayout = useMemo(() => {
    if (dragPlan === null) return null
    return layoutTree(dragPlan.previewState.nodes, activeMeasurements)
  }, [activeMeasurements, dragPlan])
  const drawLayout = previewLayout ?? layout
  const draggedEntry = dragView !== null && layout !== null ? layout.byId.get(dragView.id) : undefined
  const draggedNode = dragView !== null && state !== null
    ? state.nodes.find((node) => node.id === dragView.id)
    : undefined
  const dragSubtreeCount = dragView !== null && state !== null
    ? descendantsOf(state.nodes, dragView.id).length
    : 0
  const dragLabel = useMemo(() => {
    if (dragPlan === null || state === null || drawLayout === null) return null
    const target = state.nodes.find((node) => node.id === dragPlan.targetId)
    const entry = drawLayout.byId.get(dragPlan.targetId)
    if (target === undefined || entry === undefined || entry.hidden) return null
    const title = target.title === ''
      ? (target.parentId === null ? t('canvas.rootPlaceholder') : t('canvas.emptyNode'))
      : target.title
    const key = dragPlan.intent.kind === 'child'
      ? 'canvas.drag.child'
      : dragPlan.intent.kind === 'before'
        ? 'canvas.drag.before'
        : 'canvas.drag.after'
    return {
      text: format(t(key), { title }),
      left: (entry.x + entry.width / 2) * view.scale + view.x,
      top: entry.y * view.scale + view.y - 8,
    }
  }, [dragPlan, drawLayout, state, t, view.scale, view.x, view.y])

  const nodeViews: NodeView[] = []
  if (state !== null && layout !== null) {
    if (dragView === null) {
      for (const entry of layout.visible) {
        nodeViews.push({
          key: entry.node.id,
          entry,
          baseEntry: entry,
          dragRole: null,
          dropState: null,
          entering: false,
          selected: selected === entry.node.id,
        })
      }
    } else if (previewLayout === null) {
      for (const entry of layout.visible) {
        nodeViews.push({
          key: entry.node.id,
          entry,
          baseEntry: entry,
          dragRole: entry.node.id === dragView.id ? 'source' : null,
          dropState: null,
          entering: false,
          selected: entry.node.id !== dragView.id && selected === entry.node.id,
        })
      }
    } else {
      // Keep the dragged node's original DOM element mounted at its source slot
      // (pointer capture lives there); the landing slot below stands in for it.
      const sourceEntry = layout.byId.get(dragView.id)
      if (sourceEntry !== undefined) {
        nodeViews.push({
          key: dragView.id,
          entry: sourceEntry,
          baseEntry: sourceEntry,
          dragRole: 'source',
          dropState: null,
          entering: false,
          selected: false,
        })
      }
      for (const entry of previewLayout.visible) {
        if (entry.node.id === dragView.id) continue
        const committed = layout.byId.get(entry.node.id)
        const baseEntry = committed !== undefined && !committed.hidden ? committed : null
        nodeViews.push({
          key: entry.node.id,
          entry,
          baseEntry,
          dragRole: null,
          dropState: dragPlan !== null && dragPlan.targetId === entry.node.id ? dragPlan.intent.kind : null,
          entering: baseEntry === null,
          selected: selected === entry.node.id,
        })
      }
    }
  }
  const landingEntry = dragView !== null && dragPlan !== null && previewLayout !== null
    ? previewLayout.byId.get(dragView.id)
    : undefined

  return (
    <div className="mm-canvas mm-root" ref={canvasRoot}>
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
          placeholder={rootTitle === '' ? t('canvas.untitledMap') : rootTitle.slice(0, LIMITS.mapTitle)}
          aria-label={t('library.title')}
          onChange={(event) => editor.setTitle(event.target.value)}
          onBlur={() => { editor.finishTitleEdit() }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return
            if (event.key === 'Enter' || event.key === 'Escape') {
              event.preventDefault()
              event.currentTarget.blur()
              focusViewport()
            }
          }}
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
            title={`${t('canvas.find')} · Ctrl/⌘ F`}
            aria-label={t('canvas.find')}
            aria-keyshortcuts={KEYSHORTCUTS.find}
            aria-pressed={findOpen}
            onClick={() => { if (findOpen) closeFind(); else openFind() }}
          >
            <SearchGlyph />
          </button>
          <button
            type="button"
            className="mm-btn mm-btn--sm mm-btn--ghost"
            onClick={() => { changeEditing(null); editor.undo() }}
            disabled={!editor.canUndo}
            title={`${t('canvas.undo')} · Ctrl/⌘ Z`}
            aria-label={t('canvas.undo')}
            aria-keyshortcuts={KEYSHORTCUTS.undo}
          >
            <UndoGlyph size={15} />
            <span>{t('canvas.undo')}</span>
          </button>
          <button
            type="button"
            className="mm-btn mm-btn--sm mm-btn--ghost"
            onClick={() => { changeEditing(null); editor.redo() }}
            disabled={!editor.canRedo}
            title={`${t('canvas.redo')} · Ctrl/⌘ Shift Z`}
            aria-label={t('canvas.redo')}
            aria-keyshortcuts={KEYSHORTCUTS.redo}
          >
            <RedoGlyph size={15} />
            <span>{t('canvas.redo')}</span>
          </button>
          <button
            type="button"
            className="mm-btn mm-btn--icon mm-btn--ghost"
            title={`${t('canvas.shortcuts')} · ?`}
            aria-label={t('canvas.shortcuts')}
            aria-haspopup="dialog"
            aria-expanded={helpOpen}
            aria-keyshortcuts={KEYSHORTCUTS.help}
            onClick={() => { setHelpOpen(true); focusViewport() }}
          >
            <KeyboardGlyph />
          </button>
        </div>
      </div>

      {findOpen ? (
        <div className="mm-find" role="search">
          <div className="mm-find__field">
            <span className="mm-find__icon" aria-hidden="true"><SearchGlyph size={15} /></span>
            <input
              ref={findInput}
              className="mm-input mm-find__input"
              autoFocus
              aria-label={t('canvas.find')}
              placeholder={t('canvas.find.placeholder')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return
                if (event.key === 'Enter' && matches[0] !== undefined) {
                  event.preventDefault()
                  reveal(matches[0].id)
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  closeFind()
                }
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
              onClick={closeFind}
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
        data-dragging={dragView !== null ? 'true' : undefined}
        data-drag-motion={dragMotion ? 'true' : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={(event) => { onPointerMove(event); trackDrag(event) }}
        onPointerUp={(event) => { onPointerUp(event); endDrag(event.clientX, event.clientY) }}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onLostPointerCapture}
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
            <svg
              className="mm-edges"
              width={(drawLayout ?? layout).width + 200}
              height={(drawLayout ?? layout).height + 200}
            >
              {(drawLayout ?? layout).visible.map((entry) => {
                const diagram = drawLayout ?? layout
                const parentId = entry.node.parentId
                if (parentId === null) return null
                const parent = diagram.byId.get(parentId)
                if (parent === undefined || parent.hidden) return null
                const x1 = parent.x + parent.width
                const y1 = parent.y + parent.height / 2
                const x2 = entry.x
                const y2 = entry.y + entry.height / 2
                const mid = (x1 + x2) / 2
                const selectedEdge = selected !== null && (entry.node.id === selected || parentId === selected)
                const accent = branchAccentOf(state, entry.node.id)
                const dragEdge = dragView !== null && dragPlan !== null
                  && (entry.node.id === dragView.id || parentId === dragView.id)
                const classes = ['mm-edge', selectedEdge ? 'mm-edge--to-selected' : null, dragEdge ? 'mm-edge--drag' : null]
                  .filter((value): value is string => value !== null)
                  .join(' ')
                return (
                  <path
                    key={`${parentId}-${entry.node.id}`}
                    className={classes}
                    style={accent === null ? undefined : ({ '--mm-edge-accent': accent } as React.CSSProperties)}
                    d={`M${String(x1)} ${String(y1)} C${String(mid)} ${String(y1)}, ${String(mid)} ${String(y2)}, ${String(x2)} ${String(y2)}`}
                  />
                )
              })}
            </svg>
            {nodeViews.map((nodeView) => {
              const entry = nodeView.entry
              return (
              <NodeBox
                key={nodeView.key}
                entry={entry}
                baseEntry={nodeView.baseEntry}
                dragRole={nodeView.dragRole}
                dropState={nodeView.dropState}
                entering={nodeView.entering}
                t={t}
                selected={nodeView.selected}
                editing={nodeView.dragRole === null && editing !== null && editing.id === entry.node.id ? editing : null}
                accent={accentOf(state, entry)}
                hasChildren={entry.hasChildren}
                sourceReachable={props.revealSource !== undefined}
                onSelect={() => setSelected(entry.node.id)}
                onStartDrag={(event) => beginDrag(event, entry.node.id)}
                onToggle={() => toggleCollapsedNode(entry.node.id)}
                onEditTitle={() => startEditingTitle(entry.node.id)}
                onEditChange={(value) => {
                  const active = editingRef.current
                  if (active !== null && active.kind === 'title' && active.id === entry.node.id) {
                    changeEditing({ ...active, value })
                  } else {
                    changeEditing({ kind: 'title', id: entry.node.id, value })
                  }
                }}
                onEditCommit={commitEditing}
                onEditTab={() => commitTitleAndAddChild(entry.node.id)}
                onEditCancel={cancelEditing}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setSelected(entry.node.id)
                  focusViewport()
                  setMenu({ x: event.clientX, y: event.clientY })
                }}
                preview={resize?.id === entry.node.id ? { width: resize.width, minHeight: resize.minHeight } : null}
                onResizeStart={(event, mode) => beginResize(event, entry.node.id, mode)}
                measure={props.measure ?? measureNodeElement}
                scale={view.scale}
                onMeasure={reportMeasure}
              />
              )
            })}
            {landingEntry !== undefined && draggedNode !== undefined ? (
              <div
                key={`landing:${draggedNode.id}`}
                className="mm-node mm-drag-slot"
                data-depth={Math.min(landingEntry.depth, 5)}
                data-fill={draggedNode.style?.fillColor}
                style={{
                  left: landingEntry.x,
                  top: landingEntry.y,
                  width: landingEntry.width,
                  minHeight: landingEntry.height,
                }}
                aria-hidden="true"
              >
                <NodeSurface
                  node={draggedNode}
                  depth={landingEntry.depth}
                  hasChildren={landingEntry.hasChildren}
                  hiddenCount={landingEntry.hiddenCount}
                  t={t}
                  sourceReachable={props.revealSource !== undefined}
                  accent={accentOf(state, landingEntry)}
                  inert
                />
              </div>
            ) : null}
          </div>
        )}

        {dragLabel === null ? null : (
          <div
            className="mm-drag-label"
            style={{ left: dragLabel.left, top: dragLabel.top }}
            aria-hidden="true"
          >
            {dragLabel.text}
          </div>
        )}

        {dragView !== null && draggedNode !== undefined && draggedEntry !== undefined ? (
          <div
            className="mm-drag-ghost"
            ref={ghostRef}
            aria-hidden="true"
            style={{
              width: draggedEntry.width * view.scale,
              height: draggedEntry.height * view.scale,
            }}
          >
            <div
              className="mm-node mm-drag-ghost__card"
              data-depth={Math.min(draggedEntry.depth, 5)}
              data-fill={draggedNode.style?.fillColor}
            >
              <NodeSurface
                node={draggedNode}
                depth={draggedEntry.depth}
                hasChildren={draggedEntry.hasChildren}
                hiddenCount={draggedEntry.hiddenCount}
                t={t}
                sourceReachable={props.revealSource !== undefined}
                accent={state === null ? null : accentOf(state, draggedEntry)}
                inert
              />
            </div>
            {dragSubtreeCount > 0 ? (
              <span className="mm-drag-ghost__count">+{String(dragSubtreeCount)}</span>
            ) : null}
            {dragView.invalid ? (
              <span className="mm-drag-ghost__invalid">{t('canvas.drag.invalid')}</span>
            ) : null}
          </div>
        ) : null}

        {toolbarVisible && selectedNode !== null && toolbarAnchor !== null ? (
          <NodeToolbar
            node={selectedNode}
            isRoot={selected === rootId}
            hasChildren={selectedEntry?.hasChildren ?? false}
            t={t}
            anchor={toolbarAnchor}
            viewport={viewportSize}
            editingTitle={editingTitle}
            rightInset={drawer ? 372 : 8}
            onCommand={runNodeCommand}
          />
        ) : null}

        {drawer && selectedNode !== null && state !== null ? (
          <DetailDrawer
            node={selectedNode}
            t={t}
            editing={editing}
            onChangeNote={(value) => changeEditing({ kind: 'note', id: selectedNode.id, value })}
            onCommit={() => commitEditing(false, selectedNode.id)}
            onCancel={cancelEditing}
            onRevealSource={props.revealSource}
            onClose={() => { setDrawer(false); focusViewport() }}
          />
        ) : null}

        {tidy === null ? null : (
          <TidyMeasureStage
            key={tidy.jobId}
            state={tidy.state}
            t={t}
            onResult={finishTidy}
            {...(props.measureTidy === undefined ? {} : { measure: props.measureTidy })}
          />
        )}
        {tidyNotice === '' ? null : (
          <div className="mm-toast" role="status" aria-live="polite">{tidyNotice}</div>
        )}
      </div>

      <div className="mm-canvas__foot">
        <div className="mm-dock" role="toolbar" aria-label={t('canvas.toolbar')}>
          <div className="mm-dock__group">
            <button
              type="button"
              className="mm-dock__btn mm-dock__btn--accent"
              onClick={() => { if (selected !== null) runNodeCommand({ type: 'addChild' }) }}
              disabled={selected === null}
              title={`${t('canvas.child')} · Tab`}
              aria-keyshortcuts={KEYSHORTCUTS.child}
            >
              <PlusGlyph size={15} />
              <span>{t('canvas.child')}</span>
            </button>
            <button
              type="button"
              className="mm-dock__btn"
              onClick={() => { if (selected !== null) runNodeCommand({ type: 'addSibling' }) }}
              disabled={selected === null}
              title={`${t('canvas.sibling')} · Enter`}
              aria-keyshortcuts={KEYSHORTCUTS.sibling}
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
              onClick={() => { if (selected !== null) runNodeCommand({ type: 'editText' }) }}
              disabled={selected === null}
              title={`${t('canvas.rename')} · Alt+Enter`}
              aria-keyshortcuts={KEYSHORTCUTS.rename}
            >
              <PencilGlyph size={15} />
              <span>{t('canvas.rename')}</span>
            </button>
            <button
              type="button"
              className="mm-dock__btn"
              onClick={() => { setDrawer((open) => !open); focusViewport() }}
              disabled={selected === null}
              aria-pressed={drawer}
            >
              <PanelGlyph size={15} />
              <span>{t('canvas.detail')}</span>
            </button>
            <button
              type="button"
              className="mm-dock__btn"
              onClick={() => { void copyBranch(); focusViewport() }}
              disabled={selected === null}
            >
              <CopyGlyph size={15} />
              <span>{copied ? t('canvas.copied') : t('canvas.copy')}</span>
            </button>
            <button
              type="button"
              className="mm-dock__btn mm-dock__btn--danger"
              onClick={() => { runNodeCommand({ type: 'delete' }) }}
              disabled={selected === null || selected === rootId}
              title={`${t('canvas.delete')} · Delete`}
              aria-keyshortcuts={KEYSHORTCUTS.delete}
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
              onClick={() => { zoomBy(1 - ZOOM_BUTTON_STEP); focusViewport() }}
            >
              <ZoomGlyph plus={false} />
            </button>
            <span className="mm-canvas__zoomValue">{String(Math.round(view.scale * 100))}%</span>
            <button
              type="button"
              className="mm-dock__icon"
              aria-label={t('canvas.zoomIn')}
              title={t('canvas.zoomIn')}
              onClick={() => { zoomBy(1 + ZOOM_BUTTON_STEP); focusViewport() }}
            >
              <ZoomGlyph plus />
            </button>
            <button
              type="button"
              className="mm-dock__btn mm-dock__btn--tidy"
              onClick={startTidy}
              disabled={state === null || editor.loading || tidy !== null || dragView !== null || resize !== null}
              aria-busy={tidy !== null}
              aria-label={t('canvas.tidy')}
              title={t('canvas.tidy.hint')}
            >
              <TidyGlyph size={15} />
              <span>{tidy !== null ? t('canvas.tidy.running') : t('canvas.tidy')}</span>
            </button>
            <button type="button" className="mm-dock__btn mm-dock__btn--fit" onClick={() => { fit(); focusViewport() }} title={t('canvas.fit')}>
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
          onClose={closeMenu}
          items={nodeMenuItems({
            state,
            id: selected,
            rootId,
            t,
            onAddChild: () => addChildTo(selected),
            onAddSibling: () => addSiblingTo(selected),
            onRename: () => startEditingTitle(selected),
            onToggle: () => toggleCollapsedNode(selected),
            onCopy: () => { void copyBranch(); focusViewport() },
            onDelete: deleteSelected,
          })}
        />
      )}

      {helpOpen ? (
        <Modal
          title={t('canvas.shortcuts')}
          onClose={() => setHelpOpen(false)}
          closeLabel={t('canvas.close')}
        >
          <ul className="mm-shortcuts">
            {shortcutRows(t).map((row) => (
              <li key={row.keys} className="mm-shortcuts__row">
                <span>{row.label}</span>
                <span className="mm-shortcuts__keys"><kbd>{row.keys}</kbd></span>
              </li>
            ))}
          </ul>
        </Modal>
      ) : null}
    </div>
  )
}

/** The menu shown when right-clicking a node. */
function nodeMenuItems(options: {
  readonly state: MapState
  readonly id: string
  readonly rootId: string | null
  readonly t: Translate
  readonly onAddChild: () => void
  readonly onAddSibling: () => void
  readonly onRename: () => void
  readonly onToggle: () => void
  readonly onCopy: () => void
  readonly onDelete: () => void
}): MenuItem[] {
  const { state, id, rootId, t, onAddChild, onAddSibling, onRename, onToggle, onCopy, onDelete } = options
  const node = state.nodes.find((entry) => entry.id === id)
  const items: MenuItem[] = [
    { label: t('canvas.child'), hint: 'Tab', onSelect: onAddChild },
    { label: t('canvas.sibling'), hint: 'Enter', onSelect: onAddSibling },
    { label: t('canvas.rename'), onSelect: onRename },
    { label: t('canvas.copy'), onSelect: onCopy },
  ]
  if (childrenOf(state.nodes, id).length > 0) {
    items.push({
      label: node?.collapsed === true ? t('canvas.expand') : t('canvas.collapse'),
      hint: 'Space',
      onSelect: onToggle,
    })
  }
  if (id !== rootId) {
    items.push({ label: t('canvas.delete'), hint: 'Delete', danger: true, separated: true, onSelect: onDelete })
  }
  return items
}

/** One node box. */
function NodeBox(props: {
  readonly entry: LayoutNode
  /** Committed position to anchor the DOM; the preview difference is a transform. */
  readonly baseEntry: LayoutNode | null
  readonly t: Translate
  readonly selected: boolean
  readonly editing: Editing | null
  readonly dragRole: 'source' | null
  readonly dropState: 'child' | 'before' | 'after' | null
  readonly entering: boolean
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
  readonly onEditCommit: (refocus?: boolean, expectedId?: string) => void
  readonly onEditTab: () => void
  readonly onEditCancel: () => void
  readonly onContextMenu: (event: React.MouseEvent<HTMLElement>) => void
  readonly preview: { readonly width: number; readonly minHeight: number | undefined } | null
  readonly onResizeStart: (event: React.PointerEvent<HTMLElement>, mode: 'width' | 'both') => void
  readonly measure: NodeMeasure
  readonly scale: number
  readonly onMeasure: (id: string, size: NodeMeasurement) => void
}): React.JSX.Element {
  const { entry, t } = props
  const node = entry.node
  const input = useRef<HTMLTextAreaElement | null>(null)
  const outer = useRef<HTMLDivElement | null>(null)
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

  // Measure the real rendered border-box and the natural content row. The
  // ResizeObserver catches font loading, wrapping and live width previews;
  // the per-render layout effect gives a synchronous first measurement.
  const measureNow = (): void => {
    const element = outer.current
    if (element === null) return
    const next = props.measure(element, props.scale)
    if (next !== null) props.onMeasure(node.id, next)
  }
  useLayoutEffect(() => { measureNow() })
  useLayoutEffect(() => {
    const element = outer.current
    if (element === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => { measureNow() })
    observer.observe(element)
    const content = element.querySelector<HTMLElement>('.mm-node__content')
    if (content !== null) observer.observe(content)
    return () => { observer.disconnect() }
    // measureNow is intentionally recreated per render; the adapter and scale
    // are stable for a given observer lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id, props.measure, props.onMeasure, props.scale])

  // Fallback auto-grow for browsers without `field-sizing: content`. The CSS
  // property handles the common Chromium path without fighting ResizeObserver.
  useLayoutEffect(() => {
    const element = input.current
    if (element === null) return
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content')) return
    element.style.height = 'auto'
    if (element.scrollHeight > 0) element.style.height = `${element.scrollHeight}px`
  }, [props.editing?.kind, props.editing?.value, node.style?.fontSize, node.style?.bold, node.style?.italic])

  const editingTitle = props.editing?.kind === 'title'
  const style = node.style
  const textStyle = nodeTitleStyle(style)

  // Auto width uses CSS intrinsic sizing; while editing, freeze the measured
  // width so a textarea's intrinsic width cannot feed back into max-content.
  const width = props.preview?.width
    ?? (editingTitle ? Math.max(STYLE_LIMITS.widthMin, entry.width) : style?.width)
  const widthStyle: React.CSSProperties = width === undefined
    ? { width: 'max-content', maxWidth: STYLE_LIMITS.autoWidthMax, minWidth: STYLE_LIMITS.widthMin }
    : { width, minWidth: 0 }
  const minHeight = props.preview !== null ? props.preview.minHeight : style?.minHeight
  const base = props.baseEntry
  const baseX = base === null ? entry.x : base.x
  const baseY = base === null ? entry.y : base.y
  const deltaX = entry.x - baseX
  const deltaY = entry.y - baseY
  const previewTransform = deltaX === 0 && deltaY === 0
    ? undefined
    : `translate3d(${String(deltaX)}px, ${String(deltaY)}px, 0)`
  const titleEditor = (
    <textarea
      ref={input}
      rows={1}
      className="mm-node__input"
      style={textStyle}
      value={props.editing?.value ?? ''}
      onChange={(event) => props.onEditChange(event.target.value)}
      onBlur={(event) => {
        // Keyboard focus entering the toolbar (F6) must not commit and
        // unmount the very controls the user just moved to.
        const next = event.relatedTarget
        if (next instanceof Element && next.closest('.mm-node-toolbar, .mm-node-popover') !== null) return
        props.onEditCommit(false, node.id)
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key === 'Enter') {
          // Key repeat from the Enter that created this field must not
          // immediately confirm the still-empty title.
          if (event.repeat) return
          event.preventDefault()
          event.stopPropagation()
          props.onEditCommit(true, node.id)
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          props.onEditCancel()
        }
        if (event.key === 'Tab') {
          event.stopPropagation()
          // Modified Tab keeps browser focus navigation; plain Tab
          // confirms the title and creates the child, the mind-map flow.
          if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
          event.preventDefault()
          if (event.repeat) return
          props.onEditTab()
        }
      }}
      maxLength={LIMITS.title}
      aria-label={t('canvas.rename')}
      placeholder={t('canvas.emptyNode')}
    />
  )

  return (
    <div
      ref={outer}
      className="mm-node"
      data-node-id={node.id}
      data-depth={Math.min(entry.depth, 5)}
      data-fill={style?.fillColor}
      data-selected={props.selected}
      data-drag-role={props.dragRole ?? undefined}
      data-drop-state={props.dropState ?? undefined}
      data-dragging-enter={props.entering ? 'true' : undefined}
      style={{
        left: baseX,
        top: baseY,
        transform: previewTransform,
        ...widthStyle,
        minHeight,
      }}
      role="treeitem"
      aria-selected={props.selected}
      aria-level={entry.depth + 1}
      aria-expanded={props.hasChildren ? !node.collapsed : undefined}
      aria-keyshortcuts="Alt+Enter"
      tabIndex={-1}
      onPointerDown={props.onStartDrag}
      onClick={(event) => { event.stopPropagation(); props.onSelect() }}
      onDoubleClick={(event) => {
        event.stopPropagation()
        if (props.dragRole !== null) return
        if ((event.target as HTMLElement).closest('input, textarea, button') !== null) return
        props.onEditTitle()
      }}
      onContextMenu={(event) => {
        if (props.dragRole !== null) return
        // Inside a title field the native cut/copy/paste menu is the useful one.
        if ((event.target as HTMLElement).closest('input, textarea') !== null) return
        props.onContextMenu(event)
      }}
    >
      <NodeSurface
        node={node}
        depth={entry.depth}
        hasChildren={props.hasChildren}
        hiddenCount={entry.hiddenCount}
        t={t}
        sourceReachable={props.sourceReachable}
        accent={props.accent}
        onToggle={props.onToggle}
        {...(editingTitle ? { title: titleEditor } : {})}
      />
      {props.selected && !editingTitle ? (
        <>
          <button
            type="button"
            className="mm-node__resize mm-node__resize--x"
            aria-label={t('canvas.resizeWidth')}
            tabIndex={-1}
            onPointerDown={(event) => props.onResizeStart(event, 'width')}
            onClick={(event) => event.stopPropagation()}
          />
          <button
            type="button"
            className="mm-node__resize mm-node__resize--both"
            aria-label={t('canvas.resizeSize')}
            tabIndex={-1}
            onPointerDown={(event) => props.onResizeStart(event, 'both')}
            onClick={(event) => event.stopPropagation()}
          />
        </>
      ) : null}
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
}): React.JSX.Element {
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
          onBlur={() => props.onCommit()}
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

/** Pointer capture is optional in embedded/test DOMs; never let it break an edit. */
function capturePointer(node: HTMLElement, pointerId: number): void {
  try {
    if (typeof node.setPointerCapture === 'function') node.setPointerCapture(pointerId)
  } catch {
    // Synthetic or already-released pointers can reject capture.
  }
}

/** Release pointer capture, tolerating DOMs that do not implement it. */
function releasePointerCapture(node: HTMLElement, pointerId: number): void {
  try {
    if (typeof node.releasePointerCapture === 'function') node.releasePointerCapture(pointerId)
  } catch {
    // The capture may already have been released by the browser.
  }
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
