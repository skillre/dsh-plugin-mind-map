/**
 * Client entry of the mind map.
 *
 * Registers three surfaces on the plugin's own Fiber:
 *
 * - a **tab type** in the right sidebar (`ctx.sidebarRightTabs.register`) whose
 *   body is the map library. This is the plugin's main entrance, as the
 *   requirement demands: the library is found in the right column, not in the
 *   left navigation;
 * - the library **body** in `sidebar.right.pane.tab`, keyed by the type's `id`;
 * - the **wide canvas** in `main`, keyed by a panel id, which is what
 *   `ctx.layout.selectPanel` swaps the centre column to.
 *
 * Every registration supplies an `inject` factory. That is not optional
 * decoration: the slot runtime hands a component exactly the props that
 * factory returns (plus the framework shares), so a registration without one
 * gives the component no business face at all. The first version omitted it and
 * read `props.hooks.tabInfo`, which threw on an undefined `hooks` and blanked
 * the whole right-sidebar pane.
 *
 * The dictionaries are registered through the shared locale service, so the
 * plugin follows the GUI language without a reload. The module imports nothing
 * but `react` from the browser module table; every relative import is bundled
 * by `scripts/build-client.mjs`.
 */

import { useEffect, useMemo, useState } from 'react'
import { createApi } from './api.js'
import type { ClientApi } from './api.js'
import type {
  ClientContext,
  Disposer,
  TabInfoFactory,
  UseSidebarRightTabInfo,
  WorkspaceSelector,
} from './contracts.js'
import { Canvas } from './canvas.jsx'
import { useEditor } from './editor.js'
import { LibraryPanel, type LibraryContext } from './library.jsx'
import { clearOpenRequest, openMapInCanvas, peekOpenRequest, subscribeOpenRequests, type OpenRequest } from './open-map.js'
import { ReplyAction } from './reply-action.jsx'
import { en, zh } from './text.js'
import type { Translate } from './text.js'
import { NAMESPACE, PANEL_KEY, TAB_KIND, TAB_TYPE_ID } from '../types.js'

/** Services this module cannot run without. */
export const inject = ['slots', 'locale', 'connection', 'layout', 'sidebarRight', 'sidebarRightTabs']

/** The slot names this plugin contributes to. */
const TAB_SLOT = 'sidebar.right.pane.tab'
const MAIN_SLOT = 'main'
const ASSISTANT_ACTIONS_SLOT = 'conversation.chat.assistant-actions'

/**
 * Register the plugin's dictionaries for both shipped locales.
 *
 * ONE call with both locales: a second call for the same namespace risks
 * replacing the first. A failure here is contained — a stale bundle generation
 * can still hold the namespace, and losing the dictionary only degrades copy to
 * readable key text instead of blanking the page.
 */
function registerDictionaries(ctx: ClientContext): Disposer | undefined {
  try {
    return ctx.locale.register(NAMESPACE, { zh: { ...zh }, en: { ...en } })
  } catch {
    return undefined
  }
}

/**
 * The framework-supplied standard props a session-scoped body receives.
 *
 * `sessionId` is the tab's session. `useWorkspaces` reads the registry the
 * client already holds, which is what turns a session into its workspace
 * without asking the Host or reading another plugin's DOM.
 */
interface SessionStandard {
  readonly sessionId: string
  readonly useWorkspaces: WorkspaceSelector
}

