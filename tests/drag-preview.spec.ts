import { describe, expect, it } from 'vitest'
import { intentAt, planDrop, zoneAt } from '../src/client/drag-preview.js'
import { nodesFromOutline, toggleCollapsed, type MapState } from '../src/client/tree.js'

function sample(): MapState {
  return {
    id: 'map-drag',
    title: 'Drag',
    nodes: nodesFromOutline({
      title: 'Root',
      note: '',
      children: [
        { title: 'A', note: '', children: [{ title: 'A1', note: '', children: [] }] },
        { title: 'B', note: '', children: [] },
      ],
    }),
  }
}

function idOf(state: MapState, title: string): string {
  return state.nodes.find((node) => node.title === title)?.id ?? ''
}

describe('drop zone resolution', () => {
  const entry = { y: 100, height: 100 }

  it('uses the middle 44% for attaching and the outer bands for reordering', () => {
    expect(zoneAt(entry, 110)).toBe('top')
    expect(zoneAt(entry, 128)).toBe('center')
    expect(zoneAt(entry, 150)).toBe('center')
    expect(zoneAt(entry, 172)).toBe('center')
    expect(zoneAt(entry, 190)).toBe('bottom')
    // The root has no sibling slots, so every part of its box attaches.
    expect(zoneAt(entry, 110, { root: true })).toBe('center')
    expect(zoneAt(entry, 190, { root: true })).toBe('center')
  })

  it('adds hysteresis around both boundaries when the zone is unchanged', () => {
    // Previous top: must pass 28% + margin to become center.
    expect(zoneAt(entry, 130, { previous: 'top', margin: 6 })).toBe('top')
    expect(zoneAt(entry, 135, { previous: 'top', margin: 6 })).toBe('center')
    // Previous center: must move 6px past a boundary to leave it.
    expect(zoneAt(entry, 126, { previous: 'center', margin: 6 })).toBe('center')
    expect(zoneAt(entry, 121, { previous: 'center', margin: 6 })).toBe('top')
    expect(zoneAt(entry, 179, { previous: 'center', margin: 6 })).toBe('bottom')
    // Previous bottom: must move 6px inside the lower boundary to become center.
    expect(zoneAt(entry, 168, { previous: 'bottom', margin: 6 })).toBe('bottom')
    expect(zoneAt(entry, 165, { previous: 'bottom', margin: 6 })).toBe('center')
  })

  it('maps zones to canonical intents', () => {
    expect(intentAt('top', 'x')).toEqual({ kind: 'before', targetId: 'x' })
    expect(intentAt('center', 'x')).toEqual({ kind: 'child', targetId: 'x' })
    expect(intentAt('bottom', 'x')).toEqual({ kind: 'after', targetId: 'x' })
  })
})

describe('planDrop', () => {
  it('attaches a node as the last child and returns a derived state without mutating the input', () => {
    const state = sample()
    const a = idOf(state, 'A')
    const b = idOf(state, 'B')
    const plan = planDrop(state, b, { kind: 'child', targetId: a })
    expect(plan).not.toBeNull()
    expect(plan?.key).toBe(`place:${a}:~`)
    expect(plan?.previewState.nodes.find((node) => node.id === b)?.parentId).toBe(a)
    expect(state.nodes.find((node) => node.id === b)?.parentId).toBe(state.nodes.find((node) => node.parentId === null)?.id)
    expect(plan?.expandedTargetId).toBeNull()
    expect([...(plan?.movedSubtreeIds ?? [])]).toEqual([b])
  })

  it('includes descendants in the moved subtree and expands a collapsed target in the same plan', () => {
    const state = sample()
    const a = idOf(state, 'A')
    const a1 = idOf(state, 'A1')
    const b = idOf(state, 'B')
    const collapsed = toggleCollapsed(state, a)
    const plan = planDrop(collapsed, a, { kind: 'child', targetId: b })
    expect(plan?.previewState.nodes.find((node) => node.id === a)?.parentId).toBe(b)
    expect(plan?.previewState.nodes.find((node) => node.id === a1)?.parentId).toBe(a)
    expect([...(plan?.movedSubtreeIds ?? [])].sort()).toEqual([a, a1].sort())
    const expanded = planDrop(collapsed, b, { kind: 'child', targetId: a })
    expect(expanded?.expandedTargetId).toBe(a)
    expect(expanded?.previewState.nodes.find((node) => node.id === a)?.collapsed).toBe(false)
    expect(expanded?.previewState.nodes.find((node) => node.id === b)?.parentId).toBe(a)
  })

  it('plans sibling reorder and reparenting with top and bottom edges', () => {
    const state = sample()
    const root = state.nodes.find((node) => node.parentId === null)?.id ?? ''
    const a = idOf(state, 'A')
    const b = idOf(state, 'B')
    const before = planDrop(state, b, { kind: 'before', targetId: a })
    expect(before?.key).toBe(`place:${root}:${a}`)
    const rootKids = (plan: typeof before): string[] => (plan?.previewState.nodes ?? [])
      .filter((node) => node.parentId === root)
      .sort((left, right) => left.order - right.order)
      .map((node) => node.title)
    expect(rootKids(before)).toEqual(['B', 'A'])

    const after = planDrop(state, a, { kind: 'after', targetId: b })
    expect(rootKids(after)).toEqual(['B', 'A'])
    expect(after?.key).toBe(`place:${root}:~`)
  })

  it('returns null for illegal, no-op and root-dragging plans', () => {
    const state = sample()
    const root = state.nodes.find((node) => node.parentId === null)?.id ?? ''
    const a = idOf(state, 'A')
    const a1 = idOf(state, 'A1')
    const b = idOf(state, 'B')
    expect(planDrop(state, b, { kind: 'child', targetId: b })).toBeNull()
    expect(planDrop(state, a, { kind: 'child', targetId: a1 })).toBeNull()
    expect(planDrop(state, root, { kind: 'child', targetId: a })).toBeNull()
    // B is already the last child of the root.
    expect(planDrop(state, b, { kind: 'child', targetId: root })).toBeNull()
    // B already sits directly after A, so dropping on A's bottom edge is a no-op.
    expect(planDrop(state, b, { kind: 'after', targetId: a })).toBeNull()
    // The root has no sibling slots.
    expect(planDrop(state, b, { kind: 'before', targetId: root })).toBeNull()
    // Collapsed targets still reject an illegal hierarchy change.
    expect(planDrop(toggleCollapsed(state, a), a, { kind: 'child', targetId: a1 })).toBeNull()
  })
})
