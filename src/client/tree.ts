/**
 * The tree model: pure operations on a node list.
 *
 * Kept free of React so the editing rules — which are the parts most likely to
 * be wrong — can be tested directly. The canvas holds one of these in a single
 * state value and replaces it through `applyEdit`, which is also the only place
 * an undo snapshot is taken.
 */

import {
  LIMITS,
  STYLE_LIMITS,
  newNodeId,
  normaliseNodeStyle,
  normaliseNodeTitle,
  type MindNode,
  type NodeStyle,
} from '../types.js'

/** One map being edited: its identity plus its nodes. */
export interface MapState {
  readonly id: string
  readonly title: string
  readonly nodes: readonly MindNode[]
}

/** A laid-out node, ready to draw. */
export interface LayoutNode {
  readonly node: MindNode
  readonly depth: number
  /** Absolute position of the node box's top-left corner, in world units. */
  readonly x: number
  readonly y: number
  /** Rendered box width, including fold/source badges. */
  readonly width: number
  /** Rendered box height, including wrapped-title and note space. */
  readonly height: number
  /** Whether the node has children in the document, even when collapsed. */
  readonly hasChildren: boolean
  /** How many descendants this node hides while collapsed. */
  readonly hiddenCount: number
  /** Whether an ancestor is collapsed, which removes this node from view. */
  readonly hidden: boolean
}

/** One measured node box, in world pixels. */
export interface NodeMeasurement {
  /** Outer border-box width. */
  readonly width: number
  /** Outer border-box height. */
  readonly height: number
  /** Natural content height before an explicit min-height is applied. */
  readonly intrinsicHeight?: number
}

/** Measured sizes keyed by node id. Missing entries fall back to estimates. */
export type NodeSizeMap = ReadonlyMap<string, NodeMeasurement>

/** The whole laid-out tree. */
export interface Layout {
  readonly nodes: readonly LayoutNode[]
  /** Only the nodes that are visible right now, in drawing order. */
  readonly visible: readonly LayoutNode[]
  readonly width: number
  readonly height: number
  readonly byId: ReadonlyMap<string, LayoutNode>
  /** Visible child ids per visible node id, in sibling order. */
  readonly childrenOf: ReadonlyMap<string, readonly string[]>
  /** The visible parent of a visible node, or `null` for the root. */
  readonly parentOf: ReadonlyMap<string, string | null>
}

/** Box metrics in world units. */
export const METRICS = Object.freeze({
  /** Horizontal gap between a node's right edge and its children's left edge. */
  levelGap: 64,
  /** Vertical gap between sibling boxes. */
  rowGap: 12,
  /** Estimated box height; the canvas draws to this, so hit-testing matches. */
  boxHeight: 44,
  /** The root's box is taller because its title is set at 20px. */
  rootBoxHeight: 56,
  /** Minimum box width. */
  minWidth: STYLE_LIMITS.widthMin,
  /** Automatic width stops growing here; a longer title wraps inside it. */
  maxWidth: STYLE_LIMITS.autoWidthMax,
  /** Padding inside a box, both sides. */
  padding: 14,
  /** Room a fold chevron takes inside the box. */
  foldBadge: 30,
  /** Room a "Source" tag takes inside the box. */
  sourceBadge: 40,
})

/** The node list's root, or `null` when the tree has none. */
export function rootOf(nodes: readonly MindNode[]): MindNode | null {
  return nodes.find((node) => node.parentId === null) ?? null
}

/** Children of one node, in sibling order. */
export function childrenOf(nodes: readonly MindNode[], id: string): MindNode[] {
  return nodes.filter((node) => node.parentId === id).sort((left, right) => left.order - right.order)
}

/** Every descendant of one node, depth-first. */
export function descendantsOf(nodes: readonly MindNode[], id: string): MindNode[] {
  const result: MindNode[] = []
  const walk = (parentId: string): void => {
    for (const child of childrenOf(nodes, parentId)) {
      result.push(child)
      walk(child.id)
    }
  }
  walk(id)
  return result
}

