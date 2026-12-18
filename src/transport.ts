/**
 * Host ↔ Client transport: one exact Fetch route inside Connection's fence.
 *
 * Connection owns the origin check, browser-session authentication and the Peer
 * scope; this module registers one `POST /api/mind-map` route and validates only
 * its own envelope and payload. The envelope is the inspected unary shape:
 * `{ type: 'client-request', rpcId, method, payload }` in, and
 * `{ type: 'server-response', rpcId, result }` out.
 */

import { z } from 'zod'
import { StoreError } from './store.js'
import type { MindMapStore } from './store.js'
import { ENDPOINT, LIMITS, type MindMapRequest } from './types.js'

/** Path of the exact route, under the shared `/api` channel. */
export const EXECUTE_PATH = `/api/${ENDPOINT}`

/** One buffered exact Fetch route as the Connection registry accepts it. */
export interface FetchRoute {
  readonly path: string
  readonly methods: readonly ['POST']
  readonly requestBody: 'buffered'
  readonly fetch: (request: Request) => Promise<Response>
}

/** The Host Connection face this plugin depends on. */
export interface HostConnection {
  readonly fetch: { register(route: FetchRoute): () => Promise<void> }
}

const envelopeSchema = z.object({
  type: z.literal('client-request'),
  rpcId: z.string(),
  method: z.string(),
  payload: z.unknown(),
})

const idSchema = z.string().min(1).max(128)
const titleSchema = z.string().max(LIMITS.mapTitle)

/**
 * Node style overrides are normalised by the store (`normaliseNodeStyle`), which
 * clamps sizes and drops default/unknown fields. Accept any object here so a
 * style field cannot be rejected by the wire schema before that shared
 * normaliser gets to run.
 */
const styleSchema = z.record(z.string(), z.unknown())

/**
 * One node on the wire.
 *
 * Bounds are not enforced with `.min/.max` on the text fields: the store clamps
 * a long title to its limit, and rejecting here would make that clamp
 * unreachable over RPC — the user would see an error instead of a saved map.
 */
