/**
 * The import dialog: paste an outline, preview the real hierarchy, confirm.
 *
 * The requirement is specific about the preview being a gate, not decoration:
 * "导入先预览层级和节点数，确认后才创建". So the dialog parses locally, draws
 * the tree it parsed, and only calls the Host on confirm.
 */

import { useMemo, useState } from 'react'
import { LIMITS, type OutlineEntry, type OutlineParseOptions } from '../types.js'
import { parseOutline } from '../outline.js'
import { nodesFromOutline } from './tree.js'
import type { ClientApi } from './api.js'
import type { Translate } from './text.js'
import { Modal } from './ui.js'

/** Props for both import flows. */
export interface ImportDialogProps {
  readonly api: ClientApi
  readonly t: Translate
  readonly workspaceId: string | undefined
  readonly onClose: () => void
  readonly onCreated: (id: string) => void
  /**
   * Text to import immediately, when the dialog was opened from a reply rather
   * than from the paste button. The field stays editable either way.
   */
  readonly initialText?: string
  /** Title for the map; defaults to the outline's root when omitted. */
  readonly initialTitle?: string
  /** Where the imported nodes came from, stamped onto every created node. */
  readonly source?: { readonly sessionId: string; readonly messageId: string; readonly seq: number | null }
  /** Heading shown instead of the paste title, for the reply flow. */
  readonly heading?: string
  /**
   * Root title supplied by the reply flow (the session-title snapshot). When
   * omitted, the pasted outline's first top-level entry becomes the root.
   */
  readonly rootTitle?: string
}

/** Draw one outline level, indented. */
function PreviewRows({ entry, depth }: { readonly entry: OutlineEntry; readonly depth: number }): React.JSX.Element {
  return (
    <>
      <div
        className={depth === 0 ? 'mm-preview__row mm-preview__row--root' : 'mm-preview__row'}
        style={{ paddingLeft: depth * 16 + 8 }}
      >
        <span className="mm-preview__bullet" aria-hidden="true">{depth === 0 ? '◆' : '·'}</span>
        <span>{entry.title}</span>
      </div>
      {entry.children.map((child, index) => (
        <PreviewRows key={`${child.title}-${String(index)}`} entry={child} depth={depth + 1} />
      ))}
    </>
  )
}

/**
 * The dialog.
 *
 * @param props - API, copy, target workspace, and the optional pre-filled text.
 * @returns the dialog.
 */
export function ImportDialog(props: ImportDialogProps): React.JSX.Element {
  const { t } = props
  const [text, setText] = useState(props.initialText ?? '')
  const [title, setTitle] = useState(props.initialTitle ?? '')
  const [previewed, setPreviewed] = useState(props.initialText !== undefined)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const parsed = useMemo(() => {
    if (text.trim() === '') return null
    const options: {
      rootTitle?: string
      overflowTitle?: string
    } = { overflowTitle: t('import.overflow') }
    if (props.rootTitle !== undefined && props.rootTitle.trim() !== '') {
      options.rootTitle = props.rootTitle.trim()
    }
    return parseOutline(text, options satisfies OutlineParseOptions)
  }, [props.rootTitle, t, text])

  /** Create the map from the parsed outline. */
  const confirm = async (): Promise<void> => {
    if (props.workspaceId === undefined || parsed === null || !parsed.ok || busy) return
    setBusy(true)
    setFailure(null)
    try {
      const nodes = nodesFromOutline(parsed.root)
      const withSource = props.source === undefined
        ? nodes
        : nodes.map((node) => ({ ...node, source: props.source ?? null }))
      const mapTitle = title.trim() === '' ? parsed.root.title.slice(0, LIMITS.mapTitle) : title.trim()
      const map = await props.api.create(props.workspaceId, mapTitle, withSource)
      props.onCreated(map.id)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
      setBusy(false)
    }
  }

  const canConfirm = props.workspaceId !== undefined && parsed !== null && parsed.ok && !busy

  return (
    <Modal
      title={props.heading ?? t('import.title')}
      onClose={props.onClose}
      closeLabel={t('canvas.close')}
      footer={
        <>
          {failure === null ? null : <span className="mm-hint mm-hint--error">{failure}</span>}
          <span className="mm-spacer" />
          <button type="button" className="mm-btn" onClick={props.onClose} disabled={busy}>{t('import.cancel')}</button>
          {previewed ? (
            <button type="button" className="mm-btn mm-btn--primary" onClick={() => { void confirm() }} disabled={!canConfirm}>
              {t('import.confirm')}
            </button>
          ) : (
            <button
              type="button"
              className="mm-btn mm-btn--primary"
              onClick={() => setPreviewed(true)}
              disabled={parsed === null || !parsed.ok}
            >
              {t('import.preview')}
            </button>
          )}
        </>
      }
    >
      {previewed && parsed !== null && parsed.ok ? (
        <>
          <div className="mm-field">
            <label className="mm-field__label" htmlFor="mm-import-title">{t('import.name')}</label>
            <input
              id="mm-import-title"
              className="mm-input"
              value={title}
              placeholder={parsed.root.title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={LIMITS.mapTitle}
            />
          </div>
          <div className="mm-preview__count">{t('import.previewTitle', { count: parsed.nodeCount })}</div>
          <div className="mm-preview" role="tree" aria-label={t('import.previewTitle', { count: parsed.nodeCount })}>
            <PreviewRows entry={parsed.root} depth={0} />
          </div>
          <div className="mm-hint">{t('import.previewHint')}</div>
        </>
      ) : (
        <>
          <label className="mm-sr" htmlFor="mm-import-text">{t('import.title')}</label>
          <textarea
            id="mm-import-text"
            value={text}
            placeholder={t('import.paste.placeholder')}
            onChange={(event) => { setText(event.target.value); setPreviewed(false) }}
            maxLength={LIMITS.paste}
          />
          {parsed === null ? null : parsed.ok ? (
            <div className="mm-hint">{t('import.previewTitle', { count: parsed.nodeCount })}</div>
          ) : (
            <div className="mm-hint mm-hint--error">
              {parsed.reason === 'prose' ? t('import.prose') : parsed.message}
            </div>
          )}
        </>
      )}
    </Modal>
  )
}
