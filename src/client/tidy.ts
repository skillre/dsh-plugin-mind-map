/**
 * Whole-map sizing for the "Tidy map" action.
 *
 * The canvas measures every node in a hidden DOM stage (real fonts, wrapping
 * and badges). This module only turns those measurements into one common outer
 * box and writes the two existing style overrides. Keeping the search pure
 * makes the choice reproducible and testable without a browser layout engine.
 */

import { STYLE_LIMITS, normaliseNodeStyle, type MindNode } from '../types.js'
import type { MapState } from './tree.js'

/** The common outer width and height every node gets after tidying. */
export interface UniformSize {
  readonly width: number
  readonly height: number
}

/**
 * One measurement read from the hidden stage.
 *
 * `width === null` asks for the natural single-line outer width; a number asks
 * for the natural outer height when the card is fixed to that outer width.
 */
export type TidyNodeMeasure = (
  element: HTMLElement,
  node: MindNode,
  width: number | null,
) => number | null

/** Widths are chosen on a 4px grid so boxes land on clean pixel boundaries. */
const WIDTH_GRID = 4
/** Coarse scan step before the local 4px refinement. */
const COARSE_STEP = 24
/** Candidates whose area is within this fraction of the minimum are ties. */
const AREA_TIE_TOLERANCE = 0.005
/** Cap the number of height-drop intervals refined on the 4px grid. */
const MAX_REFINE_INTERVALS = 4
/** Extra height so sub-pixel line boxes never exceed the common min-height. */
const HEIGHT_BUFFER = 0.5

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function alignUp(value: number, step: number): number {
  return Math.ceil(value / step) * step
}

/**
 * Smallest sensible common width from the natural single-line widths.
 *
 * It never goes below the existing 160px minimum, never grows past the normal
 * reading width (320px) just because some title is long, and snaps up to the
 * 4px grid so a wider box never wraps more than the natural minimum.
 */
export function initialUniformWidth(naturalWidths: readonly number[]): number | null {
  if (naturalWidths.length === 0) return null
  let widest = 0
  for (const width of naturalWidths) {
    if (!Number.isFinite(width) || width <= 0) return null
    if (width > widest) widest = width
  }
  const bounded = clamp(widest, STYLE_LIMITS.widthMin, STYLE_LIMITS.autoWidthMax)
  return clamp(alignUp(bounded, WIDTH_GRID), STYLE_LIMITS.widthMin, STYLE_LIMITS.widthMax)
}

/** Coarse candidate widths, always including W0 and the 720px upper bound. */
export function coarseUniformWidths(w0: number): number[] {
  const widths = new Set<number>([w0])
  const start = alignUp(w0, COARSE_STEP)
  for (let width = start; width <= STYLE_LIMITS.widthMax; width += COARSE_STEP) widths.add(width)
  widths.add(STYLE_LIMITS.widthMax)
  return [...widths].sort((left, right) => left - right)
}

/** The 4px-grid widths strictly between two coarse candidates. */
export function widthsBetween(left: number, right: number): number[] {
  const widths: number[] = []
  for (let width = left + WIDTH_GRID; width < right; width += WIDTH_GRID) widths.push(width)
  return widths
}

interface Candidate {
  readonly width: number
  readonly height: number
  readonly area: number
}

/** Round a group of natural heights into one shared height envelope. */
export function heightEnvelope(heights: readonly number[]): number | null {
  if (heights.length === 0) return null
  let tallest = 0
  for (const height of heights) {
    if (!Number.isFinite(height) || height <= 0) return null
    if (height > tallest) tallest = height
  }
  const height = Math.ceil(tallest + HEIGHT_BUFFER)
  if (!Number.isFinite(height) || height <= 0 || height > STYLE_LIMITS.minHeightMax) return null
  return height
}

/**
 * Find the common outer box that keeps the smallest total block area.
 *
 * `naturalWidths` are the unconstrained single-line widths; `measureHeights`
 * returns the measured natural outer heights at one candidate width. Null
 * entries let a partial reader skip nodes that cannot be the tallest, and a
 * null array means the whole candidate failed. `height` is the envelope of the
 * measured nodes, rounded up with a small sub-pixel buffer.
 *
 * @returns the common width/height, or null when no candidate could be
 *   measured within the allowed bounds.
 */
