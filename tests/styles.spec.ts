/**
 * Guard rails for the theme tokens the chrome is painted with.
 *
 * The dark-theme primary button once came out white-on-white because it used
 * `--dsw-alias-brand-primary` as a fill and a literal `#fff` as its text. That
 * token is the primary *label* colour (it inverts with the theme); the host
 * pairs `--dsw-alias-button-primary-fill` with
 * `--dsw-alias-label-primary-foreground` for filled buttons. This test pins
 * the pair so a later style cleanup cannot quietly swap the literal back in.
 */

import { describe, expect, it } from 'vitest'
import { STYLES } from '../src/client/styles.js'

/** The declarations of the first rule whose selector starts with `prefix`. */
function declarations(prefix: string): string {
  const start = STYLES.indexOf(prefix)
  if (start === -1) throw new Error(`no rule starts with ${JSON.stringify(prefix)}`)
  const open = STYLES.indexOf('{', start)
  const close = STYLES.indexOf('}', open)
  return STYLES.slice(open + 1, close)
}

describe('the stylesheet', () => {
  it('paints the primary button with the host fill and foreground pair', () => {
    const primary = declarations('.mm-btn--primary {')
    expect(primary).toContain('background: var(--dsw-alias-button-primary-fill)')
    expect(primary).toContain('color: var(--dsw-alias-label-primary-foreground)')
    expect(primary).not.toMatch(/color:\s*(#fff\b|white\b)/i)
    expect(primary).not.toContain('var(--dsw-alias-brand-primary)')
  })

  it('uses the host hover token for the filled button', () => {
    const hover = declarations('.mm-btn--primary:hover')
    expect(hover).toContain('background: var(--dsw-alias-button-primary-hover)')
  })

  it('does not hard-code the label colour for any filled surface', () => {
    // Content colours (branch chips, shadows) may be literals; a `color:` on
    // a filled button must not be.
    expect(STYLES).not.toMatch(/\.mm-btn[^{}]*\{[^}]*color:\s*(?:#fff\b|white\b)/i)
  })

  it('keeps the wide-sidebar and narrow-canvas layouts responsive', () => {
    expect(STYLES).toContain('container: mmlib / inline-size')
    expect(STYLES).toContain('container: mmcanvas / inline-size')
    expect(STYLES).toContain('@container mmlib')
    expect(STYLES).toContain('@container mmcanvas')
  })

  it('honours the reduced-motion preference', () => {
    expect(STYLES).toContain('@media (prefers-reduced-motion: reduce)')
  })

  it('never clips node titles with a line clamp or ellipsis', () => {
    const title = declarations('.mm-node__title {')
    expect(title).not.toContain('-webkit-line-clamp')
    expect(title).not.toContain('-webkit-box-orient')
    expect(title).not.toContain('text-overflow')
    expect(title).not.toContain('overflow: hidden')
    expect(title).toContain('overflow-wrap: anywhere')
    expect(title).toContain('white-space: normal')
    const node = declarations('.mm-node {')
    expect(node).not.toMatch(/\bheight\s*:/)
  })

  it('uses an auto-growing textarea and theme-token palette for styled nodes', () => {
    const input = declarations('.mm-node__input {')
    expect(input).toContain('field-sizing: content')
    expect(input).toContain('resize: none')
    const blue = declarations('.mm-node[data-fill="blue"] {')
    expect(blue).toContain('var(--dsw-alias-state-business-primary)')
    expect(blue).not.toMatch(/#[0-9a-f]{3,8}/i)
    expect(STYLES).toContain('.mm-node-toolbar {')
    expect(STYLES).toContain('.mm-node-popover {')
    expect(STYLES).toContain('.mm-node__noteMark')
  })

  it('keeps resize hit zones invisible while preserving edge and corner drag cursors', () => {
    const handle = declarations('.mm-node__resize {')
    expect(handle).toContain('background: transparent')
    expect(handle).toContain('outline: 0')
    expect(handle).not.toMatch(/(?:--mm-focus|box-shadow|border-radius|opacity)\s*:/)

    const edge = declarations('.mm-node__resize--x {')
    expect(edge).toContain('cursor: col-resize')
    expect(edge).toContain('top: 0')
    expect(edge).toContain('bottom: 0')
    expect(edge).toContain('width: 10px')

    const corner = declarations('.mm-node__resize--both {')
    expect(corner).toContain('cursor: nwse-resize')
    expect(corner).toContain('width: 16px')
    expect(corner).toContain('height: 16px')
    expect(STYLES).not.toContain('.mm-node__resize:focus-visible')
  })

  it('centres node content for uniform heights and keeps the drag preview layers', () => {
    const node = declarations('.mm-node {')
    expect(node).toContain('display: flex')
    expect(node).toContain('align-items: center')
    expect(STYLES).toContain('.mm-tidy-stage {')
    expect(STYLES).toContain('.mm-drag-ghost {')
    expect(STYLES).toContain('.mm-node[data-drop-state]')
    expect(STYLES).toContain('.mm-edge--drag')
    expect(declarations('.mm-node.mm-drag-slot {')).toContain('border: 1px dashed var(--mm-focus)')
    const label = declarations('.mm-drag-label {')
    expect(Number(label.match(/z-index:\s*(\d+)/)?.[1] ?? 0)).toBeGreaterThan(36)
  })
})
