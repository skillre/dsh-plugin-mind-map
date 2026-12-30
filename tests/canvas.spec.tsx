/**
 * Component tests for the canvas.
 *
 * The interactions covered here are the ones the requirement names explicitly:
 * keyboard entry (Enter adds a sibling, Tab a child, the root gets a child),
 * one-gesture undo, collapse showing a hidden count, and the save indicator.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Canvas } from '../src/client/canvas.js'
import { useEditor, type Editor } from '../src/client/editor.js'
import type { ClientApi } from '../src/client/api.js'
import {
  childrenOf,
  layoutTree,
  toggleCollapsed,
  nodesFromOutline,
  type MapState,
} from '../src/client/tree.js'
import { uniformiseNodes, type TidyNodeMeasure } from '../src/client/tidy.js'
import { zh } from '../src/client/text.js'
import type { MindMap } from '../src/types.js'

// jsdom 25 has no PointerEvent. MouseEvent carries the properties (button,
// clientX/Y) the drag tests need, so alias it for fireEvent.pointer*.
if (typeof window.PointerEvent === 'undefined') {
  Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true })
}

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
    reply: vi.fn(async () => ({ markdown: '', title: null, seq: null, cwd: null })),
  }
}

/**
 * An editor that applies the real tree operations, so a test exercises the same
 * functions the canvas calls rather than a recording stub.
 */
