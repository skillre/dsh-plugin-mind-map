/**
 * Component tests for the two panels.
 *
 * These render the real components against a stub API, which is what catches the
 * defects that type-checking cannot: a control wired to nothing, a list that
 * never leaves its loading state, a save indicator that lies.
 */

import { describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { LibraryPanel } from '../src/client/library.js'
import type { ClientApi } from '../src/client/api.js'
import { zh } from '../src/client/text.js'
import type { MindMap, MindMapSummary } from '../src/types.js'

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

/** Live tab info the framework would hand the body. */
const tabInfo = {
  sidebar: { expanded: true, fullscreen: false },
  panel: { id: 'p1', isFloating: false },
  tab: {
    id: 't1',
    kind: 'mind-map',
    visible: true,
    signal: new AbortController().signal,
    navigation: { address: '', params: null, revision: 0 },
    actions: { close: () => {} },
  },
}

/** One summary row. */
function summary(overrides: Partial<MindMapSummary> = {}): MindMapSummary {
  return {
    id: 'map-1',
    title: '产品发布计划',
    nodeCount: 9,
    archived: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  }
}

/** An API stub whose list result the test controls. */
function apiWith(maps: readonly MindMapSummary[]): ClientApi {
  return {
    list: vi.fn(async () => ({ maps })),
    workspace: vi.fn(async () => ({ workspaceId: 'ws-a', maps })),
    load: vi.fn(async () => ({ id: 'map-1', workspaceId: 'ws-a', title: 'x', nodes: [], createdAt: '', updatedAt: '', archived: false } as MindMap)),
    create: vi.fn(async () => ({ id: 'new', workspaceId: 'ws-a', title: 'x', nodes: [], createdAt: '', updatedAt: '', archived: false } as MindMap)),
    save: vi.fn(async () => ({ id: 'map-1', workspaceId: 'ws-a', title: 'x', nodes: [], createdAt: '', updatedAt: '', archived: false } as MindMap)),
    rename: vi.fn(async () => ({ id: 'map-1', workspaceId: 'ws-a', title: 'x', nodes: [], createdAt: '', updatedAt: '', archived: false } as MindMap)),
    archive: vi.fn(async () => ({ id: 'map-1', workspaceId: 'ws-a', title: 'x', nodes: [], createdAt: '', updatedAt: '', archived: true } as MindMap)),
    remove: vi.fn(async () => ({ removed: 'map-1' })),
    reply: vi.fn(async () => ({ markdown: '', title: null, seq: null, cwd: null })),
  }
}

/**
 * Props the library needs; the tab hook is never called by these tests.
 *
 * `null` means "no workspace claims this session", which is a distinct case
 * from the default of a resolved workspace — an explicit `undefined` would
 * silently take the default parameter instead.
 */
function libraryProps(api: ClientApi, workspaceId: string | null = 'ws-a') {
  return {
    api,
    locale,
    t,
    context: { workspaceId: workspaceId ?? undefined, sessionId: 's-1' },
    useTabInfo: (() => tabInfo) as never,
    selectPanel: vi.fn(),
  }
}

describe('the library panel', () => {
  it('lists the maps the Host returned', async () => {
    render(<LibraryPanel {...libraryProps(apiWith([summary()]))} />)
    expect(await screen.findByText('产品发布计划')).toBeTruthy()
    expect(screen.getByText(/9 个节点/)).toBeTruthy()
  })

  it('offers New and Paste when the workspace has no maps', async () => {
    render(<LibraryPanel {...libraryProps(apiWith([]))} />)
    expect(await screen.findByText('从第一张导图开始')).toBeTruthy()
    // One pair of actions only: the empty state replaces the toolbar, so the
    // same two buttons are not repeated above and inside it.
    expect(screen.getAllByText('新建导图')).toHaveLength(1)
    expect(screen.getAllByText('粘贴大纲')).toHaveLength(1)
  })

  it('filters by name', async () => {
    const api = apiWith([summary(), summary({ id: 'map-2', title: '竞品调研' })])
    render(<LibraryPanel {...libraryProps(api)} />)
    await screen.findByText('产品发布计划')
    fireEvent.change(screen.getByPlaceholderText('按名称搜索'), { target: { value: '竞品' } })
    await waitFor(() => {
      expect(screen.queryByText('产品发布计划')).toBeNull()
      expect(screen.getByText('竞品调研')).toBeTruthy()
    })
  })

  it('clears a search that matched nothing without losing the list', async () => {
    const api = apiWith([summary()])
    render(<LibraryPanel {...libraryProps(api)} />)
    await screen.findByText('产品发布计划')
    fireEvent.change(screen.getByPlaceholderText('按名称搜索'), { target: { value: '没有这个' } })
    expect(await screen.findByText('没有名称匹配的导图。')).toBeTruthy()
    fireEvent.click(screen.getByText('清除搜索'))
    expect(await screen.findByText('产品发布计划')).toBeTruthy()
  })

  it('re-reads the list when the tab becomes visible again', async () => {
    // The body stays mounted while the canvas owns the main panel. A title
    // edited there must show up when the user comes back to the library.
    const api = apiWith([summary()])
    const props = libraryProps(api)
    const view = (visible: boolean) => (
      <LibraryPanel
        {...props}
        useTabInfo={(() => ({ ...tabInfo, tab: { ...tabInfo.tab, visible } })) as never}
      />
    )
    const { rerender } = render(view(true))
    await screen.findByText('产品发布计划')
    const calls = (api.list as unknown as ReturnType<typeof vi.fn>).mock.calls.length
    rerender(view(false))
    rerender(view(true))
    await waitFor(() => {
      expect((api.list as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(calls)
    })
  })

  it('re-reads the list when the editor announces a save', async () => {
    let maps: MindMapSummary[] = [summary()]
    const api = apiWith(maps)
    api.list = vi.fn(async () => ({ maps }))
    render(<LibraryPanel {...libraryProps(api)} />)
    await screen.findByText('产品发布计划')
    maps = [summary({ title: '改名后的导图' })]
    act(() => { window.dispatchEvent(new Event('mind-map:maps-changed')) })
    expect(await screen.findByText('改名后的导图')).toBeTruthy()
  })

  it('reports a load failure with a retry', async () => {
    const api = apiWith([])
    api.list = vi.fn(async () => { throw new Error('boom') })
    render(<LibraryPanel {...libraryProps(api)} />)
    expect(await screen.findByText(/导图库加载失败：boom/)).toBeTruthy()
    expect(screen.getByText('重试')).toBeTruthy()
  })

  it('asks for a session when no workspace claims it', async () => {
    render(<LibraryPanel {...libraryProps(apiWith([]), null)} />)
    expect(await screen.findByText('先打开一个工作区的会话，再查看它的导图。')).toBeTruthy()
  })

  it('hides archived maps until the toggle is used', async () => {
    const api = apiWith([summary(), summary({ id: 'map-old', title: '旧导图', archived: true })])
    render(<LibraryPanel {...libraryProps(api)} />)
    await screen.findByText('产品发布计划')
    expect(screen.queryByText('旧导图')).toBeNull()
    fireEvent.click(screen.getByText(/显示已归档/))
    expect(await screen.findByText('旧导图')).toBeTruthy()
  })

  it('creates a blank map and hands it to the canvas', async () => {
    const api = apiWith([])
    const props = libraryProps(api)
    render(<LibraryPanel {...props} />)
    await screen.findByText('从第一张导图开始')
    fireEvent.click(screen.getByText('新建导图'))
    await waitFor(() => { expect(api.create).toHaveBeenCalled() })
    // The panel selects the canvas panel, which is the navigation contract.
    await waitFor(() => { expect(props.selectPanel).toHaveBeenCalled() })
  })
})
