/**
 * The Client's typed view of the Host route.
 *
 * One function per request, so no component builds a payload by hand and the
 * request vocabulary stays in `types.ts` where the Host validates it.
 */

import type { ClientConnectionLike } from './contracts.js'
import {
  ENDPOINT,
  type ListResult,
  type MindMap,
  type MindMapRequest,
  type MindNode,
  type ReplyResult,
  type WorkspaceResult,
} from '../types.js'

/**
 * Connection's logical RPC channel for exact Fetch routes.
 *
 * The channel is an ABSOLUTE route key: `@deepseek-ai/dsh-client-connection`
 * validates it against `/^\/[A-Za-z0-9._~-]+$/` before posting and throws
 * `connection: invalid RPC target "api/mind-map"` for a bare `api`. The Host
 * registers the same channel as `/api` (`EXECUTE_PATH` is `/api/<ENDPOINT>`),
 * so the leading slash is part of the contract, not cosmetic.
 */
const RPC_CHANNEL = '/api'

/** A failure the UI can show; `code` is the Host's stable code without its prefix. */
export class MindMapApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'MindMapApiError'
  }
}

/** What a successful delete resolves to. */
export interface DeleteResult {
  readonly removed: string
}

/** The callable surface the panels use. */
export interface ClientApi {
  list(workspaceId: string, includeArchived?: boolean): Promise<ListResult>
  /** Resolve a session directory to its workspace and list that workspace's maps. */
  workspace(cwd: string, includeArchived?: boolean): Promise<WorkspaceResult>
  load(workspaceId: string, id: string): Promise<MindMap>
  create(workspaceId: string, title: string, nodes?: readonly MindNode[]): Promise<MindMap>
  save(workspaceId: string, id: string, title: string, nodes: readonly MindNode[]): Promise<MindMap>
  rename(workspaceId: string, id: string, title: string): Promise<MindMap>
  archive(workspaceId: string, id: string, archived: boolean): Promise<MindMap>
  remove(workspaceId: string, id: string): Promise<DeleteResult>
  /** Read one assistant reply's text, for the "turn into a map" entry. */
  reply(sessionId: string, messageId: string): Promise<ReplyResult>
}

/** Strip the plugin prefix off a Host error code. */
function bareCode(code: string): string {
  const slash = code.indexOf('/')
  return slash < 0 ? code : code.slice(slash + 1)
}

/**
 * Build the API over the Connection's RPC caller.
 *
 * @param connection - the authenticated transport.
 * @param signal - aborted when the plugin unloads.
 * @returns the callable surface.
 */
export function createApi(connection: ClientConnectionLike, signal: AbortSignal): ClientApi {
  async function call<T>(request: MindMapRequest): Promise<T> {
    const result = await connection.rpc.call<T>(RPC_CHANNEL, ENDPOINT, request, signal)
    if (!result.ok) throw new MindMapApiError(bareCode(result.error.code), result.error.message)
    return result.value
  }

  return {
    list: (workspaceId, includeArchived) =>
      call<ListResult>({ action: 'list', workspaceId, ...(includeArchived === undefined ? {} : { includeArchived }) }),
    workspace: (cwd, includeArchived) =>
      call<WorkspaceResult>({ action: 'workspace', cwd, ...(includeArchived === undefined ? {} : { includeArchived }) }),
    load: async (workspaceId, id) => (await call<{ map: MindMap }>({ action: 'load', workspaceId, id })).map,
    create: async (workspaceId, title, nodes) =>
      (
        await call<{ map: MindMap }>({
          action: 'create',
          workspaceId,
          title,
          ...(nodes === undefined ? {} : { nodes }),
        })
      ).map,
    save: async (workspaceId, id, title, nodes) =>
      (await call<{ map: MindMap }>({ action: 'save', workspaceId, id, title, nodes })).map,
    rename: async (workspaceId, id, title) =>
      (await call<{ map: MindMap }>({ action: 'rename', workspaceId, id, title })).map,
    archive: async (workspaceId, id, archived) =>
      (await call<{ map: MindMap }>({ action: 'archive', workspaceId, id, archived })).map,
    remove: (workspaceId, id) => call<DeleteResult>({ action: 'delete', workspaceId, id }),
    reply: (sessionId, messageId) => call<ReplyResult>({ action: 'reply', sessionId, messageId }),
  }
}