function editorFor(state: MapState): Editor & { readonly current: () => MapState } {
  let current = state
  const history: MapState[] = []
  const future: MapState[] = []
  return {
    get state() { return current },
    loading: false,
    loadError: null,
    save: { state: 'saved' },
    dirty: false,
    get canUndo() { return history.length > 0 },
    get canRedo() { return future.length > 0 },
    replace: (next) => { current = next },
    commit: (next) => { history.push(current); future.length = 0; current = next },
    undo: () => {
      const previous = history.pop()
      if (previous === undefined) return
      future.push(current)
      current = previous
    },
    redo: () => {
      const next = future.pop()
      if (next === undefined) return
      history.push(current)
      current = next
    },
    finishTitleEdit: () => {},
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

/** Render the canvas with the real hook so history and save state really update. */
function renderLive(
  api: ClientApi = stubApi(),
  source: MapState = sample(),
  measureTidy?: TidyNodeMeasure,
): { api: ClientApi; editor: () => Editor } {
  api.load = vi.fn(async () => ({
    id: 'map-1', workspaceId: 'ws-a', title: source.title, nodes: source.nodes,
    createdAt: '', updatedAt: '', archived: false,
  } as MindMap))
  let latest: Editor | null = null
  function Harness(): React.JSX.Element {
    const editor = useEditor(api, 'ws-a', 'map-1')
    latest = editor
    return <Canvas {...canvasProps(editor)} {...(measureTidy === undefined ? {} : { measureTidy })} />
  }
  render(<Harness />)
  return { api, editor: () => latest as Editor }
}

/** Convert a world-space point to the viewport client coordinates the drag code reads. */
function worldToClient(x: number, y: number): { clientX: number; clientY: number } {
  const viewport = screen.getByRole('application')
  const world = viewport.querySelector('.mm-viewport__world') as HTMLElement | null
  const match = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)\s*scale\(([-\d.]+)\)/.exec(world?.style.transform ?? '')
  const scale = match === null ? 1 : Number(match[3])
  const viewX = match === null ? 40 : Number(match[1])
  const viewY = match === null ? 40 : Number(match[2])
  const rect = viewport.getBoundingClientRect()
  return { clientX: rect.left + viewX + x * scale, clientY: rect.top + viewY + y * scale }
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
    function Harness(): React.JSX.Element {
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

  it('does not route Enter or Delete from a focused fold button into node shortcuts', () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    const nodeA = screen.getByText('A').closest('.mm-node') as HTMLElement
    const fold = within(nodeA).getByTitle(/^折叠/)
    fold.focus()
    expect(document.activeElement).toBe(fold)
    const before = editor.state?.nodes.length
    fireEvent.keyDown(fold, { key: 'Enter' })
    fireEvent.keyDown(fold, { key: 'Delete' })
    // A real browser would click the button on Enter; jsdom does not synthesize
    // that click, but the canvas key router must stay out of the way either way.
    expect(editor.state?.nodes.length).toBe(before)
  })

  it('ignores shortcuts during IME composition and modified Delete/Tab chords', () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    const application = screen.getByRole('application')
    const before = editor.state?.nodes.length
    fireEvent.keyDown(application, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(application, { key: 'Enter', keyCode: 229 })
    fireEvent.keyDown(application, { key: 'Backspace', ctrlKey: true })
    fireEvent.keyDown(application, { key: 'Tab', shiftKey: true })
    expect(editor.state?.nodes.length).toBe(before)
  })

  it('supports Ctrl/Cmd+Z and redo from either the map or a focused toolbar button', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    fireEvent.click(screen.getByText('B'))
    fireEvent.keyDown(screen.getByRole('application'), { key: 'Enter' })
    await waitFor(() => { expect(editor().state?.nodes.length).toBe(5) })
    expect(screen.getByLabelText('改名')).toBeTruthy()

    // Undo must work even while the toolbar control has keyboard focus, and
    // the canvas key handler must run above the old viewport-only listener.
    const undo = screen.getByRole('button', { name: '撤销' })
    fireEvent.keyDown(undo, { key: 'z', metaKey: true })
    await waitFor(() => { expect(editor().state?.nodes.length).toBe(4) })
    expect(editor().canRedo).toBe(true)

    fireEvent.keyDown(undo, { key: 'z', metaKey: true, shiftKey: true })
    await waitFor(() => { expect(editor().state?.nodes.length).toBe(5) })

    // Ctrl+Y is the Windows-style redo chord as well.
    fireEvent.keyDown(screen.getByRole('application'), { key: 'z', ctrlKey: true })
    await waitFor(() => { expect(editor().state?.nodes.length).toBe(4) })
    fireEvent.keyDown(screen.getByRole('application'), { key: 'y', ctrlKey: true })
    await waitFor(() => { expect(editor().state?.nodes.length).toBe(5) })
  })

  it('opens Find with Ctrl/Cmd+F, focuses the field, and returns focus on Escape', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    const application = screen.getByRole('application')
    fireEvent.keyDown(application, { key: 'f', metaKey: true })
    const input = await screen.findByPlaceholderText('搜索节点标题')
    await waitFor(() => { expect(document.activeElement).toBe(input) })
    fireEvent.keyDown(input, { key: 'Escape' })
    await waitFor(() => { expect(screen.queryByPlaceholderText('搜索节点标题')).toBeNull() })
    expect(document.activeElement).toBe(application)
  })

  it('toggles collapse with Space and leaves Shift+Tab for normal focus traversal', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    const application = screen.getByRole('application')
    fireEvent.click(screen.getByText('Root'))
    fireEvent.keyDown(application, { key: 'Tab', shiftKey: true })
    await waitFor(() => { expect(editor().state?.nodes.length).toBe(4) })

    const rootId = editor().state?.nodes.find((node) => node.parentId === null)?.id ?? ''
    fireEvent.keyDown(application, { key: ' ' })
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.id === rootId)?.collapsed).toBe(true)
    })
    expect(screen.queryByText('A')).toBeNull()
    fireEvent.keyDown(application, { key: ' ' })
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.id === rootId)?.collapsed).toBe(false)
    })
    expect(await screen.findByText('A')).toBeTruthy()
  })

  it('keeps add + title as one undo step, and Escape cancels a new node cleanly', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    const application = screen.getByRole('application')
    fireEvent.click(screen.getByText('B'))
    fireEvent.keyDown(application, { key: 'Enter' })
    await waitFor(() => { expect(editor().state?.nodes.length).toBe(5) })
    const input = screen.getByLabelText('改名') as HTMLInputElement
    fireEvent.change(input, { target: { value: '新分支' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => {
      expect(editor().state?.nodes.some((node) => node.title === '新分支')).toBe(true)
    })
    expect(editor().state?.nodes.length).toBe(5)

    fireEvent.keyDown(application, { key: 'z', metaKey: true })
    await waitFor(() => { expect(editor().state?.nodes.length).toBe(4) })
    expect(editor().state?.nodes.some((node) => node.title === '新分支')).toBe(false)

    // Create another node and cancel it from the title field.
    fireEvent.click(screen.getByText('B'))
    fireEvent.keyDown(application, { key: 'Enter' })
    await waitFor(() => { expect(editor().state?.nodes.length).toBe(5) })
    const cancelledInput = screen.getByLabelText('改名')
    fireEvent.keyDown(cancelledInput, { key: 'Escape' })
    await waitFor(() => { expect(editor().state?.nodes.length).toBe(4) })
    expect(screen.queryByLabelText('改名')).toBeNull()
    // Creation and cancellation cancel out in history too; no ghost step remains.
    expect(editor().canUndo).toBe(false)
    const nodeB = screen.getByText('B').closest('.mm-node') as HTMLElement
    await waitFor(() => { expect(nodeB.getAttribute('data-selected')).toBe('true') })
  })

  it('does not reset a title field when it is double-clicked while editing', () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.doubleClick(screen.getByText('B'))
    const input = screen.getByLabelText('改名') as HTMLInputElement
    fireEvent.change(input, { target: { value: '正在输入' } })
    fireEvent.doubleClick(input)
    expect(input.value).toBe('正在输入')
  })

  it('commits a drag once even though pointerup reaches both viewport and window', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    const state = editor().state as MapState
    const layout = layoutTree(state.nodes)
    const a = state.nodes.find((node) => node.title === 'A')
    const b = state.nodes.find((node) => node.title === 'B')
    if (a === undefined || b === undefined) throw new Error('missing sample nodes')
    const aEntry = layout.byId.get(a.id)
    const bEntry = layout.byId.get(b.id)
    if (aEntry === undefined || bEntry === undefined) throw new Error('missing layout')

    const viewport = screen.getByRole('application')
    const aWidth = aEntry.width
    const aHeight = aEntry.height
    const source = screen.getByText('B').closest('.mm-node') as HTMLElement
    const from = worldToClient(bEntry.x + 10, bEntry.y + 10)
    const to = worldToClient(aEntry.x + aWidth / 2, aEntry.y + aHeight / 2)
    fireEvent.pointerDown(source, {
      button: 0,
      pointerId: 1,
      clientX: from.clientX,
      clientY: from.clientY,
    })
    fireEvent.pointerMove(viewport, { pointerId: 1, clientX: to.clientX, clientY: to.clientY })
    fireEvent.pointerUp(viewport, { pointerId: 1 })
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.id === b.id)?.parentId).toBe(a.id)
    })

    fireEvent.keyDown(viewport, { key: 'z', metaKey: true })
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.id === b.id)?.parentId).toBe(
        state.nodes.find((node) => node.id === b.id)?.parentId,
      )
    })
  })

  it('expands a collapsed drop target and keeps the moved node visible', async () => {
    const { editor } = renderLive()
    await screen.findByText('A1')
    const nodeA = screen.getByText('A').closest('.mm-node') as HTMLElement
    fireEvent.click(within(nodeA).getByTitle(/^折叠/))
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.collapsed).toBe(true)
    })
    expect(screen.queryByText('A1')).toBeNull()

    const state = editor().state as MapState
    const layout = layoutTree(state.nodes)
    const a = state.nodes.find((node) => node.title === 'A')
    const b = state.nodes.find((node) => node.title === 'B')
    const aEntry = a === undefined ? undefined : layout.byId.get(a.id)
    const bEntry = b === undefined ? undefined : layout.byId.get(b.id)
    if (a === undefined || b === undefined || aEntry === undefined || bEntry === undefined) {
      throw new Error('missing nodes for collapse drag')
    }
    const viewport = screen.getByRole('application')
    const source = screen.getByText('B').closest('.mm-node') as HTMLElement
    const from = worldToClient(bEntry.x + 10, bEntry.y + 10)
    const to = worldToClient(aEntry.x + aEntry.width / 2, aEntry.y + aEntry.height / 2)
    fireEvent.pointerDown(source, { button: 0, pointerId: 2, clientX: from.clientX, clientY: from.clientY })
    fireEvent.pointerMove(viewport, { pointerId: 2, clientX: to.clientX, clientY: to.clientY })
    fireEvent.pointerUp(viewport, { pointerId: 2 })
    await waitFor(() => {
      const after = editor().state
      expect(after?.nodes.find((node) => node.id === b.id)?.parentId).toBe(a.id)
      expect(after?.nodes.find((node) => node.id === a.id)?.collapsed).toBe(false)
    })
    expect(await screen.findByText('A1')).toBeTruthy()
    expect(await screen.findByText('B')).toBeTruthy()

    // Move + auto-expand is still one undo gesture.
    fireEvent.keyDown(viewport, { key: 'z', metaKey: true })
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.id === b.id)?.parentId).not.toBe(a.id)
      expect(editor().state?.nodes.find((node) => node.id === a.id)?.collapsed).toBe(true)
    })
  })

  it('moves selection to the nearest visible ancestor when a branch is collapsed', async () => {
    const { editor } = renderLive()
    await screen.findByText('A1')
    fireEvent.click(screen.getByText('A1'))
    const nodeA1 = screen.getByText('A1').closest('.mm-node') as HTMLElement
    await waitFor(() => { expect(nodeA1.getAttribute('data-selected')).toBe('true') })

    const nodeA = screen.getByText('A').closest('.mm-node') as HTMLElement
    fireEvent.click(within(nodeA).getByTitle(/^折叠/))
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.collapsed).toBe(true)
    })
    expect(screen.queryByText('A1')).toBeNull()
    await waitFor(() => { expect(nodeA.getAttribute('data-selected')).toBe('true') })
  })

  it('opens the node menu with Shift+F10, moves focus with arrows, and restores it on Escape', async () => {
    renderLive()
    await screen.findByText('B')
    const application = screen.getByRole('application')
    fireEvent.click(screen.getByText('B'))
    fireEvent.keyDown(application, { key: 'F10', shiftKey: true })
    const menu = await screen.findByRole('menu')
    await waitFor(() => { expect(document.activeElement?.getAttribute('role')).toBe('menuitem') })
    expect(document.activeElement?.textContent).toContain('子节点')

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toContain('同级节点')
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'End' })
    expect(document.activeElement?.textContent).toContain('删除节点')

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull() })
    expect(menu.isConnected).toBe(false)
    expect(document.activeElement).toBe(application)
  })

  it('opens the shortcut guide with ? and closes it with Escape', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    const application = screen.getByRole('application')
    fireEvent.keyDown(application, { key: '?' })
    const dialog = await screen.findByRole('dialog', { name: '快捷键' })
    expect(within(dialog).getByText('Ctrl/⌘ + Z')).toBeTruthy()
    expect(within(dialog).getByText('Ctrl/⌘ + Shift + Z / Ctrl + Y')).toBeTruthy()
    expect(within(dialog).getByText('Alt + Enter')).toBeTruthy()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: '快捷键' })).toBeNull() })
    expect(document.activeElement).toBe(application)
  })

  it('reorders, indents and outdents the selected node with Alt+Arrow', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    const application = screen.getByRole('application')
    const titles = (): string[] => {
      const current = editor().state as MapState
      return childrenOf(current.nodes, rootIdOf(editor())).map((node) => node.title)
    }
    fireEvent.click(screen.getByText('B'))
    fireEvent.keyDown(application, { key: 'ArrowUp', altKey: true })
    await waitFor(() => { expect(titles()).toEqual(['B', 'A']) })
    fireEvent.keyDown(application, { key: 'ArrowDown', altKey: true })
    await waitFor(() => { expect(titles()).toEqual(['A', 'B']) })

    // Indent B under the previous sibling A, then outdent it back after A.
    fireEvent.keyDown(application, { key: 'ArrowRight', altKey: true })
    await waitFor(() => {
      const state = editor().state as MapState
      const b = state.nodes.find((node) => node.title === 'B')
      const a = state.nodes.find((node) => node.title === 'A')
      expect(b?.parentId).toBe(a?.id)
    })
    expect(titles()).toEqual(['A'])
    fireEvent.keyDown(application, { key: 'ArrowLeft', altKey: true })
    await waitFor(() => { expect(titles()).toEqual(['A', 'B']) })

    // At a boundary the chord is still claimed (so Alt+Left does not navigate
    // the browser) but no edit or history entry is produced.
    fireEvent.click(screen.getByText('A'))
    const before = editor().state
    fireEvent.keyDown(application, { key: 'ArrowLeft', altKey: true })
    expect(editor().state).toBe(before)
  })

  it('handles Ctrl/Cmd+S even while the map title field is focused', () => {
    const editor = editorFor(sample())
    const retry = vi.spyOn(editor, 'retry')
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.keyDown(screen.getByRole('application'), { key: 's', metaKey: true })
    expect(retry).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(screen.getByDisplayValue('产品发布计划'), { key: 's', ctrlKey: true })
    expect(retry).toHaveBeenCalledTimes(2)
  })

  it('commits the title and creates a child when Tab is pressed inside the title field', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    fireEvent.doubleClick(screen.getByText('B'))
    const input = screen.getByLabelText('改名') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'B edited' } })
    fireEvent.keyDown(input, { key: 'Tab' })

    await waitFor(() => {
      const state = editor().state as MapState
      const renamed = state.nodes.find((node) => node.title === 'B edited')
      expect(renamed).toBeTruthy()
      if (renamed === undefined) return
      expect(childrenOf(state.nodes, renamed.id)).toHaveLength(1)
    })
    const childInput = screen.getByLabelText('改名') as HTMLInputElement
    expect(childInput.value).toBe('')
    expect(document.activeElement).toBe(childInput)

    // Esc drops the new child and returns selection to its parent, which must
    // still be editable by double-click.
    fireEvent.keyDown(childInput, { key: 'Escape' })
    await waitFor(() => {
      const state = editor().state as MapState
      expect(state.nodes).toHaveLength(4)
      expect(state.nodes.some((node) => node.title === 'B edited')).toBe(true)
    })
    fireEvent.doubleClick(screen.getByText('B edited'))
    expect((screen.getByLabelText('改名') as HTMLInputElement).value).toBe('B edited')
  })

  it('reopens the title editor by double-click and Alt+Enter after finishing an edit', async () => {
    renderLive()
    await screen.findByText('B')
    const application = screen.getByRole('application')

    fireEvent.doubleClick(screen.getByText('B'))
    let input = screen.getByLabelText('改名') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'B again' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => { expect(screen.getByText('B again')).toBeTruthy() })
    expect(document.activeElement).toBe(application)

    fireEvent.doubleClick(screen.getByText('B again'))
    input = screen.getByLabelText('改名') as HTMLInputElement
    expect(input.value).toBe('B again')
    fireEvent.keyDown(input, { key: 'Escape' })
    await waitFor(() => { expect(screen.queryByLabelText('改名')).toBeNull() })

    fireEvent.keyDown(application, { key: 'Enter', altKey: true })
    input = await screen.findByLabelText('改名') as HTMLInputElement
    expect(input.value).toBe('B again')
    // Leaving the field by blur commits and must not lock the node afterwards.
    fireEvent.change(input, { target: { value: 'B third' } })
    fireEvent.blur(input)
    await waitFor(() => { expect(screen.getByText('B third')).toBeTruthy() })
    fireEvent.doubleClick(screen.getByText('B third'))
    expect((screen.getByLabelText('改名') as HTMLInputElement).value).toBe('B third')
  })

  it('keeps Tab and Alt+Enter working when focus has fallen to document.body', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    fireEvent.click(screen.getByText('B'))
    const active = document.activeElement
    if (active instanceof HTMLElement) active.blur()
    expect(document.activeElement).toBe(document.body)

    // The old listener only existed on the viewport; a body-focused keydown
    // never reached it and Tab moved focus instead of adding a child.
    fireEvent.keyDown(document.body, { key: 'Tab' })
    await waitFor(() => {
      const state = editor().state as MapState
      const b = state.nodes.find((node) => node.title === 'B')
      expect(b).toBeTruthy()
      if (b === undefined) return
      expect(childrenOf(state.nodes, b.id)).toHaveLength(1)
    })
    expect(document.activeElement).toBe(screen.getByLabelText('改名'))
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    await waitFor(() => { expect(editor().state?.nodes).toHaveLength(4) })

    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    expect(document.activeElement).toBe(document.body)
    fireEvent.keyDown(document.body, { key: 'Enter', altKey: true })
    const input = await screen.findByLabelText('改名') as HTMLInputElement
    expect(input.value).toBe('B')
  })

  it('uses smaller 5% dock zoom steps and bounded smooth wheel zoom', () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    expect(screen.getByText('100%')).toBeTruthy()

    fireEvent.click(screen.getByLabelText('放大'))
    expect(screen.getByText('105%')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('缩小'))
    expect(screen.getByText('100%')).toBeTruthy()

    const viewport = screen.getByRole('application')
    fireEvent.wheel(viewport, { deltaY: -100, ctrlKey: true })
    expect(screen.getByText('103%')).toBeTruthy()
    fireEvent.wheel(viewport, { deltaY: 100, ctrlKey: true })
    expect(screen.getByText('100%')).toBeTruthy()
  })

  it('captures pointer drags on the node rather than the viewport', async () => {
    renderLive()
    await screen.findByText('B')
    const node = screen.getByText('B').closest('.mm-node') as HTMLElement
    const viewport = screen.getByRole('application')
    const capturedOn: HTMLElement[] = []
    const nodeCapture = vi.fn(function (this: HTMLElement) { capturedOn.push(this) })
    const viewportCapture = vi.fn()
    Object.assign(node, { setPointerCapture: nodeCapture })
    Object.assign(viewport, { setPointerCapture: viewportCapture })
    fireEvent.pointerDown(node, { button: 0, pointerId: 7, clientX: 100, clientY: 100 })
    expect(nodeCapture).toHaveBeenCalledTimes(1)
    expect(capturedOn[0]).toBe(node)
    expect(viewportCapture).not.toHaveBeenCalled()
    fireEvent.pointerUp(viewport, { pointerId: 7 })
  })

  it('does not use F2 for editing; double-click still opens the title editor', async () => {
    renderLive()
    await screen.findByText('B')
    fireEvent.click(screen.getByText('B'))
    fireEvent.keyDown(screen.getByRole('application'), { key: 'F2' })
    expect(screen.queryByLabelText('改名')).toBeNull()
    fireEvent.doubleClick(screen.getByText('B'))
    expect((screen.getByLabelText('改名') as HTMLInputElement).value).toBe('B')
  })

  it('pans the whole map with a plain two-finger wheel scroll and leaves note scrolling alone', () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    const viewport = screen.getByRole('application')
    const world = viewport.querySelector('.mm-viewport__world') as HTMLElement
    expect(screen.getByText('100%')).toBeTruthy()

    fireEvent.wheel(viewport, { deltaX: 30, deltaY: 60 })
    expect(world.style.transform).toContain('translate(10px, -20px)')
    expect(screen.getByText('100%')).toBeTruthy()
    fireEvent.wheel(viewport, { deltaY: -20 })
    expect(world.style.transform).toContain('translate(10px, 0px)')

    fireEvent.click(screen.getByText('Root'))
    fireEvent.click(screen.getByText('详情'))
    const note = screen.getByLabelText('备注')
    const before = world.style.transform
    fireEvent.wheel(note, { deltaY: 80, deltaX: 10 })
    expect(world.style.transform).toBe(before)
  })

  it('uses the root node content as the default map title while it is not customised', async () => {
    const base = sample()
    const source: MapState = {
      ...base,
      title: '未命名导图',
      nodes: base.nodes.map((node) => node.parentId === null ? { ...node, title: '' } : node),
    }
    const { editor } = renderLive(undefined, source)
    await screen.findByText('中心主题')
    expect(screen.getByDisplayValue('未命名导图')).toBeTruthy()

    fireEvent.doubleClick(screen.getByText('中心主题'))
    const input = screen.getByLabelText('改名') as HTMLInputElement
    fireEvent.change(input, { target: { value: '产品规划' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => { expect(editor().state?.title).toBe('产品规划') })
    expect(screen.getByDisplayValue('产品规划')).toBeTruthy()

    // Root title and map title were one gesture; undo restores both.
    fireEvent.keyDown(screen.getByRole('application'), { key: 'z', metaKey: true })
    await waitFor(() => { expect(editor().state?.title).toBe('未命名导图') })
    expect(editor().state?.nodes.find((node) => node.parentId === null)?.title).toBe('')
  })

  it('backfills a default title from a named root, but never overwrites a custom title', async () => {
    const source: MapState = { ...sample(), title: '未命名导图' }
    const first = renderLive(undefined, source)
    await screen.findByText('B')
    await waitFor(() => { expect(first.editor().state?.title).toBe('Root') })
    expect(screen.getByDisplayValue('Root')).toBeTruthy()
    expect(first.editor().canUndo).toBe(false)
    cleanup()

    const custom = renderLive()
    await screen.findByText('B')
    fireEvent.doubleClick(screen.getByText('Root'))
    const input = screen.getByLabelText('改名') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'Root v2' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => { expect(screen.getByText('Root v2')).toBeTruthy() })
    expect(custom.editor().state?.title).toBe('产品发布计划')
    expect(screen.getByDisplayValue('产品发布计划')).toBeTruthy()
  })

  it('shows the floating toolbar only while editing a title and distinguishes structure actions', () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.click(screen.getByText('A'))
    expect(screen.queryByRole('toolbar', { name: '节点编辑栏' })).toBeNull()

    fireEvent.doubleClick(screen.getByText('A'))
    const toolbar = screen.getByRole('toolbar', { name: '节点编辑栏' })
    const child = within(toolbar).getByRole('button', { name: '子节点' })
    const sibling = within(toolbar).getByRole('button', { name: '同级节点' })
    const childSvg = child.querySelector('svg')?.innerHTML ?? ''
    const siblingSvg = sibling.querySelector('svg')?.innerHTML ?? ''
    expect(childSvg).not.toBe(siblingSvg)
    expect(childSvg.match(/<rect/g)?.length ?? 0).toBe(1)
    expect(siblingSvg.match(/<rect/g)?.length ?? 0).toBe(2)

    fireEvent.keyDown(screen.getByLabelText('改名'), { key: 'Escape' })
    expect(screen.queryByRole('toolbar', { name: '节点编辑栏' })).toBeNull()

    fireEvent.doubleClick(screen.getByText('A'))
    expect(screen.getByRole('toolbar', { name: '节点编辑栏' })).toBeTruthy()
    fireEvent.keyDown(screen.getByLabelText('改名'), { key: 'Enter' })
    expect(screen.queryByRole('toolbar', { name: '节点编辑栏' })).toBeNull()
  })

  it('toggles whole-node styles from the editing toolbar with undo', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    fireEvent.doubleClick(screen.getByText('A'))
    const toolbar = screen.getByRole('toolbar', { name: '节点编辑栏' })
    expect(within(toolbar).getByRole('button', { name: '加粗' }).getAttribute('aria-pressed')).toBe('false')

    const bold = within(toolbar).getByRole('button', { name: '加粗' })
    fireEvent.pointerDown(bold)
    fireEvent.click(bold)
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.style).toEqual({ bold: true })
    })
    await waitFor(() => {
      expect(within(toolbar).getByRole('button', { name: '加粗' }).getAttribute('aria-pressed')).toBe('true')
    })
    // Formatting keeps the title edit active so typing can continue.
    expect(screen.getByLabelText('改名')).toBeTruthy()

    fireEvent.keyDown(screen.getByLabelText('改名'), { key: 'Enter' })
    expect(screen.queryByRole('toolbar', { name: '节点编辑栏' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('application'), { key: 'z', metaKey: true })
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.style).toBeUndefined()
    })
  })

  it('commits typed title before applying a style without losing the edit session', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.click(screen.getByText('B'))
    fireEvent.doubleClick(screen.getByText('B'))
    const input = screen.getByLabelText('改名') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: 'B 新标题' } })
    const toolbar = screen.getByRole('toolbar', { name: '节点编辑栏' })
    const bold = within(toolbar).getByRole('button', { name: '加粗' })
    fireEvent.pointerDown(bold)
    fireEvent.click(bold)
    await waitFor(() => {
      const node = editor.state?.nodes.find((entry) => entry.title === 'B 新标题')
      expect(node?.style).toEqual({ bold: true })
    })
    // The textarea stays mounted (not recreated) so typing can continue.
    expect(screen.getByLabelText('改名')).toBeTruthy()
    // This was a committed edit, not a new node: Escape must not roll it back.
    fireEvent.keyDown(screen.getByLabelText('改名'), { key: 'Escape' })
    expect(editor.state?.nodes.find((entry) => entry.title === 'B 新标题')?.style).toEqual({ bold: true })
  })

  it('offers colour, fill, font size, alignment and width menus on the toolbar', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    fireEvent.doubleClick(screen.getByText('A'))
    const toolbar = screen.getByRole('toolbar', { name: '节点编辑栏' })
    const byName = (pattern: RegExp): HTMLElement => within(toolbar).getByRole('button', { name: pattern })

    fireEvent.click(byName(/文字颜色/))
    fireEvent.click(screen.getByRole('menuitemradio', { name: '强调' }))
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.style?.textColor).toBe('accent')
    })

    fireEvent.click(byName(/填充色/))
    fireEvent.click(screen.getByRole('menuitemradio', { name: '蓝色' }))
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.style?.fillColor).toBe('blue')
    })
    await waitFor(() => {
      expect((screen.getByText('A').closest('.mm-node') as HTMLElement).getAttribute('data-fill')).toBe('blue')
    })

    fireEvent.click(byName(/字号/))
    fireEvent.click(screen.getByRole('menuitemradio', { name: '大' }))
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.style?.fontSize).toBe('lg')
    })

    fireEvent.click(byName(/对齐/))
    fireEvent.click(screen.getByRole('menuitemradio', { name: '居中' }))
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.style?.align).toBe('center')
    })

    fireEvent.click(byName(/尺寸/))
    fireEvent.click(screen.getByRole('menuitemradio', { name: '宽度 480px' }))
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.style?.width).toBe(480)
    })

    fireEvent.click(within(toolbar).getByRole('button', { name: '清除格式' }))
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.style).toEqual({ width: 480 })
    })
  })

  it('resizes a node by dragging a handle, commits once, and cancels with Escape', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.click(screen.getByText('A'))
    const state = editor.state
    if (state === null) throw new Error('missing state')
    const aId = state.nodes.find((node) => node.title === 'A')?.id ?? ''
    const origin = layoutTree(state.nodes).byId.get(aId)
    if (origin === undefined) throw new Error('missing layout')

    const nodeA = screen.getByText('A').closest('.mm-node') as HTMLElement
    const widthHandle = within(nodeA).getByLabelText('拖动调整宽度')
    expect(widthHandle.getAttribute('title')).toBeNull()
    fireEvent.pointerDown(widthHandle, { pointerId: 1, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 260, clientY: 100 })
    fireEvent.pointerUp(window, { pointerId: 1 })
    await waitFor(() => {
      expect(editor.state?.nodes.find((node) => node.id === aId)?.style?.width).toBe(Math.min(720, origin.width + 160))
    })
    // One gesture is one undo step.
    fireEvent.keyDown(screen.getByRole('application'), { key: 'z', metaKey: true })
    await waitFor(() => {
      expect(editor.state?.nodes.find((node) => node.id === aId)?.style).toBeUndefined()
    })

    const cornerHandle = within(nodeA).getByLabelText('拖动调整宽度和最小高度')
    expect(cornerHandle.getAttribute('title')).toBeNull()
    fireEvent.pointerDown(cornerHandle, { pointerId: 2, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 100, clientY: 250 })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(editor.state?.nodes.find((node) => node.id === aId)?.style).toBeUndefined()

    fireEvent.pointerDown(cornerHandle, { pointerId: 3, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 100, clientY: 250 })
    fireEvent.pointerUp(window, { pointerId: 3 })
    await waitFor(() => {
      expect(editor.state?.nodes.find((node) => node.id === aId)?.style?.minHeight).toBe(origin.height + 150)
    })
  })

  it('lays nodes out from measured DOM boxes instead of estimated fixed heights', async () => {
    const editor = editorFor(sample())
    const state = editor.state
    if (state === null) throw new Error('missing state')
    const sizes = new Map<string, { width: number; height: number }>()
    sizes.set(state.nodes.find((node) => node.parentId === null)?.id ?? '', { width: 420, height: 300 })
    sizes.set(state.nodes.find((node) => node.title === 'A')?.id ?? '', { width: 300, height: 220 })
    sizes.set(state.nodes.find((node) => node.title === 'A1')?.id ?? '', { width: 240, height: 100 })
    sizes.set(state.nodes.find((node) => node.title === 'B')?.id ?? '', { width: 200, height: 90 })
    const measure = (element: HTMLElement): { width: number; height: number } | null => {
      const size = element.getAttribute('data-node-id')
      return size === null ? null : (sizes.get(size) ?? null)
    }
    render(<Canvas {...canvasProps(editor)} measure={measure} />)
    const a = screen.getByText('A').closest('.mm-node') as HTMLElement
    const root = screen.getByText('Root').closest('.mm-node') as HTMLElement
    await waitFor(() => {
      expect(a.style.left).toBe('484px')
      expect(root.style.top).toBe('11px')
    })
    // Visible nodes no longer get a fixed inline height or a capped fixed width.
    expect(root.style.height).toBe('')
    expect(root.style.width).toBe('max-content')
    expect(a.style.height).toBe('')
  })

  it('shows a note marker instead of a truncated note preview on the node', () => {
    const base = sample()
    const withNote: MapState = {
      ...base,
      nodes: base.nodes.map((node) => (node.title === 'A' ? { ...node, note: '完整备注内容' } : node)),
    }
    const editor = editorFor(withNote)
    render(<Canvas {...canvasProps(editor)} />)
    expect(screen.queryByText('完整备注内容')).toBeNull()
    expect(screen.getByRole('img', { name: '含备注' })).toBeTruthy()
    fireEvent.click(screen.getByText('A'))
    fireEvent.click(screen.getByRole('button', { name: '详情' }))
    expect((screen.getByLabelText('备注') as HTMLTextAreaElement).value).toBe('完整备注内容')
  })

  it('provides a keyboard path into the editing toolbar with F6 and supports formatting shortcuts', async () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    const viewport = screen.getByRole('application')
    viewport.focus()
    fireEvent.keyDown(viewport, { key: 'F6' })
    expect(screen.queryByRole('toolbar', { name: '节点编辑栏' })).toBeNull()
    expect(document.activeElement).toBe(viewport)

    fireEvent.doubleClick(screen.getByText('A'))
    const input = screen.getByLabelText('改名')
    expect(document.activeElement).toBe(input)
    fireEvent.keyDown(input, { key: 'F6' })
    const toolbar = screen.getByRole('toolbar', { name: '节点编辑栏' })
    expect(toolbar.contains(document.activeElement)).toBe(true)
    // F6 moved focus without committing the in-progress title edit.
    expect(screen.getByLabelText('改名')).toBeTruthy()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'F6' })
    expect(document.activeElement).toBe(input)
    expect(screen.getByRole('toolbar', { name: '节点编辑栏' })).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.queryByRole('toolbar', { name: '节点编辑栏' })).toBeNull()

    fireEvent.click(screen.getByText('A'))
    fireEvent.keyDown(viewport, { key: 'b', ctrlKey: true })
    await waitFor(() => {
      expect(editor.state?.nodes.find((node) => node.title === 'A')?.style).toEqual({ bold: true })
    })
  })

  it('disables delete for the root in the floating toolbar', () => {
    const editor = editorFor(sample())
    render(<Canvas {...canvasProps(editor)} />)
    fireEvent.doubleClick(screen.getByText('Root'))
    let toolbar = screen.getByRole('toolbar', { name: '节点编辑栏' })
    expect((within(toolbar).getByRole('button', { name: '删除' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(screen.getByLabelText('改名'), { key: 'Escape' })
    fireEvent.doubleClick(screen.getByText('A'))
    toolbar = screen.getByRole('toolbar', { name: '节点编辑栏' })
    expect((within(toolbar).getByRole('button', { name: '删除' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('does not list any Move to entries in the node context menu', () => {
    renderLive()
    return screen.findByText('A').then(async () => {
      fireEvent.contextMenu(screen.getByText('A').closest('.mm-node') as HTMLElement)
      const menu = await screen.findByRole('menu')
      const labels = within(menu).getAllByRole('menuitem').map(
        (item) => item.querySelector('.mm-menu__label')?.textContent ?? '',
      )
      expect(labels.some((label) => /移动到|Move to/.test(label))).toBe(false)
      expect(labels).toEqual(expect.arrayContaining(['子节点', '同级节点', '改名', '复制为 Markdown']))
    })
  })

  /** Deterministic tidy measurements: short natural lines, root is tallest. */
  const tidyMeasure: TidyNodeMeasure = (_element, node, width) => {
    if (width === null) return node.parentId === null ? 120 : 96
    return node.parentId === null ? 50 : 40
  }

  it('tidies every node, including the root and a collapsed descendant, in one undoable commit', async () => {
    const { editor } = renderLive(undefined, undefined, tidyMeasure)
    await screen.findByText('A1')
    const nodeA = screen.getByText('A').closest('.mm-node') as HTMLElement
    fireEvent.click(within(nodeA).getByTitle(/^折叠/))
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.collapsed).toBe(true)
    })
    expect(screen.queryByText('A1')).toBeNull()

    const before = editor().state as MapState
    fireEvent.click(screen.getByRole('button', { name: '全局整理' }))
    await waitFor(() => {
      const after = editor().state
      expect(after?.nodes.every((node) => node.style?.width === 160 && node.style?.minHeight === 51)).toBe(true)
    })
    const after = editor().state as MapState
    expect(after.nodes).toHaveLength(4)
    for (const node of after.nodes) expect(node.style?.width).toBe(160)
    expect(await screen.findByText(/已统一为 160 × 51/)).toBeTruthy()

    fireEvent.keyDown(screen.getByRole('application'), { key: 'z', metaKey: true })
    await waitFor(() => {
      expect(editor().state?.nodes.every((node) => node.style === undefined)).toBe(true)
      expect(editor().state?.nodes.find((node) => node.title === 'A')?.collapsed).toBe(true)
    })
    expect(editor().state).toEqual(before)
    expect(editor().canRedo).toBe(true)
  })

  it('treats a second tidy with the same size as a no-op and keeps a custom text style', async () => {
    const base = sample()
    const sized = uniformiseNodes(base, 160, 51)
    const styled: MapState = {
      ...sized,
      nodes: sized.nodes.map((node) => (
        node.title === 'A'
          ? { ...node, style: { ...(node.style ?? {}), bold: true, fillColor: 'green' as const } }
          : node
      )),
    }
    const editor = editorFor(styled)
    render(<Canvas {...canvasProps(editor)} measureTidy={tidyMeasure} />)
    fireEvent.click(screen.getByRole('button', { name: '全局整理' }))
    await screen.findByText('节点尺寸已统一')
    expect(editor.canUndo).toBe(false)
    expect(editor.state?.nodes.find((node) => node.title === 'A')?.style).toEqual({
      bold: true,
      fillColor: 'green',
      width: 160,
      minHeight: 51,
    })
  })

  it('leaves the map untouched and reports failure when tidy cannot measure a node', async () => {
    const { editor } = renderLive(undefined, undefined, () => null)
    await screen.findByText('B')
    const before = editor().state
    fireEvent.click(screen.getByRole('button', { name: '全局整理' }))
    await screen.findByText('无法测量节点尺寸，请稍后重试')
    expect(editor().state).toBe(before)
    expect(editor().canUndo).toBe(false)
  })

  it('requires 4px of pointer travel before starting a drag preview', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    const state = editor().state as MapState
    const b = state.nodes.find((node) => node.title === 'B')
    const entry = b === undefined ? undefined : layoutTree(state.nodes).byId.get(b.id)
    if (b === undefined || entry === undefined) throw new Error('missing B')
    const viewport = screen.getByRole('application')
    const source = screen.getByText('B').closest('.mm-node') as HTMLElement
    const from = worldToClient(entry.x + 10, entry.y + 10)
    fireEvent.pointerDown(source, { button: 0, pointerId: 11, clientX: from.clientX, clientY: from.clientY })
    fireEvent.pointerMove(viewport, { pointerId: 11, clientX: from.clientX + 2, clientY: from.clientY + 2 })
    expect(document.querySelector('.mm-drag-ghost')).toBeNull()
    expect(viewport.getAttribute('data-dragging')).toBeNull()
    fireEvent.pointerUp(viewport, { pointerId: 11 })
    expect(editor().state).toBe(state)
    expect(editor().canUndo).toBe(false)
  })

  it('shows a ghost, source placeholder and landing slot while dragging without committing', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    const state = editor().state as MapState
    const layout = layoutTree(state.nodes)
    const a = state.nodes.find((node) => node.title === 'A')
    const b = state.nodes.find((node) => node.title === 'B')
    const aEntry = a === undefined ? undefined : layout.byId.get(a.id)
    const bEntry = b === undefined ? undefined : layout.byId.get(b.id)
    if (a === undefined || b === undefined || aEntry === undefined || bEntry === undefined) {
      throw new Error('missing sample nodes')
    }
    const viewport = screen.getByRole('application')
    const source = screen.getByText('B').closest('.mm-node') as HTMLElement
    const from = worldToClient(bEntry.x + 10, bEntry.y + 10)
    const to = worldToClient(aEntry.x + aEntry.width / 2, aEntry.y + aEntry.height / 2)
    fireEvent.pointerDown(source, { button: 0, pointerId: 21, clientX: from.clientX, clientY: from.clientY })
    fireEvent.pointerMove(viewport, { pointerId: 21, clientX: to.clientX, clientY: to.clientY })

    await waitFor(() => { expect(document.querySelector('.mm-drag-ghost')).not.toBeNull() })
    expect(viewport.getAttribute('data-dragging')).toBe('true')
    expect(viewport.getAttribute('data-drag-motion')).toBe('true')
    // The original DOM element stays mounted as the source placeholder, so
    // pointer capture is not lost when the preview reflows everything else.
    expect(document.querySelector('.mm-node[data-drag-role="source"]')).toBe(source)
    expect(document.querySelector('.mm-drag-slot')).not.toBeNull()
    expect(screen.getByText('放到「A」下')).toBeTruthy()
    expect(screen.getByText('A').closest('.mm-node')?.getAttribute('data-drop-state')).toBe('child')
    // Preview is pure render state: no document mutation, history or autosave.
    expect(editor().state).toBe(state)
    expect(editor().canUndo).toBe(false)

    fireEvent.pointerUp(viewport, { pointerId: 21 })
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.id === b.id)?.parentId).toBe(a.id)
    })
    expect(document.querySelector('.mm-drag-ghost')).toBeNull()
    expect(document.querySelector('.mm-drag-slot')).toBeNull()
    expect(editor().canUndo).toBe(true)
    expect(editor().state?.nodes.filter((node) => node.id === b.id)).toHaveLength(1)

    fireEvent.keyDown(viewport, { key: 'z', metaKey: true })
    await waitFor(() => {
      expect(editor().state?.nodes.find((node) => node.id === b.id)?.parentId).toBe(state.nodes.find((node) => node.id === b.id)?.parentId)
    })
    expect(editor().canUndo).toBe(false)
  })

  it('previews and commits a sibling reorder when dropped on the top edge', async () => {
    const { editor } = renderLive()
    await screen.findByText('B')
    const state = editor().state as MapState
    const layout = layoutTree(state.nodes)
    const a = state.nodes.find((node) => node.title === 'A')
    const b = state.nodes.find((node) => node.title === 'B')
    const aEntry = a === undefined ? undefined : layout.byId.get(a.id)
    const bEntry = b === undefined ? undefined : layout.byId.get(b.id)
    if (a === undefined || b === undefined || aEntry === undefined || bEntry === undefined) {
      throw new Error('missing sample nodes')
    }
    const viewport = screen.getByRole('application')
    const source = screen.getByText('B').closest('.mm-node') as HTMLElement
    const from = worldToClient(bEntry.x + 10, bEntry.y + 10)
    const to = worldToClient(aEntry.x + 10, aEntry.y + aEntry.height * 0.1)
    fireEvent.pointerDown(source, { button: 0, pointerId: 22, clientX: from.clientX, clientY: from.clientY })
    fireEvent.pointerMove(viewport, { pointerId: 22, clientX: to.clientX, clientY: to.clientY })
    await waitFor(() => { expect(document.querySelector('.mm-drag-slot')).not.toBeNull() })
    expect(screen.getByText('插到「A」之前')).toBeTruthy()
    expect(screen.getByText('A').closest('.mm-node')?.getAttribute('data-drop-state')).toBe('before')
    fireEvent.pointerUp(viewport, { pointerId: 22 })
    await waitFor(() => {
      const root = rootIdOf(editor())
      expect(childrenOf(editor().state?.nodes ?? [], root).map((node) => node.title)).toEqual(['B', 'A'])
    })
    expect(editor().canUndo).toBe(true)
    fireEvent.keyDown(viewport, { key: 'z', metaKey: true })
    await waitFor(() => {
      const root = rootIdOf(editor())
      expect(childrenOf(editor().state?.nodes ?? [], root).map((node) => node.title)).toEqual(['A', 'B'])
    })
    expect(editor().canUndo).toBe(false)
  })

  it('previews expanding a collapsed target, cancels cleanly, then commits expand+move as one undo step', async () => {
    const initial = sample()
    const aId = initial.nodes.find((node) => node.title === 'A')?.id ?? ''
    const bId = initial.nodes.find((node) => node.title === 'B')?.id ?? ''
    const { editor } = renderLive(undefined, toggleCollapsed(initial, aId))
    await screen.findByText('B')
    expect(screen.queryByText('A1')).toBeNull()
    const before = editor().state as MapState
    const viewport = screen.getByRole('application')
    const dragBIntoA = async (pointerId: number): Promise<void> => {
      const current = editor().state as MapState
      const layout = layoutTree(current.nodes)
      const aEntry = layout.byId.get(aId)
      const bEntry = layout.byId.get(bId)
      if (aEntry === undefined || bEntry === undefined) throw new Error('missing layout')
      const source = document.querySelector(`.mm-node[data-node-id="${bId}"]`) as HTMLElement
      const from = worldToClient(bEntry.x + 10, bEntry.y + 10)
      const to = worldToClient(aEntry.x + aEntry.width / 2, aEntry.y + aEntry.height / 2)
      fireEvent.pointerDown(source, { button: 0, pointerId, clientX: from.clientX, clientY: from.clientY })
      fireEvent.pointerMove(viewport, { pointerId, clientX: to.clientX, clientY: to.clientY })
      await waitFor(() => { expect(document.querySelector('.mm-drag-slot')).not.toBeNull() })
    }

    await dragBIntoA(31)
    // The preview opens A's branch so the user sees what the drop will reveal.
    expect(screen.getByText('A1')).toBeTruthy()
    expect(editor().state).toBe(before)
    expect(editor().state?.nodes.find((node) => node.id === aId)?.collapsed).toBe(true)
    fireEvent.keyDown(viewport, { key: 'Escape' })
    await waitFor(() => { expect(document.querySelector('.mm-drag-ghost')).toBeNull() })
    expect(screen.queryByText('A1')).toBeNull()
    expect(editor().state).toBe(before)
    expect(editor().canUndo).toBe(false)

    await dragBIntoA(32)
    fireEvent.pointerUp(viewport, { pointerId: 32 })
    await waitFor(() => {
      const after = editor().state
      expect(after?.nodes.find((node) => node.id === aId)?.collapsed).toBe(false)
      expect(after?.nodes.find((node) => node.id === bId)?.parentId).toBe(aId)
    })
    fireEvent.keyDown(viewport, { key: 'z', metaKey: true })
    await waitFor(() => {
      const after = editor().state
      expect(after?.nodes.find((node) => node.id === aId)?.collapsed).toBe(true)
      expect(after?.nodes.find((node) => node.id === bId)?.parentId).not.toBe(aId)
    })
  })

  it('does not drag the root and refuses to preview dropping into its own descendant', async () => {
    const { editor } = renderLive()
    await screen.findByText('A1')
    const state = editor().state as MapState
    const layout = layoutTree(state.nodes)
    const root = state.nodes.find((node) => node.parentId === null)
    const a = state.nodes.find((node) => node.title === 'A')
    const a1 = state.nodes.find((node) => node.title === 'A1')
    if (root === undefined || a === undefined || a1 === undefined) throw new Error('missing sample nodes')
    const rootEntry = layout.byId.get(root.id)
    const aEntry = layout.byId.get(a.id)
    const a1Entry = layout.byId.get(a1.id)
    if (rootEntry === undefined || aEntry === undefined || a1Entry === undefined) throw new Error('missing layout')
    const viewport = screen.getByRole('application')

    const rootEl = screen.getByText('Root').closest('.mm-node') as HTMLElement
    const rootFrom = worldToClient(rootEntry.x + 10, rootEntry.y + 10)
    const aTo = worldToClient(aEntry.x + 10, aEntry.y + 10)
    fireEvent.pointerDown(rootEl, { button: 0, pointerId: 41, clientX: rootFrom.clientX, clientY: rootFrom.clientY })
    fireEvent.pointerMove(viewport, { pointerId: 41, clientX: aTo.clientX, clientY: aTo.clientY })
    expect(document.querySelector('.mm-drag-ghost')).toBeNull()
    expect(viewport.getAttribute('data-dragging')).toBeNull()
    fireEvent.pointerUp(viewport, { pointerId: 41 })
    expect(editor().state).toBe(state)

    const aEl = document.querySelector(`.mm-node[data-node-id="${a.id}"]`) as HTMLElement
    const aFrom = worldToClient(aEntry.x + 10, aEntry.y + 10)
    const a1To = worldToClient(a1Entry.x + a1Entry.width / 2, a1Entry.y + a1Entry.height / 2)
    fireEvent.pointerDown(aEl, { button: 0, pointerId: 42, clientX: aFrom.clientX, clientY: aFrom.clientY })
    fireEvent.pointerMove(viewport, { pointerId: 42, clientX: a1To.clientX, clientY: a1To.clientY })
    await waitFor(() => { expect(document.querySelector('.mm-drag-ghost')).not.toBeNull() })
    expect(document.querySelector('.mm-drag-slot')).toBeNull()
    expect(screen.getByText('不能放到自己的子节点里')).toBeTruthy()
    expect(document.querySelector('.mm-node[data-drop-state]')).toBeNull()
    fireEvent.pointerUp(viewport, { pointerId: 42 })
    expect(editor().state).toBe(state)
    expect(editor().canUndo).toBe(false)
  })
})