/** Whether `candidate` is `id` itself or one of its descendants. */
export function isSelfOrDescendant(nodes: readonly MindNode[], id: string, candidate: string): boolean {
  if (id === candidate) return true
  let cursor = nodes.find((node) => node.id === candidate)
  let steps = 0
  while (cursor !== undefined && cursor.parentId !== null) {
    if (cursor.parentId === id) return true
    cursor = nodes.find((node) => node.id === cursor?.parentId)
    steps += 1
    if (steps > nodes.length) return false
  }
  return false
}

/** The path from the root down to one node, root first. */
export function pathTo(nodes: readonly MindNode[], id: string): MindNode[] {
  const path: MindNode[] = []
  let cursor = nodes.find((node) => node.id === id)
  let steps = 0
  while (cursor !== undefined) {
    path.unshift(cursor)
    if (cursor.parentId === null) break
    cursor = nodes.find((node) => node.id === cursor?.parentId)
    steps += 1
    if (steps > nodes.length) break
  }
  return path
}

/** Whether a code point occupies a full-width cell. */
function isWide(character: string): boolean {
  const code = character.codePointAt(0) ?? 0
  return (
    (code >= 0x1100 && code <= 0x115f)
    || (code >= 0x2e80 && code <= 0xa4cf)
    || (code >= 0xac00 && code <= 0xd7a3)
    || (code >= 0xf900 && code <= 0xfaff)
    || (code >= 0xfe30 && code <= 0xfe6f)
    || (code >= 0xff00 && code <= 0xff60)
    || (code >= 0xffe0 && code <= 0xffe6)
    || (code >= 0x20000 && code <= 0x3fffd)
  )
}

/**
 * Estimate a box's width from its title and the badges it will carry.
 *
 * A CJK character is roughly twice as wide as a Latin one at the same font
 * size, and counting it as one cell made Chinese titles wrap mid-word while the
 * box had plenty of room — "产品发布" broke after two characters. The badges are
 * measured too: a fold chevron or a Source tag is flex-none content, and
 * ignoring it leaves the title less room than the box appears to have.
 */
function measuredWidthOf(node: MindNode, hasChildren: boolean): number {
  const fontPx = node.parentId === null ? 20 : 14
  let cells = 0
  for (const character of node.title) cells += isWide(character) ? 2 : 1
  const badge = (hasChildren ? METRICS.foldBadge : 0) + (node.source === null ? 0 : METRICS.sourceBadge)
  return cells * fontPx * 0.62 + METRICS.padding * 2 + badge
}

function usableMeasurement(size: NodeMeasurement | undefined): size is NodeMeasurement {
  return size !== undefined
    && Number.isFinite(size.width) && size.width > 0
    && Number.isFinite(size.height) && size.height > 0
}

/**
 * Fallback width used only before the DOM has been measured (or in tests
 * without a DOM). Real layout uses the measured width from `sizes`.
 */
function widthOf(node: MindNode, hasChildren: boolean, sizes?: NodeSizeMap): number {
  const measured = sizes?.get(node.id)
  if (usableMeasurement(measured)) return measured.width
  if (node.style?.width !== undefined) return node.style.width
  const natural = measuredWidthOf(node, hasChildren)
  return Math.max(METRICS.minWidth, Math.min(METRICS.maxWidth, natural))
}

/**
 * Fallback height used only before measurement. A visible node's real height
 * comes from the DOM and has no line clamp; this estimate only prevents an
 * obviously wrong first frame and is never written into the document.
 */
function heightOf(node: MindNode, hasChildren = false, sizes?: NodeSizeMap): number {
  const measured = sizes?.get(node.id)
  if (usableMeasurement(measured)) return measured.height
  const base = node.parentId === null ? METRICS.rootBoxHeight : METRICS.boxHeight
  const fontPx = node.parentId === null ? 19 : 14
  const linePx = Math.ceil(fontPx * 1.32)
  const width = widthOf(node, hasChildren, sizes)
  const badge = (hasChildren ? METRICS.foldBadge : 0) + (node.source === null ? 0 : METRICS.sourceBadge)
  const available = Math.max(24, width - METRICS.padding * 2 - badge)
  const naturalText = Math.max(0, measuredWidthOf(node, hasChildren) - METRICS.padding * 2 - badge)
  const lines = Math.max(1, Math.ceil(naturalText / available))
  return base + Math.max(0, lines - 1) * linePx
}

