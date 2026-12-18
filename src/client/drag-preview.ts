/**
 * Pure drop planning for the drag preview.
 *
 * The same plan drives both the live preview and the commit on pointerup: the
 * canvas never keeps a separate "what the drop will do" rule that could drift
 * from what the user saw. Everything here is free of React and DOM reads.
 */

import type { LayoutNode, MapState } from './tree.js'
import {
  childrenOf,
  descendantsOf,
  isSelfOrDescendant,
  moveNode,
  toggleCollapsed,
} from './tree.js'

/** The three structural places a node can land on a target. */
export type DropZone = 'top' | 'center' | 'bottom'

/** One exact destination, normalised to the operation it represents. */
export type DropIntent =
  | { readonly kind: 'child'; readonly targetId: string }
  | { readonly kind: 'before'; readonly targetId: string }
  | { readonly kind: 'after'; readonly targetId: string }

/** The derived state and identity of one legal drop. */
export interface DropPlan {
  /** Stable identity of the resulting position; equal keys mean equal previews. */
  readonly key: string
  readonly intent: DropIntent
  readonly previewState: MapState
  readonly targetId: string
  readonly movedSubtreeIds: ReadonlySet<string>
  readonly expandedTargetId: string | null
}

/**
 * Resolve the raw pointer zone inside a target box.
 *
 * With a previous zone on the same target, the 28% / 72% boundaries gain a
 * hysteresis margin (`margin` in world units) so a pointer resting near a
 * boundary cannot flicker between reorder and attach.
 */
export function zoneAt(
  entry: Pick<LayoutNode, 'y' | 'height'>,
  pointerY: number,
  options: {
    readonly root?: boolean
    readonly previous?: DropZone | null
    readonly margin?: number
  } = {},
): DropZone {
  if (options.root === true) return 'center'
  const top = entry.y + entry.height * 0.28
  const bottom = entry.y + entry.height * 0.72
  const previous = options.previous ?? null
  const margin = Math.max(0, options.margin ?? 0)
  if (previous !== null && margin > 0) {
    if (previous === 'top') {
      if (pointerY > bottom + margin) return 'bottom'
      if (pointerY >= top + margin) return 'center'
      return 'top'
    }
    if (previous === 'center') {
      if (pointerY < top - margin) return 'top'
      if (pointerY > bottom + margin) return 'bottom'
      return 'center'
    }
    if (pointerY < top - margin) return 'top'
    if (pointerY <= bottom - margin) return 'center'
    return 'bottom'
  }
  if (pointerY < top) return 'top'
  if (pointerY > bottom) return 'bottom'
  return 'center'
}

/** Turn a target and zone into the canonical drop intent. */
export function intentAt(zone: DropZone, targetId: string): DropIntent {
  if (zone === 'top') return { kind: 'before', targetId }
  if (zone === 'bottom') return { kind: 'after', targetId }
  return { kind: 'child', targetId }
}

/**
 * Compute the exact state a drop would commit.
 *
 * Returns null when the move is illegal (self/descendant, drag root), is a
 * no-op, or targets a missing node. `previewState` is a fresh MapState and is
 * never written into the editor until the pointer is released.
 */
export function planDrop(state: MapState, draggedId: string, intent: DropIntent): DropPlan | null {
  const dragged = state.nodes.find((node) => node.id === draggedId)
  if (dragged === undefined || dragged.parentId === null) return null
  const target = state.nodes.find((node) => node.id === intent.targetId)
  if (target === undefined) return null
  if (isSelfOrDescendant(state.nodes, draggedId, intent.targetId)) return null

  const movedSubtreeIds = new Set([
    draggedId,
    ...descendantsOf(state.nodes, draggedId).map((node) => node.id),
  ])

  if (intent.kind === 'child') {
    let next = moveNode(state, draggedId, intent.targetId)
    if (next === state) return null
    let expandedTargetId: string | null = null
    if (target.collapsed) {
      next = toggleCollapsed(next, intent.targetId)
      if (next !== state) expandedTargetId = intent.targetId
    }
    return {
      key: `place:${intent.targetId}:~`,
      intent,
      previewState: next,
      targetId: intent.targetId,
      movedSubtreeIds,
      expandedTargetId,
    }
  }

  if (target.parentId === null) return null
  const parentId = target.parentId
  const siblings = childrenOf(state.nodes, parentId)
  const index = siblings.findIndex((node) => node.id === intent.targetId)
  const beforeId = intent.kind === 'before' ? intent.targetId : siblings[index + 1]?.id
  const next = moveNode(state, draggedId, parentId, beforeId)
  if (next === state) return null
  return {
    key: `place:${parentId}:${beforeId ?? '~'}`,
    intent,
    previewState: next,
    targetId: intent.targetId,
    movedSubtreeIds,
    expandedTargetId: null,
  }
}
