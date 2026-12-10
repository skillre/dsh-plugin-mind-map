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
 * The dictionaries are registered through the shared locale service, so the
 * plugin follows the GUI language without a reload. The module imports nothing
 * but `react` from the browser module table; every relative import is bundled
 * by `scripts/build-client.mjs`.
 */

import { useEffect, useMemo, useState } from 'react'
import { createApi } from './api.js'
import type { ClientApi } from './api.js'
import type { ClientContext, Disposer, UseSidebarRightTabInfo } from './contracts.js'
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
  readonly useWorkspaces: (selector: (state: {
    readonly items: readonly { readonly workspaceId: string; readonly sessionIds: readonly string[] }[]
  }) => string | undefined) => string | undefined
}

/** The props a right-sidebar tab body receives. */
interface TabBodyProps extends SessionStandard {
  readonly hooks: { readonly tabInfo: (standard: unknown, context: unknown) => UseSidebarRightTabInfo }
}

/** The props an assistant-actions entry receives. */
interface AssistantActionProps extends SessionStandard {
  readonly messageId: string
}

export function apply(ctx: ClientContext): void {
  const lifetime = new AbortController()
  const t = ctx.locale.bind(NAMESPACE) as Translate
  const api: ClientApi = createApi(ctx.connection, lifetime.signal)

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

  // Stage two: the library body, keyed by the type's own id.
  ctx.effect(
    () =>
      ctx.slots.inject(TAB_SLOT, () =>
        ctx.slots.register({ name: TAB_SLOT, key: TAB_TYPE_ID }, (props: TabBodyProps) => (
          <LibraryHost
            api={api}
            t={t}
            locale={ctx.locale}
            sessionId={props.sessionId}
            useWorkspaces={props.useWorkspaces}
            selectPanel={(panelId) => { ctx.layout.selectPanel(panelId) }}
            useTabInfo={props.hooks.tabInfo as unknown as UseSidebarRightTabInfo}
          />
        )),
      ),
    'skillre-mind-map library body',
  )

  // The import entry on a finished assistant reply. This is a second *import*
  // path, not a second main entrance: the sidebar is how maps are found.
  ctx.effect(
    () =>
      ctx.slots.inject(ASSISTANT_ACTIONS_SLOT, () =>
        ctx.slots.register({ name: ASSISTANT_ACTIONS_SLOT, id: 'mind-map', order: 40 }, (props: AssistantActionProps) => (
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
        )),
      ),
    'skillre-mind-map reply import',
  )

  // The wide canvas, selected through `ctx.layout.selectPanel`.
  ctx.effect(
    () =>
      ctx.slots.inject(MAIN_SLOT, () =>
        ctx.slots.register({ name: MAIN_SLOT, key: PANEL_KEY }, () => (
          <CanvasHost
            api={api}
            t={t}
            locale={ctx.locale}
            selectPanel={(panelId) => { ctx.layout.selectPanel(panelId) }}
            openLibrary={() => { ctx.sidebarRight.openTab(TAB_KIND, { revealIfOpened: true }) }}
          />
        )),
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
  readonly useWorkspaces: SessionStandard['useWorkspaces']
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

  // Once the map is in the editor the request has done its job; clearing it
  // keeps a later remount from reopening a map the user navigated away from.
  useEffect(() => {
    if (editor.state !== null && request !== null) clearOpenRequest()
  }, [editor.state, request])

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