/**
 * Lay the tree out left to right.
 *
 * A tidy tree in the Reingold–Tilford spirit, simplified: every subtree occupies
 * a vertical band as tall as its visible rows, and a parent is centred on its
 * children's band. That is enough for a mind map and avoids the cursor state a
 * full implementation needs.
 *
 * @param nodes - the tree.
 * @param sizes - measured outer boxes keyed by node id; absent entries fall
 *   back to estimates (before first measurement or inside collapsed branches).
 * @returns positions plus the lookups the canvas needs for hit-testing.
 */
export function layoutTree(nodes: readonly MindNode[], sizes?: NodeSizeMap): Layout {
  const root = rootOf(nodes)
  if (root === null) {
    return {
      nodes: [],
      visible: [],
      width: 0,
      height: 0,
      byId: new Map(),
      childrenOf: new Map(),
      parentOf: new Map(),
    }
  }

  const all: LayoutNode[] = []
  const byId = new Map<string, LayoutNode>()
  const childrenMap = new Map<string, string[]>()
  const parentMap = new Map<string, string | null>()

  // Index children once so a live resize does not turn layout into repeated
  // full-list scans. Siblings keep the same order as `childrenOf`.
  const byParent = new Map<string, MindNode[]>()
  for (const node of nodes) {
    if (node.parentId === null) continue
    const list = byParent.get(node.parentId)
    if (list === undefined) byParent.set(node.parentId, [node])
    else list.push(node)
  }
  for (const list of byParent.values()) list.sort((left, right) => left.order - right.order)
  const kidsOf = (id: string): readonly MindNode[] => byParent.get(id) ?? []
  const descendants = (id: string): MindNode[] => {
    const result: MindNode[] = []
    const walk = (parentId: string): void => {
      for (const child of kidsOf(parentId)) {
        result.push(child)
        walk(child.id)
      }
    }
    walk(id)
    return result
  }

  /** Height of the band a node's visible subtree needs. */
  const measure = (node: MindNode): number => {
    const allKids = kidsOf(node.id)
    const hasChildren = allKids.length > 0
    const kids = node.collapsed ? [] : allKids
    if (kids.length === 0) return heightOf(node, hasChildren, sizes)
    const total = kids.reduce((sum, child) => sum + measure(child), 0) + METRICS.rowGap * (kids.length - 1)
    return Math.max(heightOf(node, hasChildren, sizes), total)
  }

  const place = (node: MindNode, depth: number, top: number, left: number, hidden: boolean, parentId: string | null): void => {
    const allKids = kidsOf(node.id)
    const hasChildren = allKids.length > 0
    const kids = node.collapsed ? [] : allKids
    const band = measure(node)
    const hiddenCount = node.collapsed ? descendants(node.id).length : 0
    const width = widthOf(node, hasChildren, sizes)
    const height = heightOf(node, hasChildren, sizes)
    const entry: LayoutNode = {
      node,
      depth,
      x: left,
      y: top + (band - height) / 2,
      width,
      height,
      hasChildren,
      hiddenCount,
      hidden,
    }
    all.push(entry)
    byId.set(node.id, entry)
    parentMap.set(node.id, parentId)
    childrenMap.set(node.id, kids.map((child) => child.id))

    let cursor = top
    for (const child of kids) {
      const childBand = measure(child)
      place(child, depth + 1, cursor, left + width + METRICS.levelGap, hidden, node.id)
      cursor += childBand + METRICS.rowGap
    }

    // A collapsed node's subtree is not laid out, but its nodes must still be
    // findable: search has to locate a node inside a collapsed branch and then
    // expand the path to it. They are registered as hidden with the collapsed
    // node's own position, which is never drawn — revealing them re-runs this
    // layout and gives them their real coordinates.
    if (node.collapsed) {
      for (const descendant of descendants(node.id)) {
        if (byId.has(descendant.id)) continue
        const descendantChildren = kidsOf(descendant.id)
        const descendantHasChildren = descendantChildren.length > 0
        const placeholder: LayoutNode = {
          node: descendant,
          depth: depth + 1,
          x: left,
          y: entry.y,
          width: widthOf(descendant, descendantHasChildren, sizes),
          height: heightOf(descendant, descendantHasChildren, sizes),
          hasChildren: descendantHasChildren,
          hiddenCount: 0,
          hidden: true,
        }
        all.push(placeholder)
        byId.set(descendant.id, placeholder)
        parentMap.set(descendant.id, descendant.parentId)
        childrenMap.set(descendant.id, descendantChildren.map((child) => child.id))
      }
    }
  }

  place(root, 0, 0, 0, false, null)

  const visible = all.filter((entry) => !entry.hidden)
  const maxX = visible.reduce(
    (max, entry) => Math.max(max, entry.x + entry.width),
    0,
  )
  const maxY = visible.reduce((max, entry) => Math.max(max, entry.y + entry.height), 0)

  return {
    nodes: all,
    visible,
    width: maxX,
    height: maxY,
    byId,
    childrenOf: childrenMap,
    parentOf: parentMap,
  }
}

