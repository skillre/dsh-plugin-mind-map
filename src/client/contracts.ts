/**
 * Structural mirrors of the DSH Client contracts this bundle consumes.
 *
 * Queried from the live 0.2.3-alpha.4 runtime:
 * - `ctx.slots` (SlotRegistry): `inject(key, callback)` waits for a slot
 *   declaration, `register(options, component)` registers one entry through the
 *   caller's Fiber.
 * - `sidebar.right.pane.tab` is a `keyed` slot dispatched by the tab type's
 *   `id`; its body reads `useTabInfo()` from the framework-bound hook.
 * - `ctx.sidebarRightTabs.register(definition)` is stage one of a tab type;
 *   `ctx.sidebarRight.openTab(kind)` navigates to it.
 * - `main` is a `keyed` slot whose entry is selected by
 *   `ctx.layout.selectPanel(key)` and receives no component props.
 * - `ctx.locale` (`@deepseek-ai/dsh-client-locale`): `register(ns, { zh, en })`,
 *   `bind(ns)`.
 * - `ctx.connection` (`@deepseek-ai/dsh-client-connection`):
 *   `rpc.call(channel, endpoint, payload, signal)` resolving
 *   `{ ok: true, value } | { ok: false, error }`.
 *
 * Mirrored rather than imported so this package does not pull the whole client
 * package graph into its own build. Re-query the live contracts before widening
 * this surface, and treat a mismatch as a compatibility finding.
 */

import type { ComponentType, ReactNode } from 'react'

/** One teardown callback returned by every registration. */
export type Disposer = () => void

/** Registration options shared by the list and keyed slots used here. */
export interface SlotRegisterOptions {
  /** Target slot name, e.g. `sidebar.right.pane.tab` or `main`. */
  readonly name: string
  /** Cell id for list slots; a fresh id is added beside the shipped entries. */
  readonly id?: string
  /** Dispatch key for keyed slots. */
  readonly key?: string
  /** Ascending position among the entries. */
  readonly order?: number
  /** Display text where the owner projects one; a thunk follows the locale. */
  readonly label?: string | (() => string)
  /** Business face factory; its return value becomes the component's props. */
  readonly inject?: (...args: never[]) => Record<string, unknown>
}

/** The slot registry face a Client plugin uses. */
export interface SlotsLike {
  /** Wait for a slot declaration, then run the registration callback. */
  inject(slot: string, callback: () => Disposer | readonly Disposer[]): Disposer
  /**
   * Register one contribution; returns its disposer.
   *
   * `inject` is the registrant's business face: the runtime calls it with the
   * slot's scope parameters and hands the component exactly what it returns.
   * Omitting it is legal and means "this component receives no business props",
   * which is why reading one anyway fails at render time rather than here.
   */
  register<P>(options: SlotRegisterOptions, component: ComponentType<P> | ((props: P) => ReactNode)): Disposer
}

/** Current locale snapshot as `ctx.locale.getSnapshot()` returns it. */
export interface ClientLocaleSnapshot {
  readonly active: string
  readonly locales: readonly { readonly id: string }[]
  readonly revision: number
}

/** The Client locale service face this bundle uses. */
export interface ClientLocaleLike {
  getSnapshot(): ClientLocaleSnapshot
  subscribe(listener: () => void): Disposer
  register(namespace: string, locales: Record<string, Record<string, string>>): Disposer
  bind(namespace: string): (key: string, params?: Record<string, string | number>) => string
}

/** The result envelope Connection's browser RPC caller resolves. */
export type RpcResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
    readonly ok: false
    readonly error: { readonly code: string; readonly message: string; readonly details: Record<string, unknown> }
  }

/** The Client connection face this bundle uses. */
export interface ClientConnectionLike {
  readonly rpc: {
    call<T>(channel: string, endpoint: string, payload: unknown, signal?: AbortSignal): Promise<RpcResult<T>>
  }
}

