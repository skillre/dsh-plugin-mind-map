/**
 * Registration-path tests.
 *
 * The panel tests render components directly, which is why they could not see
 * the defect that shipped in 0.1.0: the tab body read `props.hooks.tabInfo`
 * while its registration supplied no `inject` factory, so the slot runtime
 * passed no `hooks` at all and the pane rendered blank. These tests call
 * `apply` with a stub client context and render whatever the registration
 * hands the component, so a missing business face fails here instead.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { apply } from '../src/client/index.js'
import type { ClientContext } from '../src/client/contracts.js'

afterEach(() => { cleanup() })

/** One map row the stub Host returns. */
const MAPS = [{
  id: 'm1',
  title: '产品发布计划',
  nodeCount: 3,
  archived: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
}]

/** A locale stub that serves the shipped Chinese dictionary. */
function makeLocale(): { register: (ns: string, dicts: Record<string, Record<string, string>>) => () => void, bind: (ns: string) => (key: string, params?: Record<string, string | number>) => string, getSnapshot: () => unknown, subscribe: () => () => void } {
  const dict: Record<string, string> = {}
  return {
    register: (_ns, dicts) => { Object.assign(dict, dicts.zh ?? {}); return () => {} },
    bind: () => (key, params) => {
      const template = dict[key] ?? key
      return params === undefined
        ? template
        : template.replace(/\{(\w+)\}/g, (match, name: string) => (params[name] === undefined ? match : String(params[name])))
    },
    getSnapshot: () => ({ active: 'zh', locales: [{ id: 'zh' }], revision: 0 }),
    subscribe: () => () => {},
  }
}

/** What one registration handed the runtime. */
interface Captured {
  readonly slot: string
  readonly options: Record<string, unknown>
  readonly component: (props: Record<string, unknown>) => unknown
}

/**
 * Build a client context that records every registration.
 *
 * @returns the context and the captured registrations.
 */
function makeContext(overrides: {
  readonly selectPanel?: (panelId: string | null) => void
  readonly openTab?: (kind: string) => void
} = {}): { ctx: ClientContext, captured: Captured[], tabTypes: Record<string, unknown>[] } {
  const captured: Captured[] = []
  const tabTypes: Record<string, unknown>[] = []
  const ctx = {
    slots: {
      inject: (slot: string, callback: () => unknown) => { callback(); return () => {} },
      register: (options: Record<string, unknown>, component: (props: Record<string, unknown>) => unknown) => {
        captured.push({ slot: String(options.name), options, component })
        return () => {}
      },
    },
    locale: makeLocale(),
    connection: {
      rpc: {
        call: async (_channel: string, _endpoint: string, payload: { action?: string }) => {
          if (payload.action === 'list' || payload.action === 'workspace') {
            return { ok: true, value: { workspaceId: 'ws-a', maps: MAPS } }
          }
          return { ok: true, value: {} }
        },
      },
    },
    layout: { selectPanel: overrides.selectPanel ?? (() => {}), beginNavigation: () => new AbortController().signal },
    sidebarRightTabs: { register: (definition: Record<string, unknown>) => { tabTypes.push(definition); return () => {} } },
    sidebarRight: { openTab: overrides.openTab ?? (() => {}), isExpanded: () => true, toggleExpanded: () => {} },
    effect: (callback: () => unknown) => { const dispose = callback(); return typeof dispose === 'function' ? dispose : () => {} },
  } as unknown as ClientContext
  return { ctx, captured, tabTypes }
}

/** The standard props the framework shares with a session-scoped body. */
function standardProps(sessionId = 's1'): Record<string, unknown> {
  return {
    sessionId,
    useWorkspaces: (selector: (state: { items: { workspaceId: string, sessionIds: string[] }[] }) => string | undefined) =>
      selector({ items: [{ workspaceId: 'ws-a', sessionIds: ['s1'] }] }),
    useSession: () => ({}),
    useProjection: () => undefined,
    useAccess: () => true,
    useRemoteAccess: () => true,
  }
}

