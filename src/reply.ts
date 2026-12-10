/**
 * Reading one assistant reply's text from the Session log.
 *
 * "Convert a reply into a map" needs the reply's Markdown, and the Client must
 * not be trusted to supply it: the session log is the source of truth, and the
 * Host is the only side that can read it. This mirrors how DSH's own read-aloud
 * feature resolves a message — flush a live session, then read a windowed slice
 * of its stored log — so the same reply text reaches both features.
 */

/** Events read per storage call while searching for a message. */
const WINDOW = 256

/** A reply's text and where its event sits in the log. */
export interface StoredReply {
  /** Session sequence of the `assistant/message` event. */
  readonly seq: number
  /** The message's text blocks joined in order. */
  readonly markdown: string
  /** The session's directory, so the caller can resolve its workspace. */
  readonly cwd: string | undefined
}

/** The event shape this module reads; only the fields it uses are declared. */
interface AssistantEvent {
  readonly type: string
  readonly seq: number
  readonly data?: {
    readonly message?: {
      readonly id?: string
      readonly content?: readonly { readonly type?: string; readonly text?: string }[]
    }
  }
}

/** One window of a session log. */
interface LogHandle {
  read(from: number, count: number, options: { signal: AbortSignal }): Promise<{ readonly events: readonly AssistantEvent[] }>
}

/** The Session store face this module uses. */
export interface SessionsFacility {
  get(id: string): { readonly seq: number } | undefined
  flush(session: { readonly seq: number }): Promise<boolean>
}

/** The persistence face this module uses. */
export interface PersistenceFacility {
  stat(id: string): Promise<{ readonly eventCount?: number; readonly header?: { readonly cwd?: string } } | undefined>
  open(id: string, mode: 'read'): Promise<LogHandle & { [Symbol.asyncDispose]?: () => Promise<void>; close?: () => Promise<void> }>
}

/** The text and log position of one reply, before its session directory is added. */
interface ReplyText {
  readonly seq: number
  readonly markdown: string
}

/** Pull the reply out of one window of events. */
function replyIn(events: readonly AssistantEvent[], messageId: string): ReplyText | undefined {
  for (const event of events) {
    if (event.type !== 'assistant/message') continue
    if (event.data?.message?.id !== messageId) continue
    const blocks = event.data.message.content ?? []
    return {
      seq: event.seq,
      // Only text blocks: reasoning and tool calls are not part of what a user
      // means by "this reply".
      markdown: blocks.flatMap((block) => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : [])).join(''),
    }
  }
  return undefined
}

/** Release a handle whichever shape the backend returns. */
async function release(handle: LogHandle & { close?: () => Promise<void> }): Promise<void> {
  if (typeof handle.close === 'function') {
    await handle.close().catch(() => {})
    return
  }
  const disposable = handle as { [Symbol.asyncDispose]?: () => Promise<void> }
  if (typeof disposable[Symbol.asyncDispose] === 'function') {
    await disposable[Symbol.asyncDispose]?.().catch(() => {})
  }
}

/**
 * Read one assistant reply.
 *
 * The search runs from the newest window backward, because the reply a user
 * wants to turn into a map is almost always near the end of the log; it falls
 * back to a forward scan when the length is unknown.
 *
 * @param sessions - the live session store.
 * @param persistence - the stored log backend.
 * @param sessionId - the session holding the reply.
 * @param messageId - the durable identity of the reply.
 * @param signal - cancels the storage reads.
 * @returns the reply, or `undefined` when the log holds no such message.
 */
export async function readReply(
  sessions: SessionsFacility,
  persistence: PersistenceFacility,
  sessionId: string,
  messageId: string,
  signal: AbortSignal,
): Promise<StoredReply | undefined> {
  const live = sessions.get(sessionId)
  const stored = await persistence.stat(sessionId)
  if (live === undefined && stored === undefined) return undefined
  const cwd = stored?.header?.cwd
  // A live session's newest events may not be on disk yet.
  if (live !== undefined) await sessions.flush(live)
  const handle = await persistence.open(sessionId, 'read')
  try {
    const length = live?.seq ?? stored?.eventCount
    if (length !== undefined) {
      for (let stop = length; stop > 0; stop -= WINDOW) {
        const from = Math.max(0, stop - WINDOW)
        const found = replyIn((await handle.read(from, stop - from, { signal })).events, messageId)
        if (found !== undefined) return { ...found, cwd }
      }
      return undefined
    }
    for (let from = 0; ; from += WINDOW) {
      const { events } = await handle.read(from, WINDOW, { signal })
      const found = replyIn(events, messageId)
      if (found !== undefined) return { ...found, cwd }
      if (events.length < WINDOW) return undefined
    }
  } finally {
    await release(handle)
  }
}
