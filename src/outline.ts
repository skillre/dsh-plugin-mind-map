/**
 * Turn pasted text into a tree.
 *
 * The requirement is explicit about two things this module has to get right:
 * a preview must show the real hierarchy before anything is created, and prose
 * must not be chopped into fake levels. So this is a strict parser with a
 * narrow definition of "structured" and a refusal for everything else.
 *
 * Two accepted shapes, both common in replies and notes:
 *
 *   # Heading            - Markdown headings, level = `#` count
 *   - bullet             - list items, level = indent width
 *     - nested
 *
 * A document may use either, and a heading resets the list depth beneath it,
 * which is what makes an exported outline read correctly.
 */

import { LIMITS, type OutlineEntry, type OutlineParse } from './types.js'

/** One recognised line, before nesting is resolved. */
interface Line {
  /** Nesting depth, 0 = top level. */
  readonly depth: number
  readonly text: string
}

/** A Markdown list bullet: `-`, `*`, `+`, or `1.`. */
const BULLET = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/

/** A Markdown heading: one to six `#`. */
const HEADING = /^\s{0,3}(#{1,6})\s+(.*)$/

/** A blank line. */
const BLANK = /^\s*$/

/** A fenced code block delimiter; everything inside is skipped, not parsed. */
const FENCE = /^\s*(?:```|~~~)/

/** How many spaces one indentation step is, when the input uses spaces. */
function indentOf(prefix: string): number {
  let width = 0
  for (const character of prefix) width += character === '\t' ? 4 : 1
  return width
}

/** Strip inline Markdown emphasis and code ticks that would look like noise in a node title. */
function cleanTitle(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/^\*\*(.+)\*\*$/, '$1')
    .replace(/^__(.+)__$/, '$1')
    .replace(/^`(.+)`$/, '$1')
    .trim()
    .slice(0, LIMITS.title)
}

/**
 * Read the structured lines of a document.
 *
 * @returns the recognised lines, or `null` when the document has no structure.
 */
function structuredLines(text: string): Line[] | null {
  const lines: Line[] = []
  const indents: number[] = []
  let inFence = false
  let sawBullet = false
  let sawHeading = false
  /** Depth of the last heading, so a list under it starts one level in. */
  let headingDepth = -1

  for (const raw of text.split(/\r?\n/)) {
    if (FENCE.test(raw)) {
      inFence = !inFence
      continue
    }
    if (inFence || BLANK.test(raw)) continue

    const heading = HEADING.exec(raw)
    if (heading !== null) {
      const level = (heading[1] ?? '').length
      const title = cleanTitle(heading[2] ?? '')
      if (title === '') continue
      sawHeading = true
      headingDepth = level - 1
      indents.length = 0
      lines.push({ depth: headingDepth, text: title })
      continue
    }

    const bullet = BULLET.exec(raw)
    if (bullet !== null) {
      const title = cleanTitle(bullet[2] ?? '')
      if (title === '') continue
      sawBullet = true
      // Indent is resolved against the distinct widths seen so far, so a
      // document using 2-space steps and one using 4-space steps both nest
      // correctly, and a stray deeper indent does not invent an extra level.
      const width = indentOf(bullet[1] ?? '')
      while (indents.length > 0 && (indents.at(-1) ?? 0) > width) indents.pop()
      if (indents.length === 0 || (indents.at(-1) ?? 0) < width) indents.push(width)
      lines.push({ depth: (sawHeading ? headingDepth + 1 : 0) + indents.length - 1, text: title })
      continue
    }
  }

  if (!sawBullet && !sawHeading) return null
  return lines
}

/** Build the tree from already-levelled lines. */
function buildTree(lines: readonly Line[]): MutableEntry {
  const first = lines[0]
  if (first === undefined) throw new Error('buildTree requires at least one line')
  const root: MutableEntry = { title: first.text, note: '', children: [] }
  /** Stack of (depth, entry); depth never decreases by more than it grew. */
  const stack: { depth: number; entry: MutableEntry }[] = [{ depth: first.depth, entry: root }]

  for (const line of lines.slice(1)) {
    while (stack.length > 1 && (stack.at(-1)?.depth ?? 0) >= line.depth) stack.pop()
    const parent = stack.at(-1)?.entry ?? root
    const entry: MutableEntry = { title: line.text, note: '', children: [] }
    parent.children.push(entry)
    stack.push({ depth: line.depth, entry })
  }

  return root
}

/** A mutable tree, converted to the readonly shape on return. */
interface MutableEntry {
  title: string
  note: string
  children: MutableEntry[]
}

/** Count every node in an outline. */
function countEntries(entry: OutlineEntry): number {
  return 1 + entry.children.reduce((total, child) => total + countEntries(child), 0)
}

/** Freeze a mutable tree into the shared readonly shape. */
function freezeEntry(entry: MutableEntry): OutlineEntry {
  return { title: entry.title, note: entry.note, children: entry.children.map(freezeEntry) }
}

/**
 * Parse pasted text into an outline.
 *
 * @param text - the pasted Markdown or indented outline.
 * @returns the tree and its node count, or a reason the text is not an outline.
 */
export function parseOutline(text: string): OutlineParse {
  if (text.trim() === '') {
    return { ok: false, reason: 'empty', message: 'Nothing to import: the text is empty.' }
  }
  if (text.length > LIMITS.paste) {
    return {
      ok: false,
      reason: 'too-large',
      message: `That is ${String(text.length)} characters; the limit is ${String(LIMITS.paste)}.`,
    }
  }

  const lines = structuredLines(text)
  if (lines === null || lines.length === 0) {
    return {
      ok: false,
      reason: 'prose',
      message: 'No headings or list items found. Turn the text into an outline first — one line per node, indented for each level.',
    }
  }

  const tree = freezeEntry(buildTree(lines))
  const nodeCount = countEntries(tree)
  if (nodeCount > LIMITS.nodes) {
    return {
      ok: false,
      reason: 'too-large',
      message: `That outline has ${String(nodeCount)} nodes; the limit is ${String(LIMITS.nodes)}.`,
    }
  }
  return { ok: true, root: tree, nodeCount }
}