export function apply(ctx: ClientContext): void {
  const lifetime = new AbortController()
  const t = ctx.locale.bind(NAMESPACE) as Translate
  const api: ClientApi = createApi(ctx.connection, lifetime.signal)
  /**
   * Return to the conversation and make sure the mind-map tab is showing.
   *
   * A selected main panel unmounts the Session surface, and
   * `sidebarRight.openTab` refuses writes while no Session surface is mounted
   * (`sidebarRight: no session surface is mounted`). The back path therefore
   * clears the main panel first, then opens the tab on a later frame once the
   * conversation — and the right sidebar with it — is mounted again. The retry
   * is bounded; if the session is gone there is nothing to reopen.
   */
  const openLibraryTab = (): void => {
    ctx.layout.selectPanel(null)
    let attempts = 0
    const open = (): void => {
      attempts += 1
      try {
        ctx.sidebarRight.openTab(TAB_KIND, { revealIfOpened: true })
      } catch {
        if (attempts < 30) window.requestAnimationFrame(open)
      }
    }
    window.requestAnimationFrame(open)
  }

  ctx.effect(() => {
    const disposeDictionary = registerDictionaries(ctx)
    return () => {
      lifetime.abort()
      try {
        disposeDictionary?.()
      } catch {
        // The Fiber may already have collected the dictionary.
      }
    }
  }, 'skillre-mind-map client lifetime')

  // Stage one: the tab type. Without this the right sidebar cannot open the
  // library at all, so it is registered before the body that fills it.
  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id: TAB_TYPE_ID,
        kind: TAB_KIND,
        keepMounted: true,
        priority: 'extension',
        title: () => t('nav.title'),
        guide: [
          {
            id: TAB_KIND,
            order: 40,
            title: () => t('nav.title'),
            description: () => t('nav.subtitle'),
          },
        ],
      }),
    'skillre-mind-map tab type',
  )

  // Stage two: the library body, keyed by the type's own id. `children` declares
  // the tab-info hook the body reads; `inject` supplies this plugin's own face.
  ctx.effect(
    () =>
      ctx.slots.inject(TAB_SLOT, () =>
        ctx.slots.register(
          {
            name: TAB_SLOT,
            key: TAB_TYPE_ID,
            inject: (sessionId: string) => ({ sessionId }),
          },
          (props: SessionStandard & { readonly hooks?: { readonly tabInfo?: TabInfoFactory } }) => (
            <LibraryHost
              api={api}
              t={t}
              locale={ctx.locale}
              sessionId={props.sessionId}
              useWorkspaces={props.useWorkspaces}
              selectPanel={(panelId) => { ctx.layout.selectPanel(panelId) }}
              // The library reads nothing from tab info today, so a registration
              // whose hook context is missing must still paint. Reading it
              // eagerly is what blanked the pane in 0.1.0.
              useTabInfo={(props.hooks?.tabInfo ?? (() => undefined)) as unknown as UseSidebarRightTabInfo}
            />
          ),
        ),
      ),
    'skillre-mind-map library body',
  )

  // The import entry on a finished assistant reply. This is a second *import*
  // path, not a second main entrance: the sidebar is how maps are found.
  ctx.effect(
    () =>
      ctx.slots.inject(ASSISTANT_ACTIONS_SLOT, () =>
        ctx.slots.register(
          {
            name: ASSISTANT_ACTIONS_SLOT,
            id: 'mind-map',
            order: 40,
            inject: (sessionId: string) => ({ sessionId }),
          },
          (props: SessionStandard & { readonly messageId: string }) => (
            <ReplyAction
              messageId={props.messageId}
              sessionId={props.sessionId}
              workspaceId={props.useWorkspaces((state) =>
                state.items.find((item) => item.sessionIds.includes(props.sessionId))?.workspaceId,
              )}
              api={api}
              t={t}
              locale={ctx.locale}
              openCreated={(workspaceId, mapId, sessionId) => {
                openMapInCanvas({
                  selectPanel: (panelId) => { ctx.layout.selectPanel(panelId) },
                  workspaceId,
                  mapId,
                  sessionId,
                })
              }}
            />
          ),
        ),
      ),
    'skillre-mind-map reply import',
  )

  // The wide canvas, selected through `ctx.layout.selectPanel`. A root-scoped
  // slot, so its inject factory takes no session.
  ctx.effect(
    () =>
      ctx.slots.inject(MAIN_SLOT, () =>
        ctx.slots.register(
          { name: MAIN_SLOT, key: PANEL_KEY, inject: () => ({}) },
          () => (
            <CanvasHost
              api={api}
              t={t}
              locale={ctx.locale}
              selectPanel={(panelId) => { ctx.layout.selectPanel(panelId) }}
              openLibrary={openLibraryTab}
            />
          ),
        ),
      ),
    'skillre-mind-map canvas panel',
  )
}

/**
 * The library, wired to its workspace.
 *
 * The workspace is derived from the session through the registry the client
 * already holds: a workspace owns a list of sessions, so the first workspace
 * that claims this session is the one whose maps the panel shows. When no
 * workspace claims it, the panel says so instead of showing an empty library
 * that would read as data loss.
 */
function LibraryHost(props: {
  readonly api: ClientApi
  readonly t: Translate
  readonly locale: ClientContext['locale']
  readonly sessionId: string
  readonly useWorkspaces: WorkspaceSelector
  readonly selectPanel: (panelId: string | null) => void
  readonly useTabInfo: UseSidebarRightTabInfo
}): JSX.Element {
  const workspaceId = props.useWorkspaces((state) =>
    state.items.find((item) => item.sessionIds.includes(props.sessionId))?.workspaceId,
  )
  const context: LibraryContext = useMemo(
    () => ({ workspaceId, sessionId: props.sessionId }),
    [props.sessionId, workspaceId],
  )
  return (
    <LibraryPanel
      api={props.api}
      locale={props.locale}
      t={props.t}
      context={context}
      useTabInfo={props.useTabInfo}
      selectPanel={props.selectPanel}
    />
  )
}

/**
 * The canvas, wired to the open request.
 *
 * The library and the canvas are separate slot entries with no shared React
 * tree, so the hand-off goes through the module-level request store. The canvas
 * reads it on mount and on every new request.
 */
function CanvasHost(props: {
  readonly api: ClientApi
  readonly t: Translate
  readonly locale: ClientContext['locale']
  readonly selectPanel: (panelId: string | null) => void
  readonly openLibrary: () => void
}): JSX.Element {
  const [request, setRequest] = useState<OpenRequest | null>(() => peekOpenRequest())

  useEffect(() => {
    const unsubscribe = subscribeOpenRequests((next) => setRequest(next))
    return unsubscribe
  }, [])

  const editor = useEditor(props.api, request?.workspaceId, request?.mapId)

  // Once *this request's* map is loaded the request has done its job; clearing
  // it keeps a later remount from reopening a map the user navigated away from.
  // Wait for editor.state to match the request: while another map loads, the
  // previous state is briefly still non-null, and clearing on that old state
  // lost the pending request if the canvas unmounted mid-load.
  useEffect(() => {
    if (
      request !== null
      && !editor.loading
      && editor.state !== null
      && editor.state.id === request.mapId
    ) clearOpenRequest()
  }, [editor.loading, editor.state, request])

  return (
    <Canvas
      api={props.api}
      locale={props.locale}
      t={props.t}
      editor={editor}
      workspaceId={request?.workspaceId}
      sessionId={request?.sessionId}
      back={() => { props.selectPanel(null) }}
      openLibrary={props.openLibrary}
      revealSource={undefined}
    />
  )
}
