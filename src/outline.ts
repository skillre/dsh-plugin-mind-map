/**
 * Turn pasted text or one assistant reply into a tree.
 *
 * The import flow has a gate in front of creation: a preview must show the real
 * hierarchy before anything is created, and prose must not be chopped into fake
 * levels. This parser therefore recognizes only genuine structure:
 *
 *   # Heading            - ATX heading, level = `#` count
 *   Heading
 *   -------              - Setext heading
 *   - bullet             - list items, nested by their own indentation
 *     - nested
 *   **Short title**      - a conservative pseudo heading (one bold line)
 *
 * Everything else is content, not structure. Paragraphs, tables, quotes and
 * fenced code belong in the note of the node they sit under, so importing does
 * not silently drop them. A reply is rooted at the session title, which means
 * headings are normalized relative to the shallowest heading in the document:
 * all top-level headings become children of that supplied root rather than the
 * first one swallowing the rest.
 */

import { LIMITS, type OutlineEntry, type OutlineParse, type OutlineParseOptions } from './types.js'

/** One recognized list item, heading or note block, before nesting is resolved. */
type Block =
  | { readonly kind: 'heading'; readonly level: number; readonly text: string }
  | { readonly kind: 'pseudo'; readonly text: string }
  | { readonly kind: 'item'; readonly indent: number; readonly text: string }
  | { readonly kind: 'note'; readonly indent: number; readonly text: string }

/** A Markdown list bullet: `-`, `*`, `+`, or `1.`. */
const BULLET = /^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+(.*)$/

/** A Markdown ATX heading: one to six `#`, indented at most three spaces. */
const HEADING = /^\s{0,3}(#{1,6})\s+(.*)$/

/** A Markdown Setext heading underline. */
const SETEXT = /^\s{0,3}(=+|-+)\s*$/

/** A blank line. */
const BLANK = /^\s*$/

/** A fenced code block delimiter; everything inside is kept as note, not parsed. */
const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/

/** The longest text a single bold line may be to count as a pseudo heading. */
const PSEUDO_HEADING_MAX = 40

/** How many spaces one indentation step is, when the input uses tabs. */
function indentOf(prefix: string): number {
  let width = 0
  for (const character of prefix) width += character === '\t' ? 4 : 1
  return width
}

/** Collapse whitespace and clamp to the node-title limit. */
function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, LIMITS.title)
}

/** Strip inline wrappers that would look like noise in a node title. */
function cleanTitle(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\*\*(.+)\*\*$/, '$1')
    .replace(/^__(.+)__$/, '$1')
    .replace(/^`(.+)`$/, '$1')
    .trim()
    .slice(0, LIMITS.title)
}

/** Whether two titles say the same thing after whitespace normalization. */
function sameTitle(left: string, right: string): boolean {
  return squash(left) === squash(right)
}

/**
 * Read a whole-line bold text as a pseudo heading.
 *
 * The rule is deliberately conservative: the line must be a single strong span,
 * short, and free of sentence punctuation. Inline bold inside a sentence, long
 * bold paragraphs, and numbered prose therefore stay notes rather than becoming
 * invented levels.
 *
 * @param line - one trimmed Markdown line.
 * @returns the cleaned title, or `null` when the line is ordinary prose.
 */
function pseudoTitle(line: string): string | null {
  const trimmed = line.trim()
  const match = /^(\*\*|__)(.+?)\1[ \t]*[：:]?[ \t]*$/.exec(trimmed)
  if (match === null) return null
  const delimiter = match[1] ?? '**'
  const inner = (match[2] ?? '').trim()
  if (inner.includes(delimiter)) return null
  const title = inner.replace(/[：:]\s*$/, '').trim()
  if ([...title].length < 2 || [...title].length > PSEUDO_HEADING_MAX) return null
  if (/[。！？!?；;]/.test(title)) return null
  const cleaned = cleanTitle(title)
  return cleaned === '' ? null : cleaned
}

/** Whether `line` closes a fence opened with `char` repeated `length` times. */
function isClosingFence(line: string, char: string, length: number): boolean {
  const trimmed = line.trim()
  if (trimmed.length < length) return false
  for (const character of trimmed) if (character !== char) return false
  return true
}

/**
 * Read the document's blocks without attaching them to a tree yet.
 *
 * Splitting this pass from nesting lets heading levels be normalized against
 * the shallowest heading seen in the whole document, instead of using the
 * absolute `#` count as a depth.
 */
