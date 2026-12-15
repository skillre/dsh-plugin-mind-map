import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ImportDialog } from '../src/client/import-dialog.js'
import { ReplyAction } from '../src/client/reply-action.js'
import type { ClientApi } from '../src/client/api.js'
import { format, zh, type Translate } from '../src/client/text.js'
import type { ClientLocaleLike } from '../src/client/contracts.js'
import type { MindMap, MindNode } from '../src/types.js'

afterEach(() => { cleanup() })

const t: Translate = (key, params) => format(zh[key], params)

function makeApi() {
  const create = vi.fn(async (_workspaceId: string, _title: string, _nodes?: readonly MindNode[]) => (
    { id: 'm1' } as MindMap
  ))
  const api = {
    create,
    reply: vi.fn(),
  } as unknown as ClientApi
  return { api, create }
}

const locale = {} as ClientLocaleLike

describe('importing a reply', () => {
  it('previews and creates the session title as the root, with sibling headings under it', async () => {
    const { api, create } = makeApi()
    const onCreated = vi.fn()
    render(
      <ImportDialog
        api={api}
        t={t}
        workspaceId="ws-a"
        onClose={() => {}}
        onCreated={onCreated}
        initialText={['## 结论', '### 证据', '- 数据', '## 下一步'].join('\n')}
        rootTitle="会话标题"
      />,
    )

    expect(await screen.findByText('会话标题')).toBeTruthy()
    expect(screen.getByText('结论')).toBeTruthy()
    expect(screen.getByText('下一步')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '创建导图' }))

    await waitFor(() => { expect(onCreated).toHaveBeenCalledWith('m1') })
    expect(create).toHaveBeenCalledTimes(1)
    const [, title, nodes] = create.mock.calls[0] as [string, string, readonly MindNode[]]
    expect(title).toBe('会话标题')
    const root = nodes.find((node) => node.parentId === null)
    expect(root).toMatchObject({ title: '会话标题', parentId: null })
    const topLevel = nodes.filter((node) => node.parentId === root?.id).map((node) => node.title)
    expect(topLevel).toEqual(['结论', '下一步'])
    const evidence = nodes.find((node) => node.title === '证据')
    expect(evidence?.parentId).toBe(nodes.find((node) => node.title === '结论')?.id)
  })

  it('passes the session-title snapshot from the reply action into the dialog', async () => {
    const { api, create } = makeApi()
    ;(api.reply as ReturnType<typeof vi.fn>).mockResolvedValue({
      markdown: ['## 结论', '### 证据', '- 数据'].join('\n'),
      title: '会话标题快照',
      seq: 12,
      cwd: null,
    })
    const openCreated = vi.fn()
    render(
      <ReplyAction
        messageId="msg-1"
        sessionId="session-1"
        api={api}
        t={t}
        locale={locale}
        workspaceId="ws-a"
        openCreated={openCreated}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '转为导图' }))
    expect(await screen.findByText('从回复导入')).toBeTruthy()
    expect(screen.getByText('会话标题快照')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '创建导图' }))

    await waitFor(() => { expect(openCreated).toHaveBeenCalledWith('ws-a', 'm1', 'session-1') })
    const [, title, nodes] = create.mock.calls[0] as [string, string, readonly MindNode[]]
    expect(title).toBe('会话标题快照')
    expect(nodes.find((node) => node.parentId === null)?.title).toBe('会话标题快照')
  })
})
