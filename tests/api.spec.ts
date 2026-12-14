/**
 * The Client → Host RPC call shape.
 *
 * `connection.rpc.call(channel, endpoint, payload, signal)` takes an ABSOLUTE
 * logical channel key (e.g. `/api`). `@deepseek-ai/dsh-client-connection`
 * validates it against `/^\/[A-Za-z0-9._~-]+$/` before sending and throws
 * `connection: invalid RPC target "api/mind-map"` for a bare `api`.
 *
 * 0.1.5 shipped `call('api', ...)`, so once the blank-panel bug was fixed the
 * library painted its frame and then showed `导图库加载失败` instead of any
 * data, and the "转为导图" reply action failed the same way. These tests pin
 * the channel key at the function that owns it, so no component can drift.
 */

import { describe, expect, it } from 'vitest'
import { createApi } from '../src/client/api.js'
import type { ClientConnectionLike } from '../src/client/contracts.js'
import { ENDPOINT } from '../src/types.js'

interface RecordedCall {
  readonly channel: string
  readonly endpoint: string
  readonly payload: unknown
  readonly signal: AbortSignal | undefined
}

function makeConnection(result: unknown = { ok: true, value: { workspaceId: 'ws-a', maps: [] } }): {
  connection: ClientConnectionLike
  calls: RecordedCall[]
} {
  const calls: RecordedCall[] = []
  const connection = {
    rpc: {
      call: async (channel: string, endpoint: string, payload: unknown, signal?: AbortSignal) => {
        calls.push({ channel, endpoint, payload, signal })
        return result
      },
    },
  } as unknown as ClientConnectionLike
  return { connection, calls }
}

describe('the client RPC target', () => {
  it('names the shared channel by its absolute key', async () => {
    const { connection, calls } = makeConnection()
    const signal = new AbortController().signal
    await createApi(connection, signal).list('ws-a')

    expect(ENDPOINT).toBe('mind-map')
    expect(calls).toEqual([
      {
        channel: '/api',
        endpoint: ENDPOINT,
        payload: { action: 'list', workspaceId: 'ws-a' },
        signal,
      },
    ])
    // What Connection's caller validates: a leading slash, never a bare `api`.
    expect(calls[0]?.channel).toMatch(/^\/[A-Za-z0-9._~-]+$/)
  })

  it('keeps the channel absolute for every request the API can make', async () => {
    const { connection, calls } = makeConnection({ ok: true, value: { map: { id: 'm1' } } })
    const api = createApi(connection, new AbortController().signal)

    await api.list('ws-a')
    await api.workspace('/tmp/project')
    await api.load('ws-a', 'm1')
    await api.create('ws-a', '想法')
    await api.save('ws-a', 'm1', '想法', [])
    await api.rename('ws-a', 'm1', '想法')
    await api.archive('ws-a', 'm1', true)
    await api.remove('ws-a', 'm1')
    await api.reply('s1', 'msg-1')

    expect(calls).toHaveLength(9)
    expect(new Set(calls.map((call) => call.channel))).toEqual(new Set(['/api']))
    expect(new Set(calls.map((call) => call.endpoint))).toEqual(new Set([ENDPOINT]))
  })
})