/** The tab-info hook the runtime would build for this tab. */
function tabInfo(): unknown {
  return {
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
}

describe('client registration', () => {
  it('registers the tab type, the library body, the canvas and the reply action', () => {
    const { ctx, captured, tabTypes } = makeContext()
    apply(ctx)
    expect(tabTypes.map((definition) => definition.id)).toContain('@skillre/dsh-plugin-mind-map')
    expect(captured.map((entry) => entry.slot)).toEqual(
      expect.arrayContaining(['sidebar.right.pane.tab', 'main', 'conversation.chat.assistant-actions']),
    )
  })

  it('supplies an inject factory for every registration', () => {
    // The defect in 0.1.0 was exactly this: a body that reads props the
    // registration never provides. A registration without `inject` gives the
    // component no business face, so every one of ours must declare it.
    const { ctx, captured } = makeContext()
    apply(ctx)
    for (const entry of captured) {
      expect(typeof entry.options.inject, `${entry.slot} must declare inject`).toBe('function')
    }
  })

  it('renders the library from what the registration supplies', async () => {
    const { ctx, captured } = makeContext()
    apply(ctx)
    const body = captured.find((entry) => entry.slot === 'sidebar.right.pane.tab')
    if (body === undefined) throw new Error('no tab body registration')

    // Compose props the way the runtime does: the standard shares, the inject
    // result, and the hook context the declaration provides.
    const inject = body.options.inject as (sessionId: string) => Record<string, unknown>
    const props = {
      ...standardProps(),
      ...inject('s1'),
      // The slot runtime evaluates the factory and hands the body the hook
      // itself; `tabInfo` here is that hook (a function returning the info).
      hooks: { tabInfo },
    }
    const Component = body.component as unknown as (input: typeof props) => JSX.Element
    render(<Component {...props} />)

    // A blank pane is the reported symptom, so the assertion is that real
    // content arrives rather than that nothing threw.
    expect(await screen.findByText('思维导图')).toBeTruthy()
    await waitFor(() => { expect(screen.getByText('产品发布计划')).toBeTruthy() })
  })

  it('renders the library even when the tab hook is unavailable', async () => {
    // Defensive: the library does not depend on tab info, so a registration
    // whose hook context is missing must still paint instead of blanking.
    const { ctx, captured } = makeContext()
    apply(ctx)
    const body = captured.find((entry) => entry.slot === 'sidebar.right.pane.tab')
    if (body === undefined) throw new Error('no tab body registration')
    const inject = body.options.inject as (sessionId: string) => Record<string, unknown>
    const props = { ...standardProps(), ...inject('s1') }
    const Component = body.component as unknown as (input: typeof props) => JSX.Element
    render(<Component {...props} />)
    expect(await screen.findByText('思维导图')).toBeTruthy()
  })

  it('renders the canvas panel from what its registration supplies', async () => {
    const { ctx, captured } = makeContext()
    apply(ctx)
    const main = captured.find((entry) => entry.slot === 'main')
    if (main === undefined) throw new Error('no main registration')
    const inject = main.options.inject as () => Record<string, unknown>
    const Component = main.component as unknown as (input: Record<string, unknown>) => JSX.Element
    render(<Component {...inject()} />)
    // The canvas without a request shows its own empty state, never a crash.
    expect(await screen.findByText('这张导图已不存在。')).toBeTruthy()
  })

  it('returns to the conversation before opening the library tab', async () => {
    // A selected main panel unmounts the Session surface; sidebarRight.openTab
    // throws in that state (`no session surface is mounted`). The breadcrumb
    // must clear the main panel first and only then reopen the tab.
    const calls: string[] = []
    const { ctx, captured } = makeContext({
      selectPanel: (panelId) => { calls.push(`select:${String(panelId)}`) },
      openTab: (kind) => { calls.push(`open:${kind}`) },
    })
    apply(ctx)
    const main = captured.find((entry) => entry.slot === 'main')
    if (main === undefined) throw new Error('no main registration')
    const inject = main.options.inject as () => Record<string, unknown>
    const Component = main.component as unknown as (input: Record<string, unknown>) => JSX.Element
    render(<Component {...inject()} />)
    fireEvent.click(screen.getByLabelText('返回导图库'))
    await waitFor(() => { expect(calls).toContain('open:mind-map') })
    expect(calls[0]).toBe('select:null')
    expect(calls.indexOf('select:null')).toBeLessThan(calls.indexOf('open:mind-map'))
  })

  it('renders the reply action with the message it was given', async () => {
    const { ctx, captured } = makeContext()
    apply(ctx)
    const action = captured.find((entry) => entry.slot === 'conversation.chat.assistant-actions')
    if (action === undefined) throw new Error('no reply action registration')
    const inject = action.options.inject as (sessionId: string) => Record<string, unknown>
    const props = { ...standardProps(), ...inject('s1'), messageId: 'msg-1' }
    const Component = action.component as unknown as (input: typeof props) => JSX.Element
    render(<Component {...props} />)
    expect(await screen.findByText('转为导图')).toBeTruthy()
  })
})
