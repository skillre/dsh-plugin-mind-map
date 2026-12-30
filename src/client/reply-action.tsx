/**
 * The "turn this reply into a map" action on a finished assistant message.
 *
 * The requirement calls this an *import entry*, not a second main entrance: the
 * sidebar is how you find maps, this is how one specific reply becomes one. So
 * the action reads the reply's text, shows the same hierarchy preview the paste
 * flow uses, and only creates on confirm.
 *
 * The reply text comes from the Host, not from the DOM: the session log is the
 * source of truth, and a component must not scrape another plugin's markup.
 */

import { useCallback, useState } from 'react'
import type { ClientApi } from './api.js'
import type { ClientLocaleLike } from './contracts.js'
import { ImportDialog } from './import-dialog.js'
import type { Translate } from './text.js'
import { MapGlyph, StyleHost } from './ui.js'

/** The props the chat slot hands this action. */
export interface ReplyActionProps {
  /** Durable identity of the assistant message. */
  readonly messageId: string
  /** The session the message belongs to, supplied by the slot's inject. */
  readonly sessionId: string
  readonly api: ClientApi
  readonly t: Translate
  readonly locale: ClientLocaleLike
  /** The workspace this session belongs to, resolved by the caller from the registry. */
  readonly workspaceId: string | undefined
  /** Open a freshly created map on the canvas. */
  readonly openCreated: (workspaceId: string, mapId: string, sessionId: string) => void
}

/**
 * The action button plus its dialog.
 *
 * @param props - the message identity, API, and copy.
 * @returns the button, and the dialog once opened.
 */
export function ReplyAction(props: ReplyActionProps): React.JSX.Element {
  const { t, api } = props
  const [pending, setPending] = useState<
    | { readonly kind: 'idle' }
    | { readonly kind: 'loading' }
    | {
      readonly kind: 'ready'
      readonly text: string
      readonly title: string | null
      readonly seq: number | null
      readonly workspaceId: string | null
    }
    | { readonly kind: 'empty' }
    | { readonly kind: 'failed'; readonly message: string }
  >({ kind: 'idle' })

  /** Read the reply, then open the preview. */
  const start = useCallback(async (): Promise<void> => {
    setPending({ kind: 'loading' })
    try {
      const reply = await api.reply(props.sessionId, props.messageId)
      if (reply.markdown.trim() === '') {
        setPending({ kind: 'empty' })
        return
      }
      setPending({
        kind: 'ready',
        text: reply.markdown,
        title: reply.title,
        seq: reply.seq,
        workspaceId: props.workspaceId ?? null,
      })
    } catch (error) {
      setPending({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
    }
  }, [api, props.messageId, props.sessionId])

  return (
    <>
      <StyleHost />
      <button
        type="button"
        className="mm-btn mm-btn--sm mm-btn--ghost mm-replyAction"
        title={t('import.fromReply')}
        onClick={() => { void start() }}
        disabled={pending.kind === 'loading'}
      >
        <MapGlyph size={14} />
        {t('import.fromReply')}
      </button>

      {pending.kind === 'empty' ? (
        <span className="mm-hint" role="status">{t('import.replyEmpty')}</span>
      ) : null}
      {pending.kind === 'failed' ? (
        <span className="mm-hint mm-hint--error" role="status">{pending.message}</span>
      ) : null}

      {pending.kind === 'ready' ? (
        <ImportDialog
          api={api}
          t={t}
          workspaceId={pending.workspaceId ?? undefined}
          onClose={() => setPending({ kind: 'idle' })}
          initialText={pending.text}
          rootTitle={pending.title?.trim() || t('import.untitledSession')}
          heading={t('import.replyTitle')}
          source={{ sessionId: props.sessionId, messageId: props.messageId, seq: pending.seq }}
          onCreated={(id) => {
            setPending({ kind: 'idle' })
            if (pending.workspaceId !== null) props.openCreated(pending.workspaceId, id, props.sessionId)
          }}
        />
      ) : null}
    </>
  )
}
