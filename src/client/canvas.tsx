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
  childrenOf,
  descendantsOf,
  indentNode,
  layoutTree,
  outdentNode,
  pathTo,
  removeNode,
  reorderNode,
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
  const [editing, setEditingState] = useState<Editing | null>(null)
  const [view, setView] = useState<View>({ x: 40, y: 40, scale: 1 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const canvasRoot = useRef<HTMLDivElement | null>(null)
  const viewport = useRef<HTMLDivElement | null>(null)
  /** Map id whose legacy/default title has already been checked once on open. */
  const titleDefaultedFor = useRef<string | null>(null)
  const findInput = useRef<HTMLInputElement | null>(null)
  /** Editing state mirrored so Enter + blur in the same tick cannot commit twice. */
  const editingRef = useRef<Editing | null>(null)
  /** Live drag data for the window-level release listener. */
  const dragRef = useRef<Drag | null>(null)
  /** Set while a pan gesture is running. */
  const pan = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null)
  /** The world position the selected node had before the last edit. */
  const anchor = useRef<{ id: string; screenX: number; screenY: number } | null>(null)
  /** The map whose initial framing has already run. */
  const framedFor = useRef<string | null>(null)

  const layout = useMemo(() => (state === null ? null : layoutTree(state.nodes)), [state])
  const rootId = useMemo(() => state?.nodes.find((node) => node.parentId === null)?.id ?? null, [state])
  const rootTitle = useMemo(
    () => state?.nodes.find((node) => node.parentId === null)?.title ?? '',
    [state],
  )

  const changeEditing = useCallback((next: Editing | null): void => {
    editingRef.current = next
    setEditingState(next)
  }, [])

  const setDragState = useCallback((next: Drag | null): void => {
    dragRef.current = next
    setDrag(next)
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
    if (active instanceof HTMLElement && active.closest('.mm-canvas input, .mm-canvas textarea') !== null) return
    viewport.current?.focus({ preventScroll: true })
  }, [layout, state])

  // If removing an edit field drops focus to <body>, put it back on the map so
  // the next Tab/Enter (or Alt+Enter to edit again) still reaches the canvas.
  useEffect(() => {
    if (editing !== null) return
    const active = document.activeElement
    if (active === null || active === document.body) viewport.current?.focus({ preventScroll: true })
  }, [editing])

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
      changeEditing({ kind: 'title', id: result.newNodeId, value: '', isNew: true, returnTo: parentId })
    })
  }, [changeEditing, editor, state, withAnchor])

  /** Add a sibling of the selected node and start editing it. */
  const addSiblingTo = useCallback((id: string): void => {
    if (state === null) return
    withAnchor(id, () => {
      const result = addSibling(state, id)
      if (result.newNodeId === '') return
      editor.commit(result.state)
      setSelected(result.newNodeId)
      changeEditing({ kind: 'title', id: result.newNodeId, value: '', isNew: true, returnTo: id })
    })
  }, [changeEditing, editor, state, withAnchor])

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
    changeEditing(null)
    focusViewport()
  }, [changeEditing, editor, focusViewport, selected, state, t])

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
    let next = state
    if (collapsed.length > 0) {
      for (const node of collapsed) next = toggleCollapsed(next, node.id)
      if (next !== state) editor.commit(next)
    }
    setSelected(id)
    // After the reveal the node has real coordinates; centre it next frame.
    // Use the *expanded* state: the old code measured the previous layout,
    // where a hidden node only had its collapsed ancestor's placeholder
    // position, so the centred view could land far away from the target.
    requestAnimationFrame(() => {
      const entry = layoutTree(next.nodes).byId.get(id)
      const node = viewport.current
      if (entry === undefined || node === null) return
      const rect = node.getBoundingClientRect()
      setView((current) => ({
        ...current,
        x: rect.width / 2 - entry.x * current.scale,
        y: rect.height / 2 - entry.y * current.scale,
      }))
      node.focus({ preventScroll: true })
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

  /** Begin editing a node's title. */
  const startEditingTitle = useCallback((id: string): void => {
    const node = state?.nodes.find((entry) => entry.id === id)
    if (node === undefined) return
    // Any path into editing (double-click, menu, Alt+Enter) also makes this
    // the selected node, so finishing the edit keeps the keyboard on it.
    setSelected(id)
    changeEditing({ kind: 'title', id, value: node.title })
  }, [changeEditing, state])

  /**
   * Apply the in-progress edit to the editor and return the committed state.
   *
   * A brand-new node's first title commit uses `replace` rather than `commit`,
   * keeping "add + name" as one undo step; its initial add already recorded the
   * pre-add document in history.
   */
  const commitEditingState = useCallback((): MapState | null => {
    const active = editingRef.current
    if (state === null || active === null) return null
    let committed = state
    if (active.kind === 'title') {
      const node = state.nodes.find((entry) => entry.id === active.id)
      if (node !== undefined) {
        const value = active.value.trim()
        // An emptied title falls back to its visible placeholder so every node
        // has a real searchable/copyable title. For a new node this replacement
        // still does not add a history step, so "add + confirm" stays one undo.
        const nextTitle = value === ''
          ? (node.parentId === null ? t('canvas.rootPlaceholder') : t('canvas.emptyNode'))
          : value
        if (nextTitle !== node.title) {
          let next = rename(state, active.id, nextTitle)
          if (next !== state) {
            // The map title defaults to the root node's content: while the
            // header still shows that default (or mirrors the old root), a root
            // rename carries it along. A custom map title is never overwritten.
            if (node.parentId === null) {
              const stillDefault = state.title === ''
                || state.title === node.title
                || state.title === t('canvas.untitledMap')
              if (stillDefault) {
                const synced = nextTitle.slice(0, LIMITS.mapTitle)
                if (synced !== next.title) next = { ...next, title: synced }
              }
            }
            if (active.isNew === true) editor.replace(next)
            else editor.commit(next)
            committed = next
          }
        }
      }
    } else {
      const node = state.nodes.find((entry) => entry.id === active.id)
      if (node !== undefined && active.value !== node.note) {
        const next = setNote(state, active.id, active.value)
        if (next !== state) {
          editor.commit(next)
          committed = next
        }
      }
    }
    return committed
  }, [editor, state, t])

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
    if (active.kind === 'title' && active.isNew === true && state !== null) {
      const node = state.nodes.find((entry) => entry.id === active.id)
      setSelected(active.returnTo ?? node?.parentId ?? null)
      editor.undo()
    }
    changeEditing(null)
    focusViewport()
  }, [changeEditing, editor, focusViewport, state])

  /** Fold or expand one node with the same viewport anchor as the fold button. */
  const toggleCollapsedNode = useCallback((id: string): void => {
    if (state === null) return
    if (childrenOf(state.nodes, id).length === 0) return
    withAnchor(id, () => { editor.commit(toggleCollapsed(state, id)) })
  }, [editor, state, withAnchor])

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
    if (helpOpen || menu !== null || dragRef.current !== null) return

    const target = event.target instanceof HTMLElement ? event.target : null
    const textEntry = target !== null
      && (target.isContentEditable
        || target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') !== null)
    const mod = event.metaKey || event.ctrlKey
    const key = event.key

    // Save is a document-level action: intercept even while a field has focus
    // so Ctrl/Cmd+S never opens the browser's "save page" dialog.
    if (mod && !event.altKey && key.toLowerCase() === 's') {
      event.preventDefault()
      editor.retry()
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

  const onPointerCancel = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    if (pan.current !== null) {
      pan.current = null
      const node = viewport.current
      if (node !== null) {
        releasePointerCapture(node, event.pointerId)
        delete node.dataset.panning
      }
    }
    if (dragRef.current !== null) setDragState(null)
  }, [setDragState])

  const onLostPointerCapture = useCallback((): void => {
    if (pan.current !== null) {
      pan.current = null
      const node = viewport.current
      if (node !== null) delete node.dataset.panning
    }
    // Releasing capture without a pointerup (browser gesture cancellation)
    // must not leave a ghost drag active.
    if (dragRef.current !== null) setDragState(null)
  }, [setDragState])

  // A native, non-passive wheel listener: React registers wheel on the root as
  // passive, which makes preventDefault ineffective and lets the page/trackpad
  // scroll underneath the canvas. Plain two-finger scrolling pans the map;
  // Ctrl/Cmd + wheel (including trackpad pinch) keeps zooming around the pointer.
  useEffect(() => {
    const node = viewport.current
    if (node === null) return
    const onWheel = (event: WheelEvent): void => {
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
      if (target !== null && target.closest('.mm-drawer') !== null) return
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
    if ((event.target as HTMLElement).closest('input, button') !== null) return
    const viewportNode = viewport.current
    if (viewportNode === null) return
    setSelected(id)
    focusViewport()
    const rect = viewportNode.getBoundingClientRect()
    const point = { x: (event.clientX - rect.left - view.x) / view.scale, y: (event.clientY - rect.top - view.y) / view.scale }
    setDragState({ id, x: point.x, y: point.y, over: null, edge: null })
    // Capture on the NODE, never on the viewport. Capturing on the viewport
    // retargets pointerup to it, so the browser computes click/dblclick on the
    // common ancestor (viewport) and the node's onDoubleClick never fires.
    capturePointer(event.currentTarget, event.pointerId)
  }, [focusViewport, setDragState, view])

  /** Track a drag and resolve its target. */
  const trackDrag = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    const active = dragRef.current
    if (active === null || layout === null || state === null) return
    const node = viewport.current
    if (node === null) return
    const rect = node.getBoundingClientRect()
    const x = (event.clientX - rect.left - view.x) / view.scale
    const y = (event.clientY - rect.top - view.y) / view.scale
    // Hit-test against visible boxes only, and never against the dragged
    // subtree: the requirement forbids dropping a node into its own descendants.
    const forbidden = new Set([active.id, ...descendantsOf(state.nodes, active.id).map((entry) => entry.id)])
    let over: string | null = null
    let edge: Drag['edge'] = null
    for (const entry of layout.visible) {
      if (forbidden.has(entry.node.id)) continue
      const width = entry.width
      const height = entry.height
      if (x >= entry.x && x <= entry.x + width && y >= entry.y && y <= entry.y + height) {
        over = entry.node.id
        const relative = (y - entry.y) / height
        // The outer thirds reorder; the middle makes the node a parent.
        edge = relative < 0.28 ? 'top' : relative > 0.72 ? 'bottom' : 'center'
        break
      }
    }
    setDragState({ id: active.id, x, y, over, edge })
  }, [layout, setDragState, state, view])

  /** Finish a drag. */
  const endDrag = useCallback((): void => {
    const active = dragRef.current
    if (active === null) return
    // Clear synchronously before committing: pointerup reaches the viewport's
    // React handler and the window listener below in the same event dispatch.
    // Both used to commit, recording a drag as two undo history entries.
    dragRef.current = null
    setDrag(null)
    if (state === null) return
    const { id, over, edge } = active
    if (over === null || over === id) return

    if (edge === 'center') {
      // Make `over` the parent, appending at the end of its children.
      let next = moveNode(state, id, over)
      if (next !== state) {
        // A collapsed destination would swallow the node the user just dragged;
        // open it in the same gesture, as adding a child already does.
        if (state.nodes.find((entry) => entry.id === over)?.collapsed === true) {
          next = toggleCollapsed(next, over)
        }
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
  }, [editor, state, withAnchor])

  const cancelDrag = useCallback((): void => {
    if (dragRef.current === null) return
    setDragState(null)
  }, [setDragState])

  // Escape cancels a drag; releasing outside the viewport ends it. The pointer
  // capture usually delivers pointerup to the viewport, but this window-level
  // fallback covers releases outside the canvas; endDrag is guarded by dragRef
  // so the two delivery paths cannot commit twice.
  useEffect(() => {
    if (drag === null) return
    const onUp = (): void => endDrag()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || dragRef.current === null) return
      event.preventDefault()
      cancelDrag()
    }
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('keydown', onKey)
    }
  }, [cancelDrag, drag, endDrag])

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
      y: drag.edge === 'top' ? target.y - 6 : target.y + target.height + 4,
      width: target.width,
    }
  }, [drag, layout])
  const visibleNodeIds = useMemo(
    () => new Set((layout?.visible ?? []).map((entry) => entry.node.id)),
    [layout],
  )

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
        onPointerDown={onPointerDown}
        onPointerMove={(event) => { onPointerMove(event); trackDrag(event) }}
        onPointerUp={(event) => { onPointerUp(event); endDrag() }}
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
            <svg className="mm-edges" width={layout.width + 200} height={layout.height + 200}>
              {layout.visible.map((entry) => {
                const parentId = entry.node.parentId
                if (parentId === null) return null
                const parent = layout.byId.get(parentId)
                if (parent === undefined || parent.hidden) return null
                const x1 = parent.x + parent.width
                const y1 = parent.y + parent.height / 2
                const x2 = entry.x
                const y2 = entry.y + entry.height / 2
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
            onChangeNote={(value) => changeEditing({ kind: 'note', id: selectedNode.id, value })}
            onCommit={() => commitEditing(false, selectedNode.id)}
            onCancel={cancelEditing}
            onRevealSource={props.revealSource}
            onClose={() => { setDrawer(false); focusViewport() }}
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
              aria-keyshortcuts={KEYSHORTCUTS.child}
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
              onClick={() => { if (selected !== null) startEditingTitle(selected) }}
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
              onClick={deleteSelected}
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
            visibleIds: visibleNodeIds,
            t,
            onAddChild: () => addChildTo(selected),
            onAddSibling: () => addSiblingTo(selected),
            onRename: () => startEditingTitle(selected),
            onToggle: () => toggleCollapsedNode(selected),
            onMoveTo: (parentId) => {
              let next = moveNode(state, selected, parentId)
              if (next !== state && state.nodes.find((entry) => entry.id === parentId)?.collapsed === true) {
                next = toggleCollapsed(next, parentId)
              }
              if (next !== state) withAnchor(parentId, () => { editor.commit(next) })
              focusViewport()
            },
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
  readonly visibleIds: ReadonlySet<string>
  readonly t: Translate
  readonly onAddChild: () => void
  readonly onAddSibling: () => void
  readonly onRename: () => void
  readonly onToggle: () => void
  readonly onMoveTo: (parentId: string) => void
  readonly onCopy: () => void
  readonly onDelete: () => void
}): MenuItem[] {
  const { state, id, rootId, visibleIds, t, onAddChild, onAddSibling, onRename, onToggle, onMoveTo, onCopy, onDelete } = options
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
  // "Move to…" is the menu alternative to dragging, which the requirement asks
  // for. Every node outside the moved node's own subtree is a legal target, and
  // the entries are ordered root-first so the list reads like the map.
  const forbidden = new Set([id, ...descendantsOf(state.nodes, id).map((entry) => entry.id)])
  // Only visible destinations are offered: moving under a collapsed branch
  // would hide the node the user just chose and look like it disappeared.
  const targets = state.nodes.filter((candidate) => !forbidden.has(candidate.id) && visibleIds.has(candidate.id))
  targets.forEach((candidate, index) => {
    items.push({
      label: `${t('canvas.moveTo')} ${candidate.title === '' ? t('canvas.emptyNode') : candidate.title}`,
      separated: index === 0,
      onSelect: () => onMoveTo(candidate.id),
    })
  })
  if (id !== rootId) {
    items.push({ label: t('canvas.delete'), hint: 'Delete', danger: true, separated: true, onSelect: onDelete })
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
  readonly onEditCommit: (refocus?: boolean, expectedId?: string) => void
  readonly onEditTab: () => void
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

  const width = entry.width
  const height = entry.height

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
      aria-expanded={props.hasChildren ? !node.collapsed : undefined}
      aria-keyshortcuts="Alt+Enter"
      tabIndex={-1}
      onPointerDown={props.onStartDrag}
      onClick={(event) => { event.stopPropagation(); props.onSelect() }}
      onDoubleClick={(event) => {
        event.stopPropagation()
        if ((event.target as HTMLElement).closest('input, button') !== null) return
        props.onEditTitle()
      }}
      onContextMenu={(event) => {
        // Inside a title field the native cut/copy/paste menu is the useful one.
        if ((event.target as HTMLElement).closest('input, textarea') !== null) return
        props.onContextMenu(event)
      }}
    >
      {props.accent === null ? null : <span className="mm-node__accent" style={{ background: props.accent }} aria-hidden="true" />}
      <span className="mm-node__text" style={{ flex: 1 }}>
        {props.editing?.kind === 'title' ? (
          <input
            ref={input}
            className="mm-node__input"
            value={props.editing.value}
            onChange={(event) => props.onEditChange(event.target.value)}
            onBlur={() => props.onEditCommit(false, node.id)}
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
            title={`${t('canvas.expand')} · Space`}
            aria-label={t('canvas.expand')}
            aria-keyshortcuts={KEYSHORTCUTS.collapse}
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
            title={`${t('canvas.collapse')} · Space`}
            aria-label={t('canvas.collapse')}
            aria-keyshortcuts={KEYSHORTCUTS.collapse}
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
