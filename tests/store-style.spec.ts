import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MindMapStore } from '../src/store.js'
import type { MindNode, NodeStyle } from '../src/types.js'

const ROOT: MindNode = {
  id: 'root',
  title: 'Root',
  note: '',
  parentId: null,
  order: 0,
  collapsed: false,
  source: null,
}

describe('node style persistence', () => {
  let dir: string | null = null

  afterEach(async () => {
    if (dir !== null) await rm(dir, { recursive: true, force: true })
    dir = null
  })

  async function store(): Promise<MindMapStore> {
    dir = await mkdtemp(join(tmpdir(), 'mm-style-'))
    const instance = new MindMapStore({ root: dir })
    await instance.open()
    return instance
  }

  it('round-trips valid style and size fields through create, load and save', async () => {
    const instance = await store()
    const child: MindNode = {
      id: 'child',
      title: 'Child',
      note: 'detail',
      parentId: 'root',
      order: 0,
      collapsed: false,
      source: null,
      style: { italic: true, width: 480, fillColor: 'blue' },
    }
    const map = await instance.create('ws-style', 'Styled', [
      { ...ROOT, style: { bold: true, textColor: 'accent', align: 'center', minHeight: 180 } },
      child,
    ])
    expect(map.nodes[0]?.style).toEqual({ bold: true, textColor: 'accent', align: 'center', minHeight: 180 })
    expect(map.nodes[1]?.style).toEqual({ italic: true, width: 480, fillColor: 'blue' })

    const loaded = await instance.load('ws-style', map.id)
    expect(loaded?.nodes[1]?.style).toEqual({ italic: true, width: 480, fillColor: 'blue' })

    const saved = await instance.save('ws-style', map.id, map.title, loaded?.nodes.map((node) => (
      node.id === 'child' ? { ...node, style: { ...node.style, strike: true, width: 720 } } : node
    )) ?? [])
    expect(saved.nodes[1]?.style).toEqual({ italic: true, strike: true, width: 720, fillColor: 'blue' })
    const reloaded = await instance.load('ws-style', map.id)
    expect(reloaded?.nodes[0]?.style).toEqual({ bold: true, textColor: 'accent', align: 'center', minHeight: 180 })
    expect(reloaded?.nodes[1]?.style).toEqual({ italic: true, strike: true, width: 720, fillColor: 'blue' })
  })

  it('opens old maps without style and drops default/unknown style fields', async () => {
    const instance = await store()
    const old = await instance.create('ws-style', 'Old', [ROOT, {
      id: 'child', title: 'Child', note: '', parentId: 'root', order: 0, collapsed: false, source: null,
    }])
    const loadedOld = await instance.load('ws-style', old.id)
    expect(loadedOld?.nodes[0]?.style).toBeUndefined()
    expect(loadedOld?.nodes[1]?.style).toBeUndefined()

    const dirty = await instance.create('ws-style', 'Dirty', [
      {
        ...ROOT,
        style: {
          bold: false,
          fontSize: 'md',
          align: 'left',
          fillColor: 'default',
          minHeight: 0,
          width: 99999,
          textColor: 'not-a-colour',
          unknown: true,
        } as unknown as NodeStyle,
      },
      {
        id: 'child', title: 'Child', note: '', parentId: 'root', order: 0, collapsed: false, source: null,
        style: { italic: true, fontSize: 'lg', align: 'right', fillColor: 'rose', minHeight: 99999, width: 10 },
      },
    ])
    expect(dirty.nodes[0]?.style).toEqual({ width: 720 })
    expect(dirty.nodes[1]?.style).toEqual({ italic: true, fontSize: 'lg', align: 'right', fillColor: 'rose', width: 160, minHeight: 2000 })
  })
})
