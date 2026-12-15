import { describe, expect, it } from 'vitest'
import { parseOutline } from '../src/outline.js'
import { LIMITS } from '../src/types.js'

describe('parseOutline', () => {
  it('reads an indented bullet outline', () => {
    const result = parseOutline(['- Root', '  - A', '    - A1', '  - B'].join('\n'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.title).toBe('Root')
    expect(result.root.children.map((child) => child.title)).toEqual(['A', 'B'])
    expect(result.root.children[0]?.children.map((child) => child.title)).toEqual(['A1'])
    expect(result.nodeCount).toBe(4)
  })

  it('reads markdown headings and nests lists beneath the last heading', () => {
    const result = parseOutline(['# Plan', '## Phase one', '- step', '## Phase two'].join('\n'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.title).toBe('Plan')
    expect(result.root.children.map((child) => child.title)).toEqual(['Phase one', 'Phase two'])
    expect(result.root.children[0]?.children.map((child) => child.title)).toEqual(['step'])
  })

  it('accepts tab indentation', () => {
    const result = parseOutline(['- Root', '\t- Child'].join('\n'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.children.map((child) => child.title)).toEqual(['Child'])
  })

  it('treats a shallower indent as a sibling, not a new root', () => {
    const result = parseOutline(['- Root', '    - Deep', '  - Shallow'].join('\n'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.children.map((child) => child.title)).toEqual(['Deep', 'Shallow'])
  })

  it('refuses prose instead of chopping it into fake levels', () => {
    const result = parseOutline('这是一个段落，没有任何结构。\n它还有第二句。')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toBe('prose')
  })

  it('refuses empty input', () => {
    const result = parseOutline('   \n  ')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toBe('empty')
  })

  it('skips fenced code blocks', () => {
    const result = parseOutline(['- Root', '```', '- not a node', '```'].join('\n'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.nodeCount).toBe(1)
  })

  it('strips emphasis from titles', () => {
    const result = parseOutline('- **Bold root**')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.title).toBe('Bold root')
  })
})

describe('the reply import outline', () => {
  const rootTitle = '会话标题'

  it('uses the supplied root and keeps top-level headings as siblings', () => {
    const result = parseOutline(
      [
        '开头说明。',
        '',
        '## 结论',
        '',
        '说明文字',
        '',
        '### 证据',
        '',
        '- 第一条',
        '',
        '## 下一步',
        '',
        '### 计划',
        '',
        '- 行动',
      ].join('\n'),
      { rootTitle },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.title).toBe(rootTitle)
    expect(result.root.note).toBe('开头说明。')
    expect(result.root.children.map((child) => child.title)).toEqual(['结论', '下一步'])
    expect(result.root.children[0]?.note).toBe('说明文字')
    expect(result.root.children[0]?.children.map((child) => child.title)).toEqual(['证据'])
    expect(result.root.children[0]?.children[0]?.children.map((child) => child.title)).toEqual(['第一条'])
    expect(result.root.children[1]?.children[0]?.children.map((child) => child.title)).toEqual(['行动'])
  })

  it('normalizes heading levels against the shallowest heading', () => {
    const result = parseOutline(
      ['### A', '#### A1', '## B', '### B1'].join('\n'),
      { rootTitle },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.children.map((child) => child.title)).toEqual(['A', 'B'])
    expect(result.root.children[0]?.children.map((child) => child.title)).toEqual(['A1'])
    expect(result.root.children[1]?.children.map((child) => child.title)).toEqual(['B1'])
  })

  it('reads Setext headings with the same relative levels', () => {
    const result = parseOutline(
      ['Plan', '====', '', 'Phase', '-----', '', '- step'].join('\n'),
      { rootTitle },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.children.map((child) => child.title)).toEqual(['Plan'])
    expect(result.root.children[0]?.children.map((child) => child.title)).toEqual(['Phase'])
    expect(result.root.children[0]?.children[0]?.children.map((child) => child.title)).toEqual(['step'])
  })

  it('skips a missing heading level without inventing empty nodes', () => {
    const result = parseOutline(['## A', '#### A1'].join('\n'), { rootTitle })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.nodeCount).toBe(3)
    expect(result.root.children[0]?.children.map((child) => child.title)).toEqual(['A1'])
  })

  it('keeps list nesting independent from heading levels', () => {
    const result = parseOutline(
      ['## A', '- one', '  - two', '- three', '### B', '- four'].join('\n'),
      { rootTitle },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const a = result.root.children[0]
    expect(a?.title).toBe('A')
    expect(a?.children.map((child) => child.title)).toEqual(['one', 'three', 'B'])
    expect(a?.children[0]?.children.map((child) => child.title)).toEqual(['two'])
    expect(a?.children[2]?.children.map((child) => child.title)).toEqual(['four'])
  })

  it('puts paragraphs, tables and fenced code into the owning note', () => {
    const result = parseOutline(
      [
        '## A',
        '',
        '一段正文。',
        '还有第二行。',
        '',
        '| 列 | 值 |',
        '|---|---|',
        '| a | 1 |',
        '',
        '```md',
        '## 这不是标题',
        '- 这不是列表',
        '```',
      ].join('\n'),
      { rootTitle },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.children.map((child) => child.title)).toEqual(['A'])
    const note = result.root.children[0]?.note ?? ''
    expect(note).toContain('一段正文。\n还有第二行。')
    expect(note).toContain('| 列 | 值 |')
    expect(note).toContain('## 这不是标题')
    expect(result.nodeCount).toBe(2)
  })

  it('accepts a short whole-line bold title as a pseudo heading', () => {
    const result = parseOutline(
      ['## 结论', '', '**背景**', '', '一句正文', '', '**原因**', '', '另一句正文'].join('\n'),
      { rootTitle },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const conclusion = result.root.children[0]
    expect(conclusion?.children.map((child) => child.title)).toEqual(['背景', '原因'])
    expect(conclusion?.children[0]?.note).toBe('一句正文')
    expect(conclusion?.children[1]?.note).toBe('另一句正文')
  })

  it('keeps bold sentences and inline emphasis as notes', () => {
    const result = parseOutline(
      ['## 结论', '', '**这是完整句子。不是标题**', '', '前缀 **加粗** 后文'].join('\n'),
      { rootTitle },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.children[0]?.children).toEqual([])
    expect(result.root.children[0]?.note).toContain('**这是完整句子。不是标题**')
    expect(result.root.children[0]?.note).toContain('前缀 **加粗** 后文')
  })

  it('allows a prose-only reply when the session title supplies the root', () => {
    const text = '只有一段正文，没有任何标题或列表。'
    const withRoot = parseOutline(text, { rootTitle })
    expect(withRoot.ok).toBe(true)
    if (withRoot.ok) {
      expect(withRoot.root.title).toBe(rootTitle)
      expect(withRoot.root.note).toBe(text)
      expect(withRoot.nodeCount).toBe(1)
    }
    const withoutRoot = parseOutline(text)
    expect(withoutRoot.ok).toBe(false)
    if (!withoutRoot.ok) expect(withoutRoot.reason).toBe('prose')
  })

  it('drops a repeated session title heading but keeps its children', () => {
    const result = parseOutline(
      ['# 会话标题', '', '开篇说明', '', '## 正文', '- 条目'].join('\n'),
      { rootTitle },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.title).toBe(rootTitle)
    expect(result.root.note).toContain('开篇说明')
    expect(result.root.children.map((child) => child.title)).toEqual(['正文'])
    expect(result.root.children[0]?.children.map((child) => child.title)).toEqual(['条目'])
  })

  it('splits note overflow into labelled children instead of truncating', () => {
    const long = '甲'.repeat(LIMITS.note + 100)
    const result = parseOutline(long, { rootTitle, overflowTitle: '补充内容' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.root.note.length).toBe(LIMITS.note)
    expect(result.root.children).toHaveLength(1)
    expect(result.root.children[0]?.title).toBe('补充内容')
    expect(result.root.children[0]?.note).toHaveLength(100)
  })
})
