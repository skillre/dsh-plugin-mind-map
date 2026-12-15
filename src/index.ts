/**
 * Host entry of the mind map.
 *
 * Ownership split: this half owns the durable maps (one JSON file per map, one
 * directory per workspace) and the Connection route the Client reads them
 * through; the Client half owns the canvas, the library panel and every piece
 * of view state.
 *
 * Everything registered here belongs to this plugin's Fiber, so stopping or
 * updating the row releases all of it with no residue.
 */

import type { Context } from '@deepseek-ai/cordis'
import { homedir } from 'node:os'
import { Config, resolveConfig, resolveMapsDir } from './config.js'
import type { MindMapConfig } from './config.js'
import { MindMapStore } from './store.js'
import { readReply as readStoredReply } from './reply.js'
import type { PersistenceFacility, SessionsFacility } from './reply.js'
import { createExecuteRoute } from './transport.js'
import type { HostConnection, ReplyReader } from './transport.js'

export { Config }
export const name = 'skillre-mind-map'

/**
 * Required services.
 *
 * `connection` provides the authenticated Client route and is a hard
 * dependency: without it the maps could never be reached, so mounting should
 * fail loudly rather than produce a plugin that silently does nothing.
 */
export const inject = ['connection']

/** Read an optional Cordis service without declaring it required. */
function service<T>(ctx: Context, key: string): T | undefined {
  return ctx.get(key) as T | undefined
}

/** A short message for a thrown value. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The workspace registry face this plugin uses.
 *
 * Read through `ctx.get()` rather than declared, so a profile without the
 * workspace feature still mounts the plugin: the library then reports "no
 * workspace" instead of failing to load.
 */
interface WorkspaceRegistryFacility {
  resolveByPath(path: string): Promise<{ readonly id: string } | undefined>
}

/**
 * The session-query face used to read the session title for a reply import.
 *
 * Read optionally: the title is a snapshot, not a requirement for importing.
 */
interface SessionQueryFacility {
  readTitle(
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<{ readonly title: string } | undefined>
}

/**
 * Mount the Host half.
 *
 * @param ctx - the plugin's Cordis context.
 * @param rawConfig - the row's config, already validated by the schema.
 */
export function apply(ctx: Context, rawConfig: Partial<MindMapConfig> = {}): void {
  const config = resolveConfig(rawConfig)
  const connection = service<HostConnection>(ctx, 'connection')
  if (!connection?.fetch?.register) {
    throw new Error('The mind map requires the current DSH Connection exact Fetch-route registry.')
  }

  const root = resolveMapsDir(config.mapsDir, process.env, homedir())
  const store = new MindMapStore({ root, maxMaps: config.maxMaps })

  const ready = store.open()
  ready.catch((error: unknown) => {
    // The route awaits `ready`, so the failure also reaches the first caller;
    // log it once so it is never silent in the Host log.
    ctx.logger?.error?.(`mind-map: the maps directory failed to open: ${errorText(error)}`)
  })

  /**
   * Resolve a session directory to its workspace.
   *
   * A right-sidebar tab knows its session but not the workspace id, and the
   * registry is a Host service, so the answer has to come from here. A missing
   * registry or an unregistered directory both resolve to `null` — the Client
   * shows its own notice for that, which is the honest answer.
   */
  const resolveWorkspace = async (cwd: string): Promise<string | null> => {
    const registry = service<WorkspaceRegistryFacility>(ctx, 'workspaceRegistry')
    if (registry === undefined) return null
    try {
      const workspace = await registry.resolveByPath(cwd)
      return workspace?.id ?? null
    } catch {
      // A path that no longer exists is not an error worth failing a request
      // over; the library simply has nothing to show for it.
      return null
    }
  }

  /**
   * Read one assistant reply, for the "turn a reply into a map" entry.
   *
   * Both services are read optionally: a profile without session persistence
   * still mounts the plugin, and the reply entry then reports that the source is
   * unavailable instead of failing the whole plugin.
   */
  const readReply: ReplyReader = async (sessionId, messageId, signal) => {
    const sessions = service<SessionsFacility>(ctx, 'sessions')
    const persistence = service<PersistenceFacility>(ctx, 'sessionPersistence')
    if (sessions === undefined || persistence === undefined) return null
    try {
      const reply = await readStoredReply(sessions, persistence, sessionId, messageId, signal)
      if (reply === undefined) return null
      let title: string | null = null
      const sessionQuery = service<SessionQueryFacility>(ctx, 'sessionQuery')
      if (sessionQuery !== undefined) {
        try {
          title = (await sessionQuery.readTitle(sessionId, signal))?.title ?? null
        } catch {
          // A missing title must not block the reply import; the Client falls
          // back to a neutral root title when this snapshot is unavailable.
          title = null
        }
      }
      return { markdown: reply.markdown, title, seq: reply.seq, cwd: reply.cwd ?? null }
    } catch {
      return null
    }
  }

  ctx.effect(
    () =>
      connection.fetch.register(
        createExecuteRoute(async () => {
          await ready
          return store
        }, resolveWorkspace, readReply),
      ),
    'skillre-mind-map client route',
  )
}
