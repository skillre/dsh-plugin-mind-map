import { describe, expect, it } from 'vitest'
import {
  addChild,
  addSibling,
  childrenOf,
  layoutTree,
  moveNode,
  nodesFromOutline,
  removeNode,
  rename,
  toggleCollapsed,
  toMarkdown,
  type MapState,
} from '../src/client/tree.js'

/** Build a map state with a root and two children from a literal outline. */
function sample(): MapState {
  return {
    id: 'map-1',
    title: 'Sample',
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

/** The root's id. */
function rootId(state: MapState): string {
  return state.nodes.find((node) => node.parentId === null)?.id ?? ''
}

/** Id of the first child titled `title`. */
function idOf(state: MapState, title: string): string {
  return state.nodes.find((node) => node.title === title)?.id ?? ''
}

describe('tree model', () => {
  it('lays a tree out left to right, one column per depth', () => {
    const state = sample()
    const layout = layoutTree(state.nodes)
    const root = layout.byId.get(rootId(state))
    const a = layout.byId.get(idOf(state, 'A'))
    const a1 = layout.byId.get(idOf(state, 'A1'))
    expect(root?.depth).toBe(0)
    expect(a?.depth).toBe(1)
    expect(a1?.depth).toBe(2)
    expect((a?.x ?? 0) > (root?.x ?? 0)).toBe(true)
    expect((a1?.x ?? 0) > (a?.x ?? 0)).toBe(true)
  })

  it('hides descendants of a collapsed node and counts them', () => {
    const state = sample()
    const collapsed = toggleCollapsed(state, idOf(state, 'A'))
    const layout = layoutTree(collapsed.nodes)
    expect(layout.byId.get(idOf(state, 'A1'))?.hidden).toBe(true)
    expect(layout.byId.get(idOf(state, 'A'))?.hiddenCount).toBe(1)
    expect(layout.visible.map((entry) => entry.node.title)).toEqual(['Root', 'A', 'B'])
  })

  it('adds a child at the end of the sibling list and opens a collapsed parent', () => {
    const state = sample()
    const collapsed = toggleCollapsed(state, idOf(state, 'A'))
    const { state: next, newNodeId } = addChild(collapsed, idOf(state, 'A'), 'A2')
    expect(newNodeId).not.toBe('')
    const kids = childrenOf(next.nodes, idOf(state, 'A'))
    expect(kids.map((node) => node.title)).toEqual(['A1', 'A2'])
    expect(next.nodes.find((node) => node.id === idOf(state, 'A'))?.collapsed).toBe(false)
  })

  it('adds a sibling right after its sibling', () => {
    const state = sample()
    const { state: next } = addSibling(state, idOf(state, 'A'), 'A-new')
    const kids = childrenOf(next.nodes, rootId(state))
    expect(kids.map((node) => node.title)).toEqual(['A', 'A-new', 'B'])
  })

  it('adds a child when the sibling action targets the root', () => {
    const state = sample()
    const { state: next } = addSibling(state, rootId(state), 'C')
    expect(childrenOf(next.nodes, rootId(state)).map((node) => node.title)).toEqual(['A', 'B', 'C'])
  })

  it('refuses to delete the root', () => {
    const state = sample()
    expect(removeNode(state, rootId(state))).toBe(state)
  })

  it('deletes a subtree and renumbers the survivors', () => {
    const state = sample()
    const next = removeNode(state, idOf(state, 'A'))
    expect(next.nodes.map((node) => node.title)).toEqual(['Root', 'B'])
    expect(childrenOf(next.nodes, rootId(state)).map((node) => node.order)).toEqual([0])
  })

  it('refuses to move a node into its own subtree', () => {
    const state = sample()
    expect(moveNode(state, idOf(state, 'A'), idOf(state, 'A1'))).toBe(state)
  })

  it('moves a node under a new parent', () => {
    const state = sample()
    const next = moveNode(state, idOf(state, 'B'), idOf(state, 'A'))
    expect(childrenOf(next.nodes, idOf(state, 'A')).map((node) => node.title)).toEqual(['A1', 'B'])
  })

  it('reorders within the same parent when given a sibling to precede', () => {
    const state = sample()
    const next = moveNode(state, idOf(state, 'B'), rootId(state), idOf(state, 'A'))
    expect(childrenOf(next.nodes, rootId(state)).map((node) => node.title)).toEqual(['B', 'A'])
  })

  it('renames without touching other nodes', () => {
    const state = sample()
    const next = rename(state, idOf(state, 'A'), 'Renamed')
    expect(next.nodes.find((node) => node.id === idOf(state, 'A'))?.title).toBe('Renamed')
    expect(next.nodes).toHaveLength(state.nodes.length)
  })

  it('serialises a branch as an indented Markdown outline', () => {
    const state = sample()
    expect(toMarkdown(state.nodes, idOf(state, 'A'))).toBe(['- A', '  - A1'].join('\n'))
  })

  it('includes notes in the copied outline', () => {
    const state = sample()
    const withNote = {
      ...state,
      nodes: state.nodes.map((node) => (node.id === idOf(state, 'A') ? { ...node, note: 'detail' } : node)),
    }
    expect(toMarkdown(withNote.nodes, idOf(state, 'A'))).toBe(['- A', '  detail', '  - A1'].join('\n'))
  })
})
