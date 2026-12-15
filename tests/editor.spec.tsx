/**
 * Hooks-level tests for editing history and saving.
 *
 * These cover the state machine the canvas relies on but cannot exercise with
 * its small synchronous stub: debounced autosave, an edit arriving while a save
 * is in flight, switching maps mid-edit, and flushing on unmount.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useEditor } from '../src/client/editor.js'
import type { ClientApi } from '../src/client/api.js'
import { addChild, childrenOf, nodesFromOutline, rename, rootOf, type MapState } from '../src/client/tree.js'
import type { MindMap } from '../src/types.js'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

/** Resolve all pending microtasks inside React's act(). */
async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

/** A deferred promise controlled by the test. */
function deferred<T>(): {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
  readonly reject: (reason: unknown) => void
} {
  let resolve: (value: T) => void = () => {}
  let reject: (reason: unknown) => void = () => {}
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

/** A map payload with a simple Root → A tree. */
function payload(id: string, title: string, nodes?: MindMap['nodes']): MindMap {
  return {
    id,
    workspaceId: 'ws-a',
    title,
    nodes: nodes ?? nodesFromOutline({
      title: 'Root',
      note: '',
      children: [{ title: 'A', note: '', children: [] }],
    }),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archived: false,
  }
}

/** An API stub whose load/save responses the test can override. */
function makeApi(overrides: Partial<ClientApi> = {}): ClientApi {
  return {
    list: vi.fn(async () => ({ maps: [] })),
    workspace: vi.fn(async () => ({ workspaceId: 'ws-a', maps: [] })),
    load: vi.fn(async (_workspaceId: string, id: string) => payload(id, id === 'map-1' ? 'Map one' : 'Map two')),
    create: vi.fn(async (workspaceId: string, title: string, nodes?: MindMap['nodes']) => ({ ...payload('new', title, nodes), workspaceId })),
    save: vi.fn(async (workspaceId: string, id: string, title: string, nodes: MindMap['nodes']) => ({ ...payload(id, title, nodes), workspaceId })),
    rename: vi.fn(async (workspaceId: string, id: string, title: string) => ({ ...payload(id, title), workspaceId })),
    archive: vi.fn(async (workspaceId: string, id: string, _archived: boolean) => ({ ...payload(id, id), workspaceId })),
    remove: vi.fn(async (_workspaceId: string, id: string) => ({ removed: id })),
    reply: vi.fn(async () => ({ markdown: '', title: null, seq: null, cwd: null })),
    ...overrides,
  }
}

/** The root's id in a state. */
function rootIdOf(state: MapState | null): string {
  return state === null ? '' : (rootOf(state.nodes)?.id ?? '')
}

describe('the editor hook', () => {
  it('undoes and redoes gestures and drops redo after a new edit', async () => {
    const api = makeApi()
    const { result } = renderHook(() => useEditor(api, 'ws-a', 'map-1'))
    await flush()
    expect(result.current.state?.id).toBe('map-1')
    expect(result.current.canUndo).toBe(false)
    expect(result.current.canRedo).toBe(false)

    const added = addChild(result.current.state as MapState, rootIdOf(result.current.state), '新分支').state
    act(() => { result.current.commit(added) })
    expect(result.current.state?.nodes).toHaveLength(3)
    expect(result.current.canUndo).toBe(true)

    act(() => { result.current.undo() })
    expect(result.current.state?.nodes).toHaveLength(2)
    expect(result.current.canUndo).toBe(false)
    expect(result.current.canRedo).toBe(true)

    act(() => { result.current.redo() })
    expect(result.current.state?.nodes).toHaveLength(3)
    expect(result.current.canRedo).toBe(false)

    act(() => { result.current.undo() })
    const renamed = rename(result.current.state as MapState, rootIdOf(result.current.state), '新的根')
    act(() => { result.current.commit(renamed) })
    expect(result.current.canRedo).toBe(false)
    const before = result.current.state
    act(() => { result.current.redo() })
    // With an empty future stack redo is a no-op.
    expect(result.current.state).toBe(before)
  })

  it('coalesces a map-title typing burst into one history step', async () => {
    const api = makeApi()
    const { result } = renderHook(() => useEditor(api, 'ws-a', 'map-1'))
    await flush()

    act(() => {
      result.current.setTitle('M')
      result.current.setTitle('Ma')
      result.current.setTitle('Map')
    })
    expect(result.current.state?.title).toBe('Map')
    expect(result.current.canUndo).toBe(true)
    act(() => { result.current.finishTitleEdit() })

    act(() => { result.current.undo() })
    expect(result.current.state?.title).toBe('Map one')
    expect(result.current.canUndo).toBe(false)
    expect(result.current.canRedo).toBe(true)

    act(() => { result.current.redo() })
    expect(result.current.state?.title).toBe('Map')

    // A new focus session opens a fresh history entry rather than extending
    // the previous coalesced burst.
    act(() => { result.current.setTitle('Map two') })
    act(() => { result.current.undo() })
    expect(result.current.state?.title).toBe('Map')
  })

  it('drops a title history step when typing returns to the original text', async () => {
    const api = makeApi()
    const { result } = renderHook(() => useEditor(api, 'ws-a', 'map-1'))
    await flush()
    act(() => { result.current.setTitle('M') })
    act(() => { result.current.setTitle('Map one') })
    expect(result.current.state?.title).toBe('Map one')
    act(() => { result.current.finishTitleEdit() })
    expect(result.current.canUndo).toBe(false)
    act(() => { result.current.undo() })
    expect(result.current.state?.title).toBe('Map one')
  })

  it('does not record no-op commits or same-title keystrokes', async () => {
    const api = makeApi()
    const { result } = renderHook(() => useEditor(api, 'ws-a', 'map-1'))
    await flush()
    const before = result.current.state
    act(() => {
      result.current.commit(before as MapState)
      result.current.setTitle('Map one')
    })
    expect(result.current.canUndo).toBe(false)
    expect(result.current.dirty).toBe(false)
    expect(result.current.state).toBe(before)
  })

  it('flushes the last debounced edit when the canvas unmounts', async () => {
    const api = makeApi()
    const { result, unmount } = renderHook(() => useEditor(api, 'ws-a', 'map-1'))
    await flush()
    const next = addChild(result.current.state as MapState, rootIdOf(result.current.state), '离页前的编辑').state
    act(() => { result.current.commit(next) })
    expect(api.save).not.toHaveBeenCalled()

    // Still inside the 700 ms debounce window: only the unmount cleanup can
    // save this document. The old cleanup captured dirty=false from mount and
    // dropped it.
    unmount()
    await flush()
    expect(api.save).toHaveBeenCalledTimes(1)
    const call = (api.save as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call?.[0]).toBe('ws-a')
    expect(call?.[1]).toBe('map-1')
    expect((call?.[3] as MindMap['nodes']).some((node) => node.title === '离页前的编辑')).toBe(true)
  })

  it('does not mark newer edits saved when an older save resolves', async () => {
    const first = deferred<MindMap>()
    const second = deferred<MindMap>()
    const save = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const api = makeApi({ save: save as unknown as ClientApi['save'] })
    const { result } = renderHook(() => useEditor(api, 'ws-a', 'map-1'))
    await flush()

    const added = addChild(result.current.state as MapState, rootIdOf(result.current.state), 'B').state
    act(() => { result.current.commit(added) })
    await act(async () => {
      vi.advanceTimersByTime(701)
      await Promise.resolve()
    })
    expect(save).toHaveBeenCalledTimes(1)

    // Edit again while save #1 is still on the wire.
    const renamed = rename(result.current.state as MapState, rootIdOf(result.current.state), 'Root v2')
    act(() => { result.current.commit(renamed) })
    expect(result.current.dirty).toBe(true)
    expect(result.current.save.state).not.toBe('saved')

    first.resolve(payload('map-1', 'Map one', added.nodes))
    await flush()
    // The older snapshot was written, but the newest edit was not.
    expect(result.current.dirty).toBe(true)
    expect(result.current.save.state).not.toBe('saved')

    await act(async () => {
      vi.advanceTimersByTime(701)
      await Promise.resolve()
    })
    expect(save).toHaveBeenCalledTimes(2)
    const secondCall = save.mock.calls[1]
    expect((secondCall?.[3] as MindMap['nodes']).find((node) => node.parentId === null)?.title).toBe('Root v2')

    second.resolve(payload('map-1', 'Map one', renamed.nodes))
    await flush()
    expect(result.current.dirty).toBe(false)
    expect(result.current.save.state).toBe('saved')
  })

  it('flushes unsaved work when switching maps and keeps old saves out of the new status', async () => {
    const oldSave = deferred<MindMap>()
    const save = vi.fn().mockReturnValueOnce(oldSave.promise)
    const api = makeApi({ save: save as unknown as ClientApi['save'] })
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useEditor(api, 'ws-a', id),
      { initialProps: { id: 'map-1' } },
    )
    await flush()
    expect(result.current.state?.id).toBe('map-1')

    const edited = rename(result.current.state as MapState, rootIdOf(result.current.state), '未保存的标题')
    act(() => { result.current.commit(edited) })
    // Switch before the debounce fires — the old document must still be sent.
    rerender({ id: 'map-2' })
    await flush()
    expect(api.load).toHaveBeenLastCalledWith('ws-a', 'map-2')
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]?.[1]).toBe('map-1')
    expect(result.current.state?.id).toBe('map-2')
    expect(result.current.canUndo).toBe(false)

    // The stale save resolves after the switch: it must not mark map-2 saved.
    oldSave.resolve(payload('map-1', 'Map one', edited.nodes))
    await flush()
    expect(result.current.state?.id).toBe('map-2')
    expect(result.current.save.state).not.toBe('saved')
    expect(result.current.dirty).toBe(false)

    // Editing map-2 from a clean state still queues its own save.
    const map2Child = addChild(result.current.state as MapState, rootIdOf(result.current.state), 'map2 child').state
    act(() => { result.current.commit(map2Child) })
    await act(async () => {
      vi.advanceTimersByTime(701)
      await Promise.resolve()
    })
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1]?.[1]).toBe('map-2')
    expect(childrenOf(map2Child.nodes, rootIdOf(map2Child)).map((node) => node.title)).toEqual(['A', 'map2 child'])
  })

  it('keeps the edit when a save fails and retries the newest snapshot', async () => {
    const save = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(payload('map-1', 'Map one'))
    const api = makeApi({ save: save as unknown as ClientApi['save'] })
    const { result } = renderHook(() => useEditor(api, 'ws-a', 'map-1'))
    await flush()

    const edited = rename(result.current.state as MapState, rootIdOf(result.current.state), '保留这次编辑')
    act(() => { result.current.commit(edited) })
    await act(async () => {
      vi.advanceTimersByTime(701)
      await Promise.resolve()
    })
    await flush()
    expect(result.current.save.state).toBe('failed')
    expect(result.current.save.message).toBe('offline')
    expect(result.current.dirty).toBe(true)
    expect(result.current.state?.nodes.find((node) => node.parentId === null)?.title).toBe('保留这次编辑')

    act(() => { result.current.retry() })
    await flush()
    expect(save).toHaveBeenCalledTimes(2)
    expect(result.current.save.state).toBe('saved')
    expect(result.current.dirty).toBe(false)
    expect(result.current.state?.nodes.find((node) => node.parentId === null)?.title).toBe('保留这次编辑')
  })
})