/** Width of one node's box, for the canvas to draw. */
export function boxWidth(node: MindNode, hasChildren = false, sizes?: NodeSizeMap): number {
  return widthOf(node, hasChildren, sizes)
}

/** Height of one node's box. */
export function boxHeight(node: MindNode, hasChildren = false, sizes?: NodeSizeMap): number {
  return heightOf(node, hasChildren, sizes)
}

/** A node that was just added, so the canvas can focus and edit it. */
export interface AddResult {
  readonly state: MapState
  readonly newNodeId: string
}

/** Add a child under `parentId`, at the end of its siblings. */
export function addChild(state: MapState, parentId: string, title = ''): AddResult {
  if (state.nodes.length >= LIMITS.nodes) return { state, newNodeId: '' }
  if (!state.nodes.some((node) => node.id === parentId)) return { state, newNodeId: '' }
  const siblings = childrenOf(state.nodes, parentId)
  const node: MindNode = {
    id: newNodeId(),
    title: normaliseNodeTitle(title),
    note: '',
    parentId,
    order: siblings.length,
    collapsed: false,
    source: null,
  }
  // A node that was collapsed must open, or the new child would be invisible.
  const nodes = state.nodes.map((entry) => (entry.id === parentId ? { ...entry, collapsed: false } : entry))
  return { state: { ...state, nodes: [...nodes, node] }, newNodeId: node.id }
}

/**
 * Add a sibling beside `siblingId`.
 *
 * The root has no siblings, so this adds a child of the root instead — which is
 * what a user pressing the sibling button on the centre topic expects.
 */
export function addSibling(state: MapState, siblingId: string, title = ''): AddResult {
  if (state.nodes.length >= LIMITS.nodes) return { state, newNodeId: '' }
  const sibling = state.nodes.find((node) => node.id === siblingId)
  if (sibling === undefined) return { state, newNodeId: '' }
  if (sibling.parentId === null) return addChild(state, siblingId, title)
  const parentId = sibling.parentId
  const node: MindNode = {
    id: newNodeId(),
    title: normaliseNodeTitle(title),
    note: '',
    parentId,
    // The fractional order sorts it directly after its sibling; `renumber`
    // then rewrites the whole sibling run to consecutive integers.
    order: sibling.order + 0.5,
    collapsed: false,
    source: null,
  }
  return { state: { ...state, nodes: renumber([...state.nodes, node], parentId) }, newNodeId: node.id }
}

