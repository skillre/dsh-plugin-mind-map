/**
 * Component tests for the canvas.
 *
 * The interactions covered here are the ones the requirement names explicitly:
 * keyboard entry (Enter adds a sibling, Tab a child, the root gets a child),
 * one-gesture undo, collapse showing a hidden count, and the save indicator.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Canvas } from '../src/client/canvas.js'
import { useEditor, type Editor } from '../src/client/editor.js'
import type { ClientApi } from '../src/client/api.js'
import { addChild, addSibling, removeNode, toggleCollapsed, nodesFromOutline, type MapState } from '../src/client/tree.js'
import { zh } from '../src/client/text.js'
import type { MindMap } from '../src/types.js'

afterEach(() => { cleanup() })

/** A translate function over the shipped Chinese dictionary. */
const t = (key: keyof typeof zh, params?: Record<string, string | number>): string => {
  const template = zh[key]
  return params === undefined
    ? template
    : template.replace(/\{(\w+)\}/g, (match, name: string) => (params[name] === undefined ? match : String(params[name])))
}

/** A locale stub. */
const locale = {
  getSnapshot: () => ({ active: 'zh', locales: [{ id: 'zh' }], revision: 0 }),
  subscribe: () => () => {},
  register: () => () => {},
  // Widened to the service's own signature: the panels accept any translate
  // function, and a narrowed stub would not typecheck against that.
  bind: () => (key: string, params?: Record<string, string | number>) => t(key as keyof typeof zh, params),
}