const nodeSchema = z
  .object({
    id: idSchema,
    title: z.string(),
    note: z.string(),
    parentId: idSchema.nullable(),
    order: z.number().finite(),
    collapsed: z.boolean(),
    style: styleSchema.optional(),
    source: z
      .object({
        sessionId: z.string().min(1).max(128),
        messageId: z.string().min(1).max(256),
        seq: z.number().finite().nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict()

const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list'), workspaceId: idSchema, includeArchived: z.boolean().optional() }).strict(),
  z.object({ action: z.literal('workspace'), cwd: z.string().min(1).max(4096), includeArchived: z.boolean().optional() }).strict(),
  z.object({ action: z.literal('load'), workspaceId: idSchema, id: idSchema }).strict(),
  z
    .object({
      action: z.literal('create'),
      workspaceId: idSchema,
      title: titleSchema,
      nodes: z.array(nodeSchema).max(LIMITS.nodes).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('save'),
      workspaceId: idSchema,
      id: idSchema,
      title: titleSchema,
      nodes: z.array(nodeSchema).max(LIMITS.nodes),
    })
    .strict(),
  z.object({ action: z.literal('rename'), workspaceId: idSchema, id: idSchema, title: titleSchema }).strict(),
  z.object({ action: z.literal('archive'), workspaceId: idSchema, id: idSchema, archived: z.boolean() }).strict(),
  z.object({ action: z.literal('delete'), workspaceId: idSchema, id: idSchema }).strict(),
  z.object({ action: z.literal('reply'), sessionId: idSchema, messageId: z.string().min(1).max(256) }).strict(),
])

/** A JSON response that is never cached; every read is live state. */
function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

/** One success envelope. */
function success(rpcId: string, value: unknown): Response {
  return json({ type: 'server-response', rpcId, result: { ok: true, value } })
}

/** One failure envelope, with a plugin-owned stable code. */
function failure(rpcId: string, code: string, message: string, details: Record<string, unknown> = {}): Response {
  return json({ type: 'server-response', rpcId, result: { ok: false, error: { code: `mind-map/${code}`, message, details } } })
}

/** Recover the correlation id from any body shape so failures stay correlatable. */
function correlation(body: unknown): string {
  return typeof body === 'object' && body !== null && 'rpcId' in body && typeof body.rpcId === 'string'
    ? body.rpcId
    : 'invalid-request'
}

/** Dispatch one validated request onto the store. */
async function dispatch(
  store: MindMapStore,
  resolveWorkspace: WorkspaceResolver,
  readReply: ReplyReader,
  request: MindMapRequest,
  signal: AbortSignal,
): Promise<unknown> {
  switch (request.action) {
    case 'list':
      return { maps: await store.list(request.workspaceId, request.includeArchived === true) }
    case 'workspace': {
      // One round trip answers "which workspace is this session in" and "what
      // maps does it hold", because the Client cannot read the registry.
      const workspaceId = await resolveWorkspace(request.cwd)
      if (workspaceId === null) return { workspaceId: null, maps: [] }
      return { workspaceId, maps: await store.list(workspaceId, request.includeArchived === true) }
    }
    case 'load': {
      const map = await store.load(request.workspaceId, request.id)
      if (map === null) throw new StoreError('not-found', 'no such map')
      return { map }
    }
    case 'create':
      return { map: await store.create(request.workspaceId, request.title, request.nodes) }
    case 'save':
      return { map: await store.save(request.workspaceId, request.id, request.title, request.nodes) }
    case 'rename':
      return { map: await store.rename(request.workspaceId, request.id, request.title) }
    case 'archive':
      return { map: await store.setArchived(request.workspaceId, request.id, request.archived) }
    case 'delete':
      await store.remove(request.workspaceId, request.id)
      return { removed: request.id }
    case 'reply': {
      const reply = await readReply(request.sessionId, request.messageId, signal)
      if (reply === null) throw new StoreError('not-found', 'the session holds no such reply')
      return { markdown: reply.markdown, title: reply.title, seq: reply.seq, cwd: reply.cwd }
    }
  }
}

/**
 * Read one assistant reply's text.
 *
 * Returns `null` when the log holds no such reply, which is a normal outcome for
 * a message that has since been compacted away rather than an error.
 */
export type ReplyReader = (
  sessionId: string,
  messageId: string,
  signal: AbortSignal,
) => Promise<{
  readonly markdown: string
  readonly title: string | null
  readonly seq: number
  readonly cwd: string | null
} | null>

/**
 * Resolve a session directory to its workspace id.
 *
 * Returns `null` when the directory is not a registered workspace, which is a
 * normal state (a session started outside any workspace) rather than an error.
 */
export type WorkspaceResolver = (cwd: string) => Promise<string | null>

/**
 * Build the exact route Connection registers.
 *
 * @param ready - resolves the store lazily, so a directory-open failure is
 * reported on the first request rather than at registration time.
 * @param resolveWorkspace - the Host's workspace lookup, needed because the
 * Client knows its session's directory but not the workspace id.
 */
export function createExecuteRoute(
  ready: () => Promise<MindMapStore>,
  resolveWorkspace: WorkspaceResolver,
  readReply: ReplyReader,
): FetchRoute {
  return {
    path: EXECUTE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request: Request): Promise<Response> {
      if (request.method !== 'POST' || new URL(request.url).pathname !== EXECUTE_PATH) {
        return new Response('not found', { status: 404 })
      }
      const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
      if (contentType !== 'application/json') return new Response('content type must be application/json', { status: 415 })

      let body: unknown
      try {
        body = await request.json()
      } catch {
        if (request.signal.aborted) return failure(correlation(body), 'cancelled', 'The request was cancelled before dispatch.')
        return new Response('body is not JSON', { status: 400 })
      }
      if (request.signal.aborted) return failure(correlation(body), 'cancelled', 'The request was cancelled before dispatch.')

      const envelope = envelopeSchema.safeParse(body)
      if (!envelope.success) return failure(correlation(body), 'bad-request', 'Invalid client-request message.')
      const message = envelope.data
      if (message.method !== ENDPOINT) {
        return failure(message.rpcId, 'bad-request', 'RPC method does not match the mind-map endpoint.')
      }

      const parsed = requestSchema.safeParse(message.payload)
      if (!parsed.success) {
        const first = parsed.error.issues[0]
        return failure(message.rpcId, 'bad-request', first?.message ?? 'Invalid mind-map request.', {
          issues: parsed.error.issues.slice(0, 4),
        })
      }

      try {
        request.signal.throwIfAborted()
        return success(
          message.rpcId,
          await dispatch(await ready(), resolveWorkspace, readReply, parsed.data as MindMapRequest, request.signal),
        )
      } catch (error) {
        // A StoreError is authored for the user; anything else is a Host fault
        // whose text must not become UI copy.
        if (error instanceof StoreError) {
          return failure(correlation(body), error.code, error.message.slice(0, 2000))
        }
        if (request.signal.aborted) return failure(correlation(body), 'cancelled', 'The request was cancelled.')
        return failure(correlation(body), 'internal', 'The mind map hit an internal error; check the Host log.')
      }
    },
  }
}