/** Rewrite one parent's children to consecutive orders, keeping their sequence. */
function renumber(nodes: readonly MindNode[], parentId: string): MindNode[] {
  const ordered = childrenOf(nodes, parentId)
  const orderById = new Map(ordered.map((node, index) => [node.id, index]))
  return nodes.map((node) => {
    if (node.parentId !== parentId) return node
    const next = orderById.get(node.id)
    return next === undefined || next === node.order ? node : { ...node, order: next }
  })
}

/** Rename a node. */
export function rename(state: MapState, id: string, title: string): MapState {
  const clamped = normaliseNodeTitle(title)
  const current = state.nodes.find((node) => node.id === id)
  if (current === undefined || current.title === clamped) return state
  return {
    ...state,
    nodes: state.nodes.map((node) => (node.id === id ? { ...node, title: clamped } : node)),
  }
}

/** Whether two normalised styles describe the same overrides. */
function sameStyle(left: NodeStyle | undefined, right: NodeStyle | undefined): boolean {
  if (left === right) return true
  if (left === undefined || right === undefined) return false
  return left.bold === right.bold
    && left.italic === right.italic
    && left.underline === right.underline
    && left.strike === right.strike
    && left.textColor === right.textColor
    && left.fontSize === right.fontSize
    && left.align === right.align
    && left.fillColor === right.fillColor
    && left.width === right.width
    && left.minHeight === right.minHeight
}

/** Replace one node's style, removing the property entirely when it is empty. */
function updateNodeStyle(
  state: MapState,
  id: string,
  transform: (style: NodeStyle | undefined) => NodeStyle | undefined,
): MapState {
  const current = state.nodes.find((node) => node.id === id)
  if (current === undefined) return state
  const nextStyle = normaliseNodeStyle(transform(current.style))
  if (sameStyle(current.style, nextStyle)) return state
  const nextNodes = state.nodes.map((node) => {
    if (node.id !== id) return node
    const { style: _oldStyle, ...rest } = node
    return nextStyle === undefined ? rest : { ...rest, style: nextStyle }
  })
  return { ...state, nodes: nextNodes }
}

/** Replace a node's whole style (normalised). Passing undefined clears it. */
export function setNodeStyle(state: MapState, id: string, style: NodeStyle | undefined): MapState {
  return updateNodeStyle(state, id, () => style)
}

/** Patch a subset of one node's style; undefined values remove fields. */
export function patchNodeStyle(
  state: MapState,
  id: string,
  patch: Partial<Record<keyof NodeStyle, unknown>>,
): MapState {
  return updateNodeStyle(state, id, (style) => ({ ...(style ?? {}), ...patch } as NodeStyle))
}

/** Toggle one whole-node text style flag. */
export function toggleNodeStyle(
  state: MapState,
  id: string,
  key: 'bold' | 'italic' | 'underline' | 'strike',
): MapState {
  return updateNodeStyle(state, id, (style) => {
    const next: Record<string, unknown> = { ...(style ?? {}) }
    if (next[key] === true) delete next[key]
    else next[key] = true
    return next as NodeStyle
  })
}

/** Set or clear the fixed width of one node. */
export function setNodeWidth(state: MapState, id: string, width: number | undefined): MapState {
  return updateNodeStyle(state, id, (style) => {
    const next: Record<string, unknown> = { ...(style ?? {}) }
    if (width === undefined || !Number.isFinite(width)) delete next.width
    else next.width = width
    return next as NodeStyle
  })
}

/** Set or clear the minimum height of one node. */
export function setNodeMinHeight(state: MapState, id: string, minHeight: number | undefined): MapState {
  return updateNodeStyle(state, id, (style) => {
    const next: Record<string, unknown> = { ...(style ?? {}) }
    if (minHeight === undefined || !Number.isFinite(minHeight) || minHeight <= 0) delete next.minHeight
    else next.minHeight = minHeight
    return next as NodeStyle
  })
}

