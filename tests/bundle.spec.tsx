/**
 * Tests of the shipped bundle, not of the sources.
 *
 * The right-sidebar pane shipped blank in 0.1.0 through 0.1.3 while every
 * source-level test passed, because the defect lived in the build: esbuild was
 * configured with the CLASSIC JSX transform, which emits `React.createElement`
 * and expects a `React` binding in scope. The sources use the automatic runtime
 * and never import React, and the browser module table has no global `React`, so
 * the bundle threw `ReferenceError: React is not defined` on its first render.
 * The slot error boundary caught it and painted an empty div — the blank panel.
 *
 * Why the existing tests could not see it, and why this file can:
 *
 * - `registration.spec.tsx` and `library.spec.tsx` import the TSX sources, which
 *   vitest compiles with the AUTOMATIC runtime, so the classic transform never
 *   runs there;
 * - a hand-run verification script that declared `const React` in the same module
 *   scope was rescued by `eval`'s scope chain and reported a false success.
 *
 * This file therefore loads the built artifact the way the shell does — inside a
 * fresh function scope with nothing but `window` and a module table — and asserts
 * it renders. Nothing here can accidentally supply a global the browser lacks.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'

afterEach(() => { cleanup() })

const require = createRequire(import.meta.url)
const root = join(import.meta.dirname, '..')

/** One module-table entry the shell would hand the bundle. */
const TABLE: Record<string, unknown> = {
  react: require('react'),
  'react/jsx-runtime': require('react/jsx-runtime'),
  'react-dom': require('react-dom'),
  'react-dom/client': require('react-dom/client'),
}

/** What one registration handed the stub runtime. */
interface Captured {
  readonly slot: string
  readonly options: Record<string, unknown>
  readonly component: (props: Record<string, unknown>) => unknown
}

/** One call the bundle made through the Connection RPC face. */
interface CapturedCall {
  readonly channel: string
  readonly endpoint: string
}

/**
 * Load the built bundle exactly as `window.__ModuleLoader__` would.
 *
 * The envelope calls `window.__ModuleLoader__.load({ id, factory })`; the
 * factory receives the browser module table as `require`. Running it inside
 * `new Function` is what keeps the caller's scope — and any `React` a test file
 * might import — out of reach.
 *
 * @returns the module's exports.
 */
function loadBundle(): { apply: (ctx: unknown) => void, inject: readonly string[] } {
  const source = readFileSync(join(root, 'lib', 'client.js'), 'utf8')
  let registration: { id: string, factory: (require: (id: string) => unknown) => unknown } | undefined
  const host = { load: (input: typeof registration): void => { registration = input } }
  // `new Function` rather than eval: a direct eval would see this module's scope.
  const run = new Function('window', source) as (input: unknown) => void
  run({ __ModuleLoader__: host })
  if (registration === undefined) throw new Error('the bundle never registered with the module loader')
  expect(registration.id).toBe('@skillre/dsh-plugin-mind-map')
  return registration.factory((id: string) => {
    if (!(id in TABLE)) throw new Error(`the browser module table has no "${id}"`)
    return TABLE[id]
  }) as { apply: (ctx: unknown) => void, inject: readonly string[] }
}

/**
 * Apply the bundle to a stub Client context, capturing what it registers.
 *
 * @returns the registrations the bundle made.
 */
function registrations(): { captured: Captured[]; calls: CapturedCall[] } {
  const captured: Captured[] = []
  const calls: CapturedCall[] = []
  const dictionary: Record<string, string> = {}
  const module = loadBundle()
  module.apply({
    slots: {
      inject: (_slot: string, callback: () => unknown) => { callback(); return () => {} },
      register: (options: Record<string, unknown>, component: Captured['component']) => {
        captured.push({ slot: String(options.name), options, component })
        return () => {}
      },
    },
    locale: {
      register: (_ns: string, locales: Record<string, Record<string, string>>) => {
        Object.assign(dictionary, locales.zh ?? {})
        return () => {}
      },
      bind: () => (key: string) => dictionary[key] ?? key,
      getSnapshot: () => ({ active: 'zh', locales: [{ id: 'zh' }], revision: 0 }),
      subscribe: () => () => {},
    },
    connection: {
      rpc: {
        call: async (channel: string, endpoint: string) => {
          calls.push({ channel, endpoint })
          return { ok: true, value: { workspaceId: 'ws-a', maps: [] } }
        },
      },
    },
    layout: { selectPanel: () => {}, beginNavigation: () => new AbortController().signal },
    sidebarRightTabs: { register: () => () => {} },
    sidebarRight: { openTab: () => {}, isExpanded: () => true, toggleExpanded: () => {} },
    effect: (callback: () => unknown) => {
      const dispose = callback()
      return typeof dispose === 'function' ? dispose : () => {}
    },
  })
  return { captured, calls }
}

/** The standard props the framework shares with a session-scoped body. */
function standardProps(): Record<string, unknown> {
  return {
    sessionId: 's1',
    useWorkspaces: (selector: (state: unknown) => unknown) =>
      selector({ items: [{ workspaceId: 'ws-a', sessionIds: ['s1'] }] }),
  }
}

describe('the shipped bundle', () => {
  it('declares the services the shell must provide', () => {
    const module = loadBundle()
    expect(module.inject).toEqual(
      expect.arrayContaining(['slots', 'locale', 'connection']),
    )
  })

  it('never calls React.createElement, which needs a global the browser lacks', () => {
    // The guard in build-client.mjs fails the build for the same reason; this
    // asserts it on the artifact, so a regression cannot ship even if the build
    // guard is edited away.
    const source = readFileSync(join(root, 'lib', 'client.js'), 'utf8')
    expect(source).not.toMatch(/\bReact\.createElement\b/)
  })

  it('registers the three seats the plugin contributes to', () => {
    const { captured } = registrations()
    expect(captured.map((entry) => entry.slot)).toEqual(
      expect.arrayContaining(['sidebar.right.pane.tab', 'main', 'conversation.chat.assistant-actions']),
    )
  })

  it('renders the right-sidebar library instead of blanking', async () => {
    // The reported symptom, at the layer it happened: rendering the registered
    // component the way React does. In 0.1.0-0.1.3 this threw
    // `ReferenceError: React is not defined` before any DOM existed, and the
    // slot error boundary turned that into an empty div.
    const { captured, calls } = registrations()
    const body = captured.find((entry) => entry.slot === 'sidebar.right.pane.tab')
    if (body === undefined) throw new Error('no tab body registration')
    const inject = body.options.inject as (sessionId: string) => Record<string, unknown>
    const props = { ...standardProps(), ...inject('s1') }
    const Component = body.component as unknown as (input: typeof props) => React.JSX.Element

    // A throw is the defect; a render with no visible heading is the same defect
    // one layer later, so both are asserted.
    render(<Component {...props} />)
    // `waitFor` also settles the panel's list fetch, so the assertion runs after
    // the load effect rather than inside its act() warning.
    await waitFor(() => { expect(screen.getByText('思维导图')).toBeTruthy() })
    await waitFor(() => { expect(calls.length).toBeGreaterThan(0) })
    // The first fetch is the library load. Connection's caller accepts only an
    // absolute channel key; `api` (without the slash) throws before any HTTP
    // request, which is the 导图库加载失败 the shipped panel showed.
    expect(calls.every((call) => call.channel === '/api')).toBe(true)
    expect(calls.every((call) => call.endpoint === 'mind-map')).toBe(true)
  })
})