/** The frame's panel actions, as `ctx.layout` exposes them. */
export interface LayoutLike {
  /** Select a global central panel, or `null` to show the Conversation. */
  selectPanel(panelId: string | null): void
  /** Begin an asynchronous navigation; superseded by the next one. */
  beginNavigation(): AbortSignal
}

/** One guide-page entry box a tab type may contribute. */
export interface GuideEntry {
  readonly id: string
  readonly order: number
  readonly title: () => string
  readonly description?: () => string
}

/** One registered tab type: its static face, and nothing else. */
export interface TabDefinition {
  /** Implementation identity, unique across every registration. */
  readonly id: string
  /** Type discriminator; what `openTab` names. */
  readonly kind: string
  /** Each open by kind creates independent content. */
  readonly multiple?: boolean
  /** Keep a visited body mounted through hiding and Session changes. */
  readonly keepMounted?: boolean
  /** Defaults to `extension`. */
  readonly priority?: 'extension' | 'builtin' | 'fallback'
  /** The tab chip's initial text, captured at open time. */
  readonly title: (address: string) => string
  /** Entry boxes for the guide page. */
  readonly guide?: readonly GuideEntry[]
}

/** The tab-type registry face, as `ctx.sidebarRightTabs` exposes it. */
export interface SidebarRightTabsLike {
  register(definition: TabDefinition): Disposer
}

/** The navigation face, as `ctx.sidebarRight` exposes it. */
export interface SidebarRightLike {
  openTab(kind: string, options?: { readonly revealIfOpened?: boolean; readonly params?: unknown }): void
  isExpanded(): boolean
  toggleExpanded(): void
}

/** Live information shared by a tab's body and title. */
export interface SidebarRightTabInfo {
  readonly sidebar: { readonly expanded: boolean; readonly fullscreen: boolean }
  readonly panel: { readonly id: string; readonly isFloating: boolean }
  readonly tab: {
    readonly id: string
    readonly kind: string
    readonly visible: boolean
    readonly signal: AbortSignal
    readonly navigation: { readonly address: string; readonly params: unknown; readonly revision: number }
    readonly actions: { close(): void }
  }
}

/** The framework-bound hook a tab body receives as `useTabInfo`. */
export type UseSidebarRightTabInfo = () => SidebarRightTabInfo

/**
 * The factory the slot runtime calls to build a tab's `tabInfo` hook.
 *
 * A registration receives it as `hooks.tabInfo` only when its declaration
 * supplies one; the body then calls the returned hook inside a component.
 */
export type TabInfoFactory = (standard: unknown, context: unknown) => UseSidebarRightTabInfo

/** One workspace row as the client registry projects it. */
export interface WorkspaceRow {
  readonly workspaceId: string
  readonly sessionIds: readonly string[]
}

/**
 * The framework-bound `useWorkspaces` selector hook.
 *
 * A session-scoped body uses it to find the workspace that owns its session,
 * which is the client-side answer to "which library am I showing".
 */
export type WorkspaceSelector = (selector: (state: { readonly items: readonly WorkspaceRow[] }) => string | undefined) => string | undefined

/** The restricted Client context handed to a module's `apply`. */
export interface ClientContext {
  /** The slot registry service, a hard dependency of this module. */
  readonly slots: SlotsLike
  /** The locale service, a hard dependency of this module. */
  readonly locale: ClientLocaleLike
  /** The authenticated Host transport, a hard dependency of this module. */
  readonly connection: ClientConnectionLike
  /** The frame's panel actions. */
  readonly layout: LayoutLike
  /** The right sidebar's tab-type registry. */
  readonly sidebarRightTabs: SidebarRightTabsLike
  /** The right sidebar's navigation face. */
  readonly sidebarRight: SidebarRightLike
  /** Register a resource owned by this plugin's Fiber; returns its disposer. */
  effect(callback: () => Disposer | void, label?: string): Disposer
}
