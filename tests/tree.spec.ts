import { describe, expect, it } from 'vitest'
import {
  addChild,
  addSibling,
  childrenOf,
  indentNode,
  layoutTree,
  moveNode,
  nodesFromOutline,
  outdentNode,
  patchNodeStyle,
  removeNode,
  resetNodeSize,
  resetNodeTextStyle,
  reorderNode,
  rename,
  setNodeMinHeight,
  setNodeWidth,
  setNodeStyle,
  setNote,
  toggleNodeStyle,
  toggleCollapsed,
  toMarkdown,
  type MapState,
  type NodeMeasurement,
} from '../src/client/tree.js'
import { STYLE_LIMITS } from '../src/types.js'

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

  it('keeps a collapsed node at its full drawn width and height', () => {
    const state = sample()
    const aId = idOf(state, 'A')
    const expanded = layoutTree(state.nodes)
    const collapsed = layoutTree(toggleCollapsed(state, aId).nodes)
    const before = expanded.byId.get(aId)
    const after = collapsed.byId.get(aId)
    expect(before?.hasChildren).toBe(true)
    expect(after?.hasChildren).toBe(true)
    // The fold badge is drawn in both states, so the measured box must include
    // it in both; otherwise dragging/hit-testing is 30px narrower after folding.
    expect(after?.width).toBe(before?.width)
    expect(after?.height).toBe(before?.height)
  })

  it('reserves a second line for a wrapped title instead of overlapping the next sibling', () => {
    const longTitle = '这是一个非常非常长的节点标题用来验证换行之后布局不会互相覆盖'.repeat(2)
    const state: MapState = {
      id: 'map-long',
      title: 'Long',
      nodes: nodesFromOutline({
        title: 'Root',
        note: '',
        children: [
          { title: 'A', note: '', children: [] },
          { title: longTitle, note: '', children: [] },
          { title: 'C', note: '', children: [] },
        ],
      }),
    }
    const layout = layoutTree(state.nodes)
    const long = layout.byId.get(idOf(state, longTitle))
    const next = layout.byId.get(idOf(state, 'C'))
    if (long === undefined || next === undefined) throw new Error('missing layout entries')
    expect(long.width).toBe(320)
    expect(long.height).toBeGreaterThan(44)
    // Sibling placement uses the wrapped box's real height.
    expect(next.y).toBeGreaterThanOrEqual(long.y + long.height)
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

  it('refuses to add under a missing parent or beside a missing sibling', () => {
    const state = sample()
    expect(addChild(state, 'missing')).toEqual({ state, newNodeId: '' })
    expect(addSibling(state, 'missing')).toEqual({ state, newNodeId: '' })
  })

  it('does not record a new state for a no-op collapse, rename or note', () => {
    const state = sample()
    // B is a leaf: there is no branch to fold.
    expect(toggleCollapsed(state, idOf(state, 'B'))).toBe(state)
    expect(toggleCollapsed(state, 'missing')).toBe(state)
    expect(rename(state, idOf(state, 'A'), 'A')).toBe(state)
    expect(rename(state, 'missing', 'X')).toBe(state)
    expect(setNote(state, idOf(state, 'A'), '')).toBe(state)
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

  it('treats a move to the missing parent, own subtree, or current position as a no-op', () => {
    const state = sample()
    expect(moveNode(state, idOf(state, 'B'), 'missing')).toBe(state)
    expect(moveNode(state, idOf(state, 'A'), idOf(state, 'A1'))).toBe(state)
    // B is already the last child of root.
    expect(moveNode(state, idOf(state, 'B'), rootId(state))).toBe(state)
    // B already directly precedes nothing; before C would be a change, before
    // itself (used by drop-on-bottom-edge for the last child) is not.
    expect(moveNode(state, idOf(state, 'B'), rootId(state), idOf(state, 'B'))).toBe(state)
    // A is already before B.
    expect(moveNode(state, idOf(state, 'A'), rootId(state), idOf(state, 'B'))).toBe(state)
  })

  it('reorders siblings with reorderNode and stops at the ends', () => {
    const state = sample()
    const bId = idOf(state, 'B')
    const up = reorderNode(state, bId, 'up')
    expect(childrenOf(up.nodes, rootId(up)).map((node) => node.title)).toEqual(['B', 'A'])
    expect(childrenOf(reorderNode(up, bId, 'up').nodes, rootId(state)).map((node) => node.title)).toEqual(['B', 'A'])
    const down = reorderNode(up, bId, 'down')
    expect(childrenOf(down.nodes, rootId(down)).map((node) => node.title)).toEqual(['A', 'B'])
    expect(reorderNode(state, rootId(state), 'up')).toBe(state)
    expect(reorderNode(down, bId, 'down')).toBe(down)
  })

  it('indents under the previous sibling and opens a collapsed destination', () => {
    const state = sample()
    const collapsed = toggleCollapsed(state, idOf(state, 'A'))
    const next = indentNode(collapsed, idOf(state, 'B'))
    const a = next.nodes.find((node) => node.id === idOf(state, 'A'))
    expect(a?.collapsed).toBe(false)
    expect(childrenOf(next.nodes, idOf(state, 'A')).map((node) => node.title)).toEqual(['A1', 'B'])
    // The first child has no previous sibling to indent under.
    expect(indentNode(state, idOf(state, 'A'))).toBe(state)
  })

  it('outdents a child to sit just after its former parent', () => {
    const state = sample()
    const next = outdentNode(state, idOf(state, 'A1'))
    expect(childrenOf(next.nodes, rootId(next)).map((node) => node.title)).toEqual(['A', 'A1', 'B'])
    expect(next.nodes.find((node) => node.id === idOf(state, 'A1'))?.parentId).toBe(rootId(state))
    expect(outdentNode(state, idOf(state, 'A'))).toBe(state)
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

  it('lays out nodes from measured outer boxes, including unlimited wrapped heights', () => {
    const state = sample()
    const root = rootId(state)
    const aId = idOf(state, 'A')
    const a1Id = idOf(state, 'A1')
    const bId = idOf(state, 'B')
    const sizes = new Map<string, NodeMeasurement>([
      [root, { width: 420, height: 240, intrinsicHeight: 180 }],
      [aId, { width: 300, height: 310, intrinsicHeight: 290 }],
      [a1Id, { width: 240, height: 120 }],
      [bId, { width: 200, height: 90 }],
    ])
    const layout = layoutTree(state.nodes, sizes)
    const rootEntry = layout.byId.get(root)
    const a = layout.byId.get(aId)
    const b = layout.byId.get(bId)
    if (rootEntry === undefined || a === undefined || b === undefined) throw new Error('missing layout entries')
    expect(rootEntry.width).toBe(420)
    expect(rootEntry.height).toBe(240)
    // Child column begins after the measured root width plus the level gap.
    expect(a.x).toBe(420 + 64)
    expect(b.y).toBeGreaterThanOrEqual(a.y + 310 + 12)
    // The root is centred against its full visible subtree band:
    // 310 + 12 + 90 = 412 tall, so the 240 tall root starts at y = 86.
    expect(rootEntry.y).toBe(86)
  })

  it('falls back to an unclamped estimate before measurement and does not reserve inline note preview space', () => {
    const longTitle = '这是一个非常非常长的节点标题用来验证换行之后布局不会互相覆盖'.repeat(3)
    const state: MapState = {
      id: 'map-long-2',
      title: 'Long',
      nodes: nodesFromOutline({
        title: 'Root',
        note: '',
        children: [
          { title: longTitle, note: '', children: [] },
          { title: 'Plain', note: '', children: [] },
        ],
      }),
    }
    const layout = layoutTree(state.nodes)
    const longId = idOf(state, longTitle)
    const long = layout.byId.get(longId)
    const next = layout.byId.get(idOf(state, 'Plain'))
    if (long === undefined || next === undefined) throw new Error('missing layout entries')
    expect(long.height).toBeGreaterThan(44 + 20)
    expect(next.y).toBeGreaterThanOrEqual(long.y + long.height)
    const withNote = {
      ...state,
      nodes: state.nodes.map((node) => (node.id === longId ? { ...node, note: 'a long detail' } : node)),
    }
    const longWithNote = layoutTree(withNote.nodes).byId.get(longId)
    expect(longWithNote?.height).toBe(long.height)
  })

  it('keeps style helpers pure, normalised and no-op safe', () => {
    const state = sample()
    const aId = idOf(state, 'A')
    const styled = toggleNodeStyle(state, aId, 'bold')
    expect(styled.nodes.find((node) => node.id === aId)?.style).toEqual({ bold: true })
    expect(toggleNodeStyle(styled, aId, 'bold').nodes.find((node) => node.id === aId)?.style).toBeUndefined()
    // Toggling a style that is already off still changes state; a no-op clear
    // on an unstyled node returns the original document.
    expect(resetNodeTextStyle(state, aId)).toBe(state)
    const withWidth = setNodeWidth(styled, aId, 480)
    expect(withWidth.nodes.find((node) => node.id === aId)?.style).toEqual({ bold: true, width: 480 })
    const withHeight = setNodeMinHeight(withWidth, aId, 300)
    expect(withHeight.nodes.find((node) => node.id === aId)?.style).toEqual({ bold: true, width: 480, minHeight: 300 })
    const clearedText = resetNodeTextStyle(withHeight, aId)
    expect(clearedText.nodes.find((node) => node.id === aId)?.style).toEqual({ width: 480, minHeight: 300 })
    expect(resetNodeSize(clearedText, aId).nodes.find((node) => node.id === aId)?.style).toBeUndefined()
    expect(setNodeWidth(state, aId, 1).nodes.find((node) => node.id === aId)?.style?.width).toBe(STYLE_LIMITS.widthMin)
    expect(setNodeWidth(state, aId, 99999).nodes.find((node) => node.id === aId)?.style?.width).toBe(STYLE_LIMITS.widthMax)
    expect(setNodeMinHeight(state, aId, 0).nodes.find((node) => node.id === aId)?.style).toBeUndefined()
    const patched = patchNodeStyle(state, aId, { italic: true, width: 500 })
    expect(patched.nodes.find((node) => node.id === aId)?.style).toEqual({ italic: true, width: 500 })
    expect(setNodeStyle(state, aId, { strike: true }).nodes.find((node) => node.id === aId)?.style).toEqual({ strike: true })
  })

  it('normalises titles on the client so save and reload cannot change text', () => {
    const state = sample()
    const aId = idOf(state, 'A')
    const next = rename(state, aId, '  第一行\n  第二行   ')
    expect(next.nodes.find((node) => node.id === aId)?.title).toBe('第一行 第二行')
    expect(rename(next, aId, '第一行 第二行')).toBe(next)
    expect(next.nodes.find((node) => node.id === aId)?.title).not.toContain('\n')
  })
})