/** Clear text and colour styling while keeping the node's manual size. */
export function resetNodeTextStyle(state: MapState, id: string): MapState {
  return updateNodeStyle(state, id, (style) => {
    if (style === undefined) return undefined
    const next: Record<string, unknown> = { ...style }
    for (const key of ['bold', 'italic', 'underline', 'strike', 'textColor', 'fontSize', 'align', 'fillColor']) {
      delete next[key]
    }
    return next as NodeStyle
  })
}

/** Clear both manual width and minimum height, returning to content sizing. */
export function resetNodeSize(state: MapState, id: string): MapState {
  return updateNodeStyle(state, id, (style) => {
    if (style === undefined) return undefined
    const next: Record<string, unknown> = { ...style }
    delete next.width
    delete next.minHeight
    return next as NodeStyle
  })
}

/** Set a node's note. */
export function setNote(state: MapState, id: string, note: string): MapState {
  const clamped = note.slice(0, LIMITS.note)
  const current = state.nodes.find((node) => node.id === id)
  if (current === undefined || current.note === clamped) return state
  return {
    ...state,
    nodes: state.nodes.map((node) => (node.id === id ? { ...node, note: clamped } : node)),
  }
}

/** Toggle a node's collapsed flag; the root can be collapsed like any other. */
export function toggleCollapsed(state: MapState, id: string): MapState {
  const node = state.nodes.find((entry) => entry.id === id)
  // A leaf has no branch to fold; treating that as a change would add an
  // invisible undo step and wake autosave for nothing.
  if (node === undefined || childrenOf(state.nodes, id).length === 0) return state
  return {
    ...state,
    nodes: state.nodes.map((node) => (node.id === id ? { ...node, collapsed: !node.collapsed } : node)),
  }
}

/**
 * Remove a node and everything under it.
 *
 * The root cannot be removed: a map with no root has no meaning, and the delete
 * control is disabled for it in the UI.
 */
export function removeNode(state: MapState, id: string): MapState {
  const node = state.nodes.find((entry) => entry.id === id)
  if (node === undefined || node.parentId === null) return state
  const doomed = new Set([id, ...descendantsOf(state.nodes, id).map((entry) => entry.id)])
  const nodes = state.nodes.filter((entry) => !doomed.has(entry.id))
  return { ...state, nodes: renumber(nodes, node.parentId) }
}

/**
 * Re-parent a node, or reorder it among its siblings.
 *
 * @param state - the map.
 * @param id - the node being moved.
 * @param parentId - the new parent; ignored when `beforeId` is given.
 * @param beforeId - when given, insert before this sibling instead of appending.
 * @returns the new state, unchanged when the move is illegal.
 */
export function moveNode(
  state: MapState,
  id: string,
  parentId: string,
  beforeId?: string,
): MapState {
  const node = state.nodes.find((entry) => entry.id === id)
  if (node === undefined || node.parentId === null) return state
  // Dropping a node into its own subtree would detach that subtree from the
  // root; the requirement calls this out explicitly.
  if (isSelfOrDescendant(state.nodes, id, parentId)) return state
  if (!state.nodes.some((entry) => entry.id === parentId)) return state

  const without = state.nodes.filter((entry) => entry.id !== id)
  const siblings = childrenOf(without, parentId)
  const found = beforeId === undefined ? -1 : siblings.findIndex((entry) => entry.id === beforeId)
  const insertAt = found < 0 ? siblings.length : found
  const ordered = [...siblings]
  ordered.splice(insertAt, 0, { ...node, parentId, order: 0 })
  // Dropping a node where it already sits is not an edit. Returning the same
  // state keeps no-op drags/menu moves out of history and out of autosave.
  if (node.parentId === parentId) {
    const existing = childrenOf(state.nodes, parentId)
    if (existing.length === ordered.length && existing.every((entry, index) => entry.id === ordered[index]?.id)) {
      return state
    }
  }
  const orderById = new Map(ordered.map((entry, index) => [entry.id, index]))
  const nodes = without.map((entry) => {
    const next = orderById.get(entry.id)
    if (next === undefined) return entry
    return next === entry.order ? entry : { ...entry, order: next }
  })
  // The moved node is re-inserted with its final parent and order.
  const moved: MindNode = { ...node, parentId, order: orderById.get(id) ?? 0 }
  return { ...state, nodes: [...nodes, moved] }
}

