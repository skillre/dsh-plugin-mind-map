import { describe, expect, it } from 'vitest'
import { parseOutline } from '../src/outline.js'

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
