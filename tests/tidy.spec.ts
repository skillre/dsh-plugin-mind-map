import { describe, expect, it } from 'vitest'
import {
  chooseUniformSize,
  coarseUniformWidths,
  initialUniformWidth,
  uniformiseNodes,
  widthsBetween,
} from '../src/client/tidy.js'
import { nodesFromOutline, type MapState } from '../src/client/tree.js'
import { STYLE_LIMITS } from '../src/types.js'

/** A small map with a root, a styled child and a collapsed branch. */
function sample(): MapState {
  const nodes = nodesFromOutline({
    title: 'Root',
    note: '',
    children: [
      {
        title: 'A',
        note: '',
        children: [{ title: 'A1', note: '', children: [] }],
      },
      { title: 'B', note: '', children: [] },
    ],
  })
  return {
    id: 'map-tidy',
    title: 'Tidy',
    nodes: nodes.map((node) => {
      if (node.title === 'A') return { ...node, style: { bold: true, fillColor: 'blue' as const, width: 280, minHeight: 90 } }
      if (node.title === 'B') return { ...node, collapsed: true }
      return node
    }),
  }
}

describe('uniform size search', () => {
  it('starts from the widest natural line, clamped to 160-320 and snapped to 4px', () => {
    expect(initialUniformWidth([40, 70])).toBe(160)
    expect(initialUniformWidth([181, 90])).toBe(184)
    expect(initialUniformWidth([450, 120])).toBe(320)
    expect(initialUniformWidth([0])).toBeNull()
    expect(initialUniformWidth([])).toBeNull()
  })

  it('covers the coarse width grid and can fill a gap on the 4px grid', () => {
    const coarse = coarseUniformWidths(184)
    expect(coarse[0]).toBe(184)
    expect(coarse).toContain(720)
    expect(coarse.every((width) => width % 4 === 0)).toBe(true)
    expect(widthsBetween(192, 216)).toEqual([196, 200, 204, 208, 212])
  })

  it('takes the height envelope with its sub-pixel buffer and picks the compact width', () => {
    const state = sample()
    const natural = state.nodes.map((node) => (node.parentId === null ? 74 : 110))
    const size = chooseUniformSize(state.nodes, natural, (width) => (
      state.nodes.map((node) => (node.parentId === null ? 48.2 : 43.4 + (width >= 200 ? 0 : 18)))
    ))
    // W0 = 160 (all natural widths are below it); one extra line at 160..184
    // raises the height, so the search moves to the first width that avoids it.
    expect(size).not.toBeNull()
    expect(size?.width).toBeGreaterThanOrEqual(200)
    expect((size?.width ?? 0) % 4).toBe(0)
    expect(size?.width).toBeLessThanOrEqual(STYLE_LIMITS.widthMax)
    expect(size?.height).toBe(Math.ceil(48.2 + 0.5))
  })

  it('widens past 320 only when the reduced wrapping lowers total block area', () => {
    const state = sample()
    const natural = state.nodes.map(() => 430)
    const heights = (width: number): number[] => state.nodes.map(() => (width >= 420 ? 50 : 80))
    const size = chooseUniformSize(state.nodes, natural, heights)
    expect(size?.width).toBe(420)
    expect(size?.height).toBe(Math.ceil(50 + 0.5))
    // At the boundary 420px is on the refinement grid around the coarse 432px.
    expect((size?.width ?? 0) * (size?.height ?? 0)).toBeLessThan(320 * Math.ceil(80 + 0.5))
  })

  it('treats areas within 0.5% as a tie and chooses the narrower width', () => {
    const state = sample()
    const natural = state.nodes.map(() => 320)
    // 320 × 83 = 26560 and 324 × 82 = 26568 are a near tie (0.03% apart);
    // the narrower width wins under the 0.5% tie tolerance.
    const tie = (width: number): number[] => state.nodes.map(() => (width >= 324 ? 81.2 : 82))
    const size = chooseUniformSize(state.nodes, natural, tie)
    const area320 = 320 * Math.ceil(82 + 0.5)
    const area324 = 324 * Math.ceil(81.2 + 0.5)
    expect(area324).toBeGreaterThan(area320)
    expect(area324 / area320).toBeLessThan(1.005)
    expect(size?.width).toBe(320)
  })

  it('returns null when measurements fail or the height would exceed the style limit', () => {
    const state = sample()
    const natural = state.nodes.map(() => 200)
    expect(chooseUniformSize(state.nodes, natural, () => null)).toBeNull()
    expect(chooseUniformSize(state.nodes, natural, () => state.nodes.map(() => 0))).toBeNull()
    expect(chooseUniformSize(state.nodes, [200], () => [44])).toBeNull()
    expect(chooseUniformSize(state.nodes, natural, (width) => state.nodes.map(() => 2500))).toBeNull()
  })
})

describe('uniformiseNodes', () => {
  it('writes width and minHeight on every node, keeping text styles, collapse and order', () => {
    const state = sample()
    const next = uniformiseNodes(state, 328, 56)
    expect(next).not.toBe(state)
    for (const node of next.nodes) {
      expect(node.style?.width).toBe(328)
      expect(node.style?.minHeight).toBe(56)
    }
    const a = next.nodes.find((node) => node.title === 'A')
    expect(a?.style).toEqual({ bold: true, fillColor: 'blue', width: 328, minHeight: 56 })
    expect(next.nodes.find((node) => node.title === 'B')?.collapsed).toBe(true)
    expect(next.nodes.map((node) => node.id)).toEqual(state.nodes.map((node) => node.id))
    expect(next.nodes.map((node) => node.parentId)).toEqual(state.nodes.map((node) => node.parentId))
  })

  it('is idempotent once every node has the target size', () => {
    const once = uniformiseNodes(sample(), 320, 48)
    expect(uniformiseNodes(once, 320, 48)).toBe(once)
    expect(uniformiseNodes(once, 324, 48)).not.toBe(once)
  })

  it('clamps into the existing style bounds', () => {
    const next = uniformiseNodes(sample(), 10, 99999)
    expect(next.nodes.every((node) => node.style?.width === STYLE_LIMITS.widthMin)).toBe(true)
    expect(next.nodes.every((node) => node.style?.minHeight === STYLE_LIMITS.minHeightMax)).toBe(true)
  })
})