export function chooseUniformSize(
  nodes: readonly MindNode[],
  naturalWidths: readonly number[],
  measureHeights: (width: number) => readonly (number | null)[] | null,
): UniformSize | null {
  if (nodes.length === 0 || naturalWidths.length !== nodes.length) return null
  const w0 = initialUniformWidth(naturalWidths)
  if (w0 === null) return null

  const evaluated = new Map<number, Candidate>()
  const evaluate = (width: number): Candidate | null => {
    const cached = evaluated.get(width)
    if (cached !== undefined) return cached
    const heights = measureHeights(width)
    if (heights === null || heights.length !== nodes.length) return null
    const measured: number[] = []
    for (const height of heights) {
      // A partial reader may skip nodes that cannot be the tallest.
      if (height === null) continue
      if (!Number.isFinite(height) || height <= 0) return null
      measured.push(height)
    }
    const height = heightEnvelope(measured)
    if (height === null) return null
    const candidate: Candidate = { width, height, area: width * height }
    evaluated.set(width, candidate)
    return candidate
  }

  const coarseWidths = coarseUniformWidths(w0)
  for (const width of coarseWidths) evaluate(width)
  if (evaluated.size === 0) return null

  // Within a flat height plateau the area grows with width, so the only
  // candidates that can beat the coarse grid sit just after a height drop.
  // Refine every coarse interval where the envelope became shorter; this finds
  // narrow breakpoints (e.g. 200px between coarse 192 and 216) that a single
  // "neighbourhood of the coarse winner" scan can miss.
  const measuredCoarse: Candidate[] = []
  for (const width of coarseWidths) {
    const candidate = evaluated.get(width)
    if (candidate !== undefined) measuredCoarse.push(candidate)
  }
  const dropIntervals: { readonly previous: Candidate; readonly current: Candidate }[] = []
  for (let index = 1; index < measuredCoarse.length; index += 1) {
    const previous = measuredCoarse[index - 1]
    const current = measuredCoarse[index]
    if (previous === undefined || current === undefined || current.height >= previous.height) continue
    dropIntervals.push({ previous, current })
  }
  // Keep the scan bounded on large maps: refine the intervals ending at the
  // most area-competitive coarse candidates first. A narrow breakpoint just
  // after a coarse width is still found, while irrelevant drops far from the
  // best footprints no longer force a full 4px sweep.
  dropIntervals.sort((left, right) => (
    left.current.area - right.current.area || left.current.width - right.current.width
  ))
  for (const { previous, current } of dropIntervals.slice(0, MAX_REFINE_INTERVALS)) {
    for (const width of widthsBetween(previous.width, current.width)) evaluate(width)
  }

  const all = [...evaluated.values()]
  let minimumArea = Number.POSITIVE_INFINITY
  for (const candidate of all) minimumArea = Math.min(minimumArea, candidate.area)
  const limit = minimumArea * (1 + AREA_TIE_TOLERANCE)
  let chosen: Candidate | null = null
  for (const candidate of all) {
    if (candidate.area > limit + 1e-9) continue
    if (chosen === null || candidate.width < chosen.width) chosen = candidate
  }
  return chosen === null ? null : { width: chosen.width, height: chosen.height }
}

/**
 * Apply one common width and minimum height to every node.
 *
 * Other style fields, text, notes, source, order and collapse state stay
 * untouched. Returns the original state when every node already has exactly
 * this size, so a repeated tidy adds no undo step and no save.
 */
export function uniformiseNodes(state: MapState, width: number, height: number): MapState {
  if (state.nodes.length === 0) return state
  const nextWidth = clamp(Math.round(width), STYLE_LIMITS.widthMin, STYLE_LIMITS.widthMax)
  const nextHeight = clamp(Math.round(height), 1, STYLE_LIMITS.minHeightMax)
  let changed = false
  const nodes = state.nodes.map((node) => {
    if (node.style?.width === nextWidth && node.style?.minHeight === nextHeight) return node
    const style = normaliseNodeStyle({
      ...(node.style ?? {}),
      width: nextWidth,
      minHeight: nextHeight,
    })
    if (style === undefined) return node
    changed = true
    return { ...node, style }
  })
  return changed ? { ...state, nodes } : state
}