function readBlocks(text: string): Block[] {
  const lines = text.split(/\r?\n/)
  const blocks: Block[] = []
  const paragraph: string[] = []
  let paragraphIndent = 0

  /** Finish the pending paragraph, turning a single bold line into a pseudo heading. */
  const flushParagraph = (): void => {
    if (paragraph.length === 0) return
    if (paragraph.length === 1) {
      const pseudo = pseudoTitle(paragraph[0] ?? '')
      if (pseudo !== null) {
        blocks.push({ kind: 'pseudo', text: pseudo })
        paragraph.length = 0
        return
      }
    }
    blocks.push({ kind: 'note', indent: paragraphIndent, text: paragraph.join('\n') })
    paragraph.length = 0
  }

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? ''

    if (BLANK.test(raw)) {
      flushParagraph()
      continue
    }

    const fence = FENCE.exec(raw)
    const fenceMarker = fence?.[1] ?? ''
    const opensFence = fence !== null
      && !(fenceMarker.startsWith('`') && (fence[2] ?? '').includes('`'))
    if (opensFence) {
      flushParagraph()
      const char = fenceMarker[0] ?? '`'
      const code = [raw]
      index += 1
      while (index < lines.length) {
        const next = lines[index] ?? ''
        code.push(next)
        if (isClosingFence(next, char, fenceMarker.length)) break
        index += 1
      }
      blocks.push({ kind: 'note', indent: indentOf(/^([ \t]*)/.exec(raw)?.[1] ?? ''), text: code.join('\n') })
      continue
    }

    const heading = HEADING.exec(raw)
    if (heading !== null) {
      flushParagraph()
      const level = (heading[1] ?? '').length
      const title = cleanTitle((heading[2] ?? '').replace(/[ \t]+#+[ \t]*$/, ''))
      if (title !== '') blocks.push({ kind: 'heading', level, text: title })
      continue
    }

    const bullet = BULLET.exec(raw)
    if (bullet !== null) {
      flushParagraph()
      const title = cleanTitle(bullet[2] ?? '')
      if (title !== '') blocks.push({ kind: 'item', indent: indentOf(bullet[1] ?? ''), text: title })
      continue
    }

    if (paragraph.length === 1 && paragraphIndent <= 3) {
      const setext = SETEXT.exec(raw)
      if (setext !== null) {
        const title = cleanTitle((paragraph[0] ?? '').trim())
        paragraph.length = 0
        if (title !== '') {
          blocks.push({ kind: 'heading', level: (setext[1] ?? '').startsWith('=') ? 1 : 2, text: title })
        }
        continue
      }
    }

    if (paragraph.length === 0) paragraphIndent = indentOf(/^([ \t]*)/.exec(raw)?.[1] ?? '')
    paragraph.push(raw)
  }

  flushParagraph()
  return blocks
}

/** A mutable tree node while blocks are still being attached. */
interface MutableEntry {
  title: string
  noteBlocks: string[]
  children: MutableEntry[]
}

/** One level of the heading stack: rank and whether it was a real heading. */
interface HeadingFrame {
  readonly rank: number
  readonly node: MutableEntry
  readonly heading: boolean
}

/** The unrooted forest plus the notes that appeared before its first heading. */
interface Forest {
  readonly preamble: string[]
  readonly roots: MutableEntry[]
}

/** Build the structural forest for all recognized blocks. */
function buildForest(blocks: readonly Block[], minHeadingLevel: number): Forest {
  const root: MutableEntry = { title: '', noteBlocks: [], children: [] }
  const frames: HeadingFrame[] = [{ rank: -1, node: root, heading: false }]
  const lists: { indent: number; node: MutableEntry }[] = []
  let current: MutableEntry = root

  const nodeFor = (title: string): MutableEntry => ({ title, noteBlocks: [], children: [] })

  for (const block of blocks) {
    if (block.kind === 'heading') {
      const rank = block.level - minHeadingLevel
      while (frames.length > 1 && (frames.at(-1)?.rank ?? -1) >= rank) frames.pop()
      const parent = frames.at(-1)?.node ?? root
      const node = nodeFor(block.text)
      parent.children.push(node)
      frames.push({ rank, node, heading: true })
      current = node
      lists.length = 0
      continue
    }

    if (block.kind === 'pseudo') {
      // A pseudo heading sits one level below the nearest real heading, and
      // consecutive pseudo headings are siblings rather than nesting each other.
      let realRank: number | undefined
      for (let index = frames.length - 1; index >= 0; index -= 1) {
        const frame = frames[index]
        if (frame?.heading === true) {
          realRank = frame.rank
          break
        }
      }
      const rank = realRank === undefined ? 0 : realRank + 1
      while (frames.length > 1 && (frames.at(-1)?.rank ?? -1) >= rank) frames.pop()
      const parent = frames.at(-1)?.node ?? root
      const node = nodeFor(block.text)
      parent.children.push(node)
      frames.push({ rank, node, heading: false })
      current = node
      lists.length = 0
      continue
    }

    if (block.kind === 'item') {
      while (lists.length > 0 && (lists.at(-1)?.indent ?? 0) >= block.indent) lists.pop()
      const parent = lists.at(-1)?.node ?? current
      const node = nodeFor(block.text)
      parent.children.push(node)
      lists.push({ indent: block.indent, node })
      continue
    }

    // Ordinary content belongs to the list item it is indented under when it
    // follows one; otherwise to the current heading (or the root's preamble).
    while (lists.length > 0 && block.indent <= (lists.at(-1)?.indent ?? 0)) lists.pop()
    const owner = lists.length > 0 ? (lists.at(-1)?.node ?? current) : current
    owner.noteBlocks.push(block.text)
  }

  return { preamble: root.noteBlocks, roots: root.children }
}

/** Split a note that exceeds the per-node limit, preferring paragraph boundaries. */
function splitNote(text: string): string[] {
  const limit = LIMITS.note
  const trimmed = text.trim()
  if (trimmed === '') return []
  if (trimmed.length <= limit) return [trimmed]

  const chunks: string[] = []
  let rest = trimmed
  while (rest.length > limit) {
    const window = rest.slice(0, limit + 1)
    const candidates = [window.lastIndexOf('\n\n'), window.lastIndexOf('\n'), window.lastIndexOf(' ')]
    let cut = candidates.find((candidate) => candidate > limit / 2) ?? limit
    if (cut <= 0) cut = limit
    let chunk = rest.slice(0, cut).trimEnd()
    if (chunk === '') {
      cut = limit
      chunk = rest.slice(0, cut)
    }
    chunks.push(chunk)
    rest = rest.slice(cut).replace(/^\s+/, '')
  }
  if (rest !== '') chunks.push(rest)
  return chunks
}

/** Join a node's blocks into its note, returning overflow chunks after the first. */
function noteChunks(blocks: readonly string[]): string[] {
  const joined = blocks
    .map((block) => block.trim())
    .filter((block) => block !== '')
    .join('\n\n')
  return splitNote(joined)
}

/**
 * Freeze a mutable node into the public shape, moving note overflow into
 * synthetic child nodes so the store never silently truncates content.
 */
function freezeEntry(entry: MutableEntry, overflowTitle: string): OutlineEntry {
  const chunks = noteChunks(entry.noteBlocks)
  const children = entry.children.map((child) => freezeEntry(child, overflowTitle))
  for (let index = 1; index < chunks.length; index += 1) {
    const suffix = index > 1 ? ` ${String(index)}` : ''
    children.push({
      title: `${overflowTitle}${suffix}`,
      note: chunks[index] ?? '',
      children: [],
    })
  }
  return { title: entry.title, note: chunks[0] ?? '', children }
}

/** Count every node in an outline. */
function countEntries(entry: OutlineEntry): number {
  return 1 + entry.children.reduce((total, child) => total + countEntries(child), 0)
}

/**
 * Parse pasted text or one reply into an outline.
 *
 * When `rootTitle` is supplied (the reply flow passes the session title), that
 * becomes the root and every top-level heading becomes its child. Without a
 * supplied root the first top-level entry is the root, which preserves the
 * paste-outline convention of writing one top-level node.
 *
 * @param text - the pasted Markdown or indented outline.
 * @param options - optional root title and note-overflow label.
 * @returns the tree and its node count, or a reason the text is not an outline.
 */
export function parseOutline(text: string, options: OutlineParseOptions = {}): OutlineParse {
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

  const blocks = readBlocks(text)
  const structured = blocks.some((block) => block.kind !== 'note')
  const suppliedRoot = options.rootTitle?.trim() ?? ''
  if (!structured && suppliedRoot === '') {
    return {
      ok: false,
      reason: 'prose',
      message: 'No headings or list items found. Turn the text into an outline first — one line per node, indented for each level.',
    }
  }

  let minHeadingLevel = 7
  for (const block of blocks) {
    if (block.kind === 'heading' && block.level < minHeadingLevel) minHeadingLevel = block.level
  }
  if (minHeadingLevel === 7) minHeadingLevel = 1

  const forest = buildForest(blocks, minHeadingLevel)
  const overflowTitle = options.overflowTitle?.trim() || 'Additional content'
  let root: MutableEntry

  if (suppliedRoot !== '') {
    root = { title: squash(suppliedRoot), noteBlocks: [], children: forest.roots }
    if (forest.preamble.length > 0) root.noteBlocks.push(...forest.preamble)
    // A reply often repeats the session title as its only H1. Do not create a
    // second node with the same wording; let the section's children rise to the
    // supplied root instead.
    if (forest.roots.length === 1) {
      const only = forest.roots[0]
      if (only !== undefined && sameTitle(only.title, root.title)) {
        root.children = only.children
        if (only.noteBlocks.length > 0) root.noteBlocks.push(...only.noteBlocks)
      }
    }
  } else {
    const first = forest.roots[0]
    if (first === undefined) {
      return {
        ok: false,
        reason: 'prose',
        message: 'No headings or list items found. Turn the text into an outline first — one line per node, indented for each level.',
      }
    }
    root = first
    if (forest.preamble.length > 0) root.noteBlocks.unshift(...forest.preamble)
    // The paste flow's convention is a single top-level node. Any additional
    // top-level entries still attach below the first rather than being dropped.
    root.children.push(...forest.roots.slice(1))
  }

  const tree = freezeEntry(root, overflowTitle)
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
