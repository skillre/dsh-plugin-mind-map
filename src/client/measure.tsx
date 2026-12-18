/**
 * DOM measurement for node boxes.
 *
 * Layout never estimates a visible node's size: the browser lays out the real
 * text (including CJK, wrapping and inline styles) and this adapter reports the
 * outer border-box plus the natural content height. Keeping the DOM reads in a
 * small replaceable function lets jsdom tests inject deterministic sizes.
 */

import type { NodeMeasurement } from './tree.js'

/** Reads one rendered node box; returning null means "not measurable yet". */
export type NodeMeasure = (element: HTMLElement, scale: number) => NodeMeasurement | null

function pixels(value: string): number {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * Measure the outer node box and the unconstrained content row.
 *
 * `getBoundingClientRect` is affected by the world's CSS transform, so divide
 * by the current view scale. A zero-sized box (jsdom, display:none, not laid
 * out yet) returns null and leaves the previous measurement untouched.
 */
export const measureNodeElement: NodeMeasure = (element, scale) => {
  const outer = element.getBoundingClientRect()
  if (!(outer.width > 0) || !(outer.height > 0)) return null
  const divisor = Number.isFinite(scale) && scale > 0 ? scale : 1
  const width = outer.width / divisor
  const height = outer.height / divisor
  const content = element.querySelector<HTMLElement>('.mm-node__content')
  let intrinsicHeight = height
  if (content !== null) {
    const inner = content.getBoundingClientRect()
    if (inner.height > 0) {
      const style = window.getComputedStyle(element)
      const chrome = pixels(style.paddingTop) + pixels(style.paddingBottom)
        + pixels(style.borderTopWidth) + pixels(style.borderBottomWidth)
      intrinsicHeight = inner.height / divisor + chrome
    }
  }
  return { width, height, intrinsicHeight }
}