/** Move one node one position up or down among its siblings. */
export function reorderNode(state: MapState, id: string, direction: 'up' | 'down'): MapState {
  const node = state.nodes.find((entry) => entry.id === id)
  if (node === undefined || node.parentId === null) return state
  const siblings = childrenOf(state.nodes, node.parentId)
  const index = siblings.findIndex((entry) => entry.id === id)
  if (index < 0) return state
  const swap = direction === 'up' ? index - 1 : index + 1
  const neighbour = siblings[swap]
  if (neighbour === undefined) return state
  if (direction === 'up') return moveNode(state, id, node.parentId, neighbour.id)
  // Insert after the next sibling: before the one after it, or at the end.
  return moveNode(state, id, node.parentId, siblings[swap + 1]?.id)
}

/**
 * Make `id` the last child of its previous sibling (the outliner "indent").
 *
 * A collapsed previous sibling is expanded in the same edit, otherwise the
 * moved node would become invisible and look like it was deleted.
 */
export function indentNode(state: MapState, id: string): MapState {
  const node = state.nodes.find((entry) => entry.id === id)
  if (node === undefined || node.parentId === null) return state
  const siblings = childrenOf(state.nodes, node.parentId)
  const index = siblings.findIndex((entry) => entry.id === id)
  const previous = siblings[index - 1]
  if (previous === undefined) return state
  const moved = moveNode(state, id, previous.id)
  if (moved === state) return state
  if (previous.collapsed) return toggleCollapsed(moved, previous.id)
  return moved
}

/**
 * Move `id` one level out, placing it just after its former parent (the
 * outliner "outdent"). A top-level node has nowhere further to go.
 */
export function outdentNode(state: MapState, id: string): MapState {
  const node = state.nodes.find((entry) => entry.id === id)
  if (node === undefined || node.parentId === null) return state
  const parent = state.nodes.find((entry) => entry.id === node.parentId)
  if (parent === undefined || parent.parentId === null) return state
  const grandparentId = parent.parentId
  const uncles = childrenOf(state.nodes, grandparentId)
  const parentIndex = uncles.findIndex((entry) => entry.id === parent.id)
  const before = uncles[parentIndex + 1]?.id
  return moveNode(state, id, grandparentId, before)
}

/** Serialise one node and its descendants as an indented Markdown outline. */
export function toMarkdown(nodes: readonly MindNode[], id: string): string {
  const lines: string[] = []
  const walk = (nodeId: string, depth: number): void => {
    const node = nodes.find((entry) => entry.id === nodeId)
    if (node === undefined) return
    const indent = '  '.repeat(depth)
    lines.push(`${indent}- ${node.title === '' ? '(untitled)' : node.title}`)
    if (node.note !== '') {
      // A note becomes an indented paragraph under its node, which is how the
      // outline reads back on a re-import.
      for (const line of node.note.split('\n')) lines.push(`${indent}  ${line}`)
    }
    for (const child of childrenOf(nodes, nodeId)) walk(child.id, depth + 1)
  }
  walk(id, 0)
  return lines.join('\n')
}

/** Build a node list from a parsed outline. */
export function nodesFromOutline(root: OutlineNodeLike): MindNode[] {
  const nodes: MindNode[] = []
  const walk = (entry: OutlineNodeLike, parentId: string | null, order: number): void => {
    const id = newNodeId()
    nodes.push({ id, title: normaliseNodeTitle(entry.title), note: entry.note, parentId, order, collapsed: false, source: null })
    entry.children.forEach((child, index) => walk(child, id, index))
  }
  walk(root, null, 0)
  return nodes
}

/** The shape `nodesFromOutline` consumes; mirrors `OutlineEntry`. */
export interface OutlineNodeLike {
  readonly title: string
  readonly note: string
  readonly children: readonly OutlineNodeLike[]
}
