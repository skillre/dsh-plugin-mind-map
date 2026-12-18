/**
 * End-to-end tests of the Host route.
 *
 * These drive the real `fetch` handler the Connection registry receives, so
 * they cover the envelope, payload validation, the store and the error mapping
 * together — the parts a unit test of any one of them would miss.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MindMapStore } from '../src/store.js'
import { createExecuteRoute } from '../src/transport.js'

/** The decoded response envelope. */
interface Envelope {
  result:
    | { ok: true; value: Record<string, any> }
    | { ok: false; error: { code: string; message: string } }
}

/** The two nodes most tests build on. */
const NODES = [
  { id: 'root', title: 'Root', note: '', parentId: null, order: 0, collapsed: false, source: null },
  { id: 'a', title: 'A', note: '', parentId: 'root', order: 0, collapsed: false, source: null },
]

describe('the mind-map route', () => {
  let root = ''
  let store: MindMapStore
  let route: ReturnType<typeof createExecuteRoute>
  let sequence = 0

  /** Send one envelope and return the decoded response. */
  async function call(payload: unknown, method = 'mind-map'): Promise<Envelope> {
    sequence += 1
    const response = await route.fetch(new Request('http://x/api/mind-map', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: `r${String(sequence)}`, method, payload }),
    }))
    return await response.json() as Envelope
  }

  /** Create one map and return its id. */
  async function create(title = 'My map'): Promise<string> {
    const response = await call({ action: 'create', workspaceId: 'ws-a', title, nodes: NODES })
    if (!response.result.ok) throw new Error('create failed')
    return String(response.result.value.map.id)
  }

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'mm-route-'))
    store = new MindMapStore({ root, maxMaps: 10 })
    await store.open()
    route = createExecuteRoute(
      async () => store,
      async (cwd) => (cwd === '/tmp/ws-a' ? 'ws-a' : null),
      async () => null,
    )
  })

  afterAll(async () => { await rm(root, { recursive: true, force: true }) })

  it('resolves a workspace and reports an empty library', async () => {
    const response = await call({ action: 'workspace', cwd: '/tmp/ws-a' })
    expect(response.result.ok).toBe(true)
    if (!response.result.ok) return
    expect(response.result.value.workspaceId).toBe('ws-a')
    expect(response.result.value.maps).toEqual([])
  })

  it('answers null for a directory no workspace claims', async () => {
    const response = await call({ action: 'workspace', cwd: '/tmp/nowhere' })
    expect(response.result.ok).toBe(true)
    if (!response.result.ok) return
    expect(response.result.value.workspaceId).toBeNull()
  })

  it('creates, lists, loads and saves a map', async () => {
    const id = await create()
    const listed = await call({ action: 'list', workspaceId: 'ws-a' })
    expect(listed.result.ok && listed.result.value.maps.length).toBe(1)

    const loaded = await call({ action: 'load', workspaceId: 'ws-a', id })
    expect(loaded.result.ok && loaded.result.value.map.nodes.length).toBe(2)

    const saved = await call({
      action: 'save',
      workspaceId: 'ws-a',
      id,
      title: 'Renamed',
      nodes: [...NODES, { id: 'b', title: 'B', note: 'note', parentId: 'root', order: 1, collapsed: false, source: null }],
    })
    expect(saved.result.ok).toBe(true)
    if (!saved.result.ok) return
    expect(saved.result.value.map.title).toBe('Renamed')
    expect(saved.result.value.map.nodes.length).toBe(3)
  })

  it('round-trips node style and size fields through create, save and load', async () => {
    const styledNodes = [
      {
        ...NODES[0],
        style: {
          bold: true,
          italic: true,
          underline: true,
          strike: true,
          textColor: 'accent',
          fontSize: 'lg',
          align: 'center',
          fillColor: 'blue',
          width: 480,
          minHeight: 180,
        },
      },
      { ...NODES[1], style: { italic: true, width: 360, fillColor: 'green' } },
    ]
    const created = await call({ action: 'create', workspaceId: 'ws-a', title: 'Styled', nodes: styledNodes })
    expect(created.result.ok).toBe(true)
    if (!created.result.ok) return
    const id = String(created.result.value.map.id)

    const loaded = await call({ action: 'load', workspaceId: 'ws-a', id })
    expect(loaded.result.ok).toBe(true)
    if (!loaded.result.ok) return
    expect(loaded.result.value.map.nodes[0].style).toEqual(styledNodes[0]?.style)
    expect(loaded.result.value.map.nodes[1].style).toEqual(styledNodes[1]?.style)

    const edited = [
      { ...styledNodes[0], title: 'Root edited', style: { ...styledNodes[0]?.style, textColor: 'danger', width: 560 } },
      { ...styledNodes[1], style: { ...styledNodes[1]?.style, underline: true, minHeight: 140 } },
    ]
    const saved = await call({ action: 'save', workspaceId: 'ws-a', id, title: 'Styled', nodes: edited })
    expect(saved.result.ok).toBe(true)
    if (!saved.result.ok) return
    expect(saved.result.value.map.nodes[0].title).toBe('Root edited')
    expect(saved.result.value.map.nodes[0].style).toEqual(edited[0]?.style)
    expect(saved.result.value.map.nodes[1].style).toEqual(edited[1]?.style)

    const reloaded = await call({ action: 'load', workspaceId: 'ws-a', id })
    expect(reloaded.result.ok).toBe(true)
    if (!reloaded.result.ok) return
    expect(reloaded.result.value.map.nodes[0].style).toEqual(edited[0]?.style)
    expect(reloaded.result.value.map.nodes[1].style).toEqual(edited[1]?.style)
  })

  it('lets the store normalise style fields instead of rejecting the request', async () => {
    const id = await create()
    const saved = await call({
      action: 'save',
      workspaceId: 'ws-a',
      id,
      title: 'Normalised styles',
      nodes: [
        {
          ...NODES[0],
          style: {
            bold: false,
            fontSize: 'md',
            align: 'left',
            fillColor: 'default',
            textColor: 'not-a-colour',
            width: 99999,
            minHeight: 0,
            unknown: true,
          },
        },
        {
          ...NODES[1],
          style: { italic: true, width: 10, minHeight: 99999, fillColor: 'rose' },
        },
      ],
    })
    expect(saved.result.ok).toBe(true)
    if (!saved.result.ok) return
    expect(saved.result.value.map.nodes[0].style).toEqual({ width: 720 })
    expect(saved.result.value.map.nodes[1].style).toEqual({ italic: true, width: 160, minHeight: 2000, fillColor: 'rose' })
  })

  it('gives a map created without nodes a real root, so it lists and loads', async () => {
    // The library's "new map" button calls create with no nodes. Writing an
    // empty node list used to produce a file decode() rejects: the new map did
    // not appear in the list and opening it answered "no such map".
    const response = await call({ action: 'create', workspaceId: 'ws-a', title: 'Blank' })
    expect(response.result.ok).toBe(true)
    if (!response.result.ok) return
    const map = response.result.value.map
    expect(map.nodes).toHaveLength(1)
    expect(map.nodes[0]).toMatchObject({ title: '', parentId: null, order: 0, collapsed: false, source: null })
    expect(typeof map.nodes[0].id).toBe('string')
    expect(map.nodes[0].id).not.toBe('')

    const listed = await call({ action: 'list', workspaceId: 'ws-a' })
    expect(listed.result.ok).toBe(true)
    if (!listed.result.ok) return
    const summary = listed.result.value.maps.find((entry: { id: string }) => entry.id === map.id)
    expect(summary).toMatchObject({ id: map.id, title: 'Blank', nodeCount: 1 })

    const loaded = await call({ action: 'load', workspaceId: 'ws-a', id: map.id })
    expect(loaded.result.ok).toBe(true)
    if (!loaded.result.ok) return
    expect(loaded.result.value.map.nodes).toEqual(map.nodes)
  })

  it('refuses an invalid tree at create time', async () => {
    const response = await call({
      action: 'create',
      workspaceId: 'ws-a',
      title: 'x',
      nodes: [NODES[0], { ...NODES[1], parentId: null }],
    })
    expect(response.result.ok).toBe(false)
    if (response.result.ok) return
    expect(response.result.error.code).toBe('mind-map/invalid-tree')
  })

  it('refuses a tree whose parent is missing', async () => {
    const id = await create()
    const response = await call({
      action: 'save',
      workspaceId: 'ws-a',
      id,
      title: 'x',
      nodes: [NODES[0], { ...NODES[1], parentId: 'ghost' }],
    })
    expect(response.result.ok).toBe(false)
    if (response.result.ok) return
    expect(response.result.error.code).toBe('mind-map/invalid-tree')
  })

  it('refuses a tree with two roots', async () => {
    const id = await create()
    const response = await call({
      action: 'save',
      workspaceId: 'ws-a',
      id,
      title: 'x',
      nodes: [NODES[0], { ...NODES[1], parentId: null }],
    })
    expect(response.result.ok).toBe(false)
    if (response.result.ok) return
    expect(response.result.error.code).toBe('mind-map/invalid-tree')
  })

  it('hides an archived map from the default list and restores it on request', async () => {
    const id = await create('Archivable')
    await call({ action: 'archive', workspaceId: 'ws-a', id, archived: true })
    const hidden = await call({ action: 'list', workspaceId: 'ws-a' })
    expect(hidden.result.ok).toBe(true)
    if (!hidden.result.ok) return
    expect(hidden.result.value.maps.some((map: { id: string }) => map.id === id)).toBe(false)

    const shown = await call({ action: 'list', workspaceId: 'ws-a', includeArchived: true })
    expect(shown.result.ok).toBe(true)
    if (!shown.result.ok) return
    expect(shown.result.value.maps.some((map: { id: string }) => map.id === id)).toBe(true)
  })

  it('does not leak a map into another workspace', async () => {
    const id = await create('Private')
    const response = await call({ action: 'load', workspaceId: 'ws-b', id })
    expect(response.result.ok).toBe(false)
    if (response.result.ok) return
    expect(response.result.error.code).toBe('mind-map/not-found')
  })

  it('deletes a map', async () => {
    const id = await create('Doomed')
    const removed = await call({ action: 'delete', workspaceId: 'ws-a', id })
    expect(removed.result.ok).toBe(true)
    const loaded = await call({ action: 'load', workspaceId: 'ws-a', id })
    expect(loaded.result.ok).toBe(false)
    if (loaded.result.ok) return
    expect(loaded.result.error.code).toBe('mind-map/not-found')
  })

  it('rejects a wrong method and a malformed payload', async () => {
    const wrongMethod = await call({ action: 'list', workspaceId: 'ws-a' }, 'other-endpoint')
    expect(wrongMethod.result.ok).toBe(false)
    if (!wrongMethod.result.ok) expect(wrongMethod.result.error.code).toBe('mind-map/bad-request')

    const wrongPayload = await call({ action: 'nope' })
    expect(wrongPayload.result.ok).toBe(false)
    if (!wrongPayload.result.ok) expect(wrongPayload.result.error.code).toBe('mind-map/bad-request')
  })

  it('enforces the JSON content type', async () => {
    const response = await route.fetch(new Request('http://x/api/mind-map', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{}',
    }))
    expect(response.status).toBe(415)
  })

  it('refuses a workspace id that would escape the store directory', async () => {
    const response = await call({ action: 'load', workspaceId: '../../etc', id: 'passwd' })
    expect(response.result.ok).toBe(false)
  })

  it('returns the reply text together with the session-title snapshot', async () => {
    const original = route
    route = createExecuteRoute(
      async () => store,
      async () => null,
      async () => ({ markdown: '## 结论\n- 条目', title: '会话标题', seq: 7, cwd: null }),
    )
    try {
      const response = await call({ action: 'reply', sessionId: 's1', messageId: 'm1' })
      expect(response.result.ok).toBe(true)
      if (!response.result.ok) return
      expect(response.result.value).toMatchObject({
        markdown: '## 结论\n- 条目',
        title: '会话标题',
        seq: 7,
      })
    } finally {
      route = original
    }
  })
})