/** The sample tree: Root with A (A1) and B. */
function sample(): MapState {
  return {
    id: 'map-1',
    title: '产品发布计划',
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

/** An API stub that records saves. */
function stubApi(): ClientApi {
  const empty = { id: 'map-1', workspaceId: 'ws-a', title: 'x', nodes: [], createdAt: '', updatedAt: '', archived: false } as MindMap
  return {
    list: vi.fn(async () => ({ maps: [] })),
    workspace: vi.fn(async () => ({ workspaceId: 'ws-a', maps: [] })),
    load: vi.fn(async () => empty),
    create: vi.fn(async () => empty),
    save: vi.fn(async () => empty),
    rename: vi.fn(async () => empty),
    archive: vi.fn(async () => empty),
    remove: vi.fn(async () => ({ removed: 'map-1' })),
    reply: vi.fn(async () => ({ markdown: '', seq: null, cwd: null })),
  }
}

/**
 * An editor that applies the real tree operations, so a test exercises the same
 * functions the canvas calls rather than a recording stub.
 */
function editorFor(state: MapState): Editor & { readonly current: () => MapState } {
  let current = state
  const history: MapState[] = []
  return {
    get state() { return current },
    loading: false,
    loadError: null,
    save: { state: 'saved' },
    dirty: false,
    canUndo: history.length > 0,
    replace: (next) => { current = next },
    commit: (next) => { history.push(current); current = next },
    undo: () => { const previous = history.pop(); if (previous !== undefined) current = previous },
    retry: () => {},
    setTitle: (title) => { current = { ...current, title } },
    current: () => current,
  }
}

/** Props the canvas needs. */
function canvasProps(editor: Editor) {
  return {
    api: stubApi(),
    locale,
    t,
    editor,
    workspaceId: 'ws-a',
    sessionId: 's-1',
    back: vi.fn(),
    openLibrary: vi.fn(),
    revealSource: undefined,
  }
}

/** The root id of the rendered state. */
function rootIdOf(editor: Editor): string {
  return editor.state?.nodes.find((node) => node.parentId === null)?.id ?? ''
}

describe('the canvas', () => {
  it('draws every visible node and the map title', () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    expect(screen.getByDisplayValue('产品发布计划')).toBeTruthy()
    for (const title of ['Root', 'A', 'A1', 'B']) expect(screen.getByText(title)).toBeTruthy()
  })

  it('shows the hidden count on a collapsed node and hides its children', () => {
    const state = sample()
    const aId = state.nodes.find((node) => node.title === 'A')?.id ?? ''
    const editor = editorFor(toggleCollapsed(state, aId))
    render(<Canvas {...canvasProps(editor)} />)
    expect(screen.queryByText('A1')).toBeNull()
    // The badge carries the count of hidden descendants.
    expect(screen.getByText('1')).toBeTruthy()
  })

  it('adds a child with the toolbar button and opens it for editing', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.click(screen.getByText('子节点'))
    await waitFor(() => {
      expect(editor.state?.nodes.length).toBe(5)
    })
    // The new node's title field is focused, so the user can type immediately.
    expect(screen.getByLabelText('改名')).toBeTruthy()
  })

  it('adds a sibling with Enter on a non-root node', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.click(screen.getByText('B'))
    fireEvent.keyDown(screen.getByRole('application'), { key: 'Enter' })
    await waitFor(() => {
      expect(editor.state?.nodes.length).toBe(5)
    })
  })

  it('adds a child with Tab', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.click(screen.getByText('B'))
    fireEvent.keyDown(screen.getByRole('application'), { key: 'Tab' })
    await waitFor(() => {
      expect(editor.state?.nodes.length).toBe(5)
    })
  })

  it('gives the root a child rather than a sibling when Enter is pressed', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    const root = editor.state?.nodes.find((node) => node.parentId === null)
    if (root === undefined) throw new Error('no root')
    fireEvent.click(screen.getByText('Root'))
    fireEvent.keyDown(screen.getByRole('application'), { key: 'Enter' })
    await waitFor(() => {
      const added = editor.state?.nodes.filter((node) => node.parentId === root.id) ?? []
      expect(added.length).toBe(3)
    })
  })

  it('does not add nodes while an input has focus', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    const title = screen.getByDisplayValue('产品发布计划')
    title.focus()
    fireEvent.keyDown(title, { key: 'Enter' })
    expect(editor.state?.nodes.length).toBe(4)
  })

  it('keeps the caret while typing a title instead of re-selecting every keystroke', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.doubleClick(screen.getByText('B'))
    const input = screen.getByLabelText('改名') as HTMLInputElement
    // Entering edit mode selects the old title once; the next value change must
    // not select it again, or each new character would replace the previous one.
    const select = vi.spyOn(input, 'select')
    fireEvent.change(input, { target: { value: '新标题' } })
    expect(select).not.toHaveBeenCalled()
    select.mockRestore()
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => {
      expect(editor.state?.nodes.some((node) => node.title === '新标题')).toBe(true)
    })
    expect(screen.getByText('新标题')).toBeTruthy()
  })

  it('undoes a whole gesture in one step', async () => {
    // The real hook, because undo depends on React state: a stub that does not
    // re-render would leave the button disabled and prove nothing.
    const api = stubApi()
    api.load = vi.fn(async () => ({
      id: 'map-1', workspaceId: 'ws-a', title: sample().title, nodes: sample().nodes,
      createdAt: '', updatedAt: '', archived: false,
    } as MindMap))
    let latest: Editor | null = null
    function Harness(): JSX.Element {
      const editor = useEditor(api, 'ws-a', 'map-1')
      latest = editor
      return <Canvas {...canvasProps(editor)} />
    }
    render(<Harness />)
    await screen.findByText('B')
    fireEvent.click(screen.getByText('B'))
    fireEvent.keyDown(screen.getByRole('application'), { key: 'Enter' })
    await waitFor(() => { expect(latest?.state?.nodes.length).toBe(5) })
    fireEvent.click(screen.getByText('撤销'))
    await waitFor(() => { expect(latest?.state?.nodes.length).toBe(4) })
  })

  it('reports the save state it is given', () => {
    const editor = { ...editorFor(sample()), save: { state: 'failed' as const } }
    render(<Canvas {...canvasProps(editor)} />)
    expect(screen.getByText('保存失败')).toBeTruthy()
    expect(screen.getByText('重试')).toBeTruthy()
  })

  it('opens the detail drawer and edits a note', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.click(screen.getByText('Root'))
    fireEvent.click(screen.getByText('详情'))
    const note = screen.getByLabelText('备注')
    fireEvent.change(note, { target: { value: '一句说明' } })
    fireEvent.blur(note)
    await waitFor(() => {
      const root = editor.state?.nodes.find((node) => node.parentId === null)
      expect(root?.note).toBe('一句说明')
    })
  })

  it('finds a node inside a collapsed branch and reveals it', async () => {
    const state = sample()
    const aId = state.nodes.find((node) => node.title === 'A')?.id ?? ''
    const editor = editorFor(toggleCollapsed(state, aId))
    render(<Canvas {...canvasProps(editor)} />)
    expect(screen.queryByText('A1')).toBeNull()
    fireEvent.click(screen.getByLabelText('查找节点'))
    fireEvent.change(screen.getByPlaceholderText('搜索节点标题'), { target: { value: 'A1' } })
    // Each hit carries its lineage, so two same-named nodes stay distinguishable.
    expect(await screen.findByText('Root › A')).toBeTruthy()
    fireEvent.click(await screen.findByText('A1'))
    await waitFor(() => {
      // Revealing expands the path, so the node is drawn again.
      const a = editor.state?.nodes.find((node) => node.title === 'A')
      expect(a?.collapsed).toBe(false)
    })
  })

  it('refuses to delete the root', () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.click(screen.getByText('Root'))
    const remove = screen.getByRole('button', { name: '删除节点' }) as HTMLButtonElement
    expect(remove.disabled).toBe(true)
  })
})
