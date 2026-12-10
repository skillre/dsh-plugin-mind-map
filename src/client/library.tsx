/**
 * The right-sidebar library: the plugin's main entrance.
 *
 * Scope rules from the requirement, and how each is met:
 * - "maps belong to a workspace, not a session" — the list is keyed by the
 *   workspace the *session* belongs to, so switching sessions inside one
 *   workspace keeps the same library;
 * - "the narrow column finds a map; the wide canvas edits it" — this panel only
 *   lists, searches and creates; opening a map calls `ctx.layout.selectPanel`,
 *   which hands the editing to the `main` slot;
 * - "empty list offers New and Paste" — the empty state carries both.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MindMapSummary } from '../types.js'
import { LIMITS } from '../types.js'
import type { ClientApi } from './api.js'
import { MindMapApiError } from './api.js'
import type { ClientLocaleLike, UseSidebarRightTabInfo } from './contracts.js'
import { format, type Translate } from './text.js'
import {
  MapGlyph,
  MoreGlyph,
  PlusGlyph,
  SearchGlyph,
  StyleHost,
  formatWhen,
} from './ui.js'
import { ImportDialog } from './import-dialog.js'
import { openMapInCanvas } from './open-map.js'

/** How the library knows which workspace it is showing. */
export interface LibraryContext {
  /** The workspace whose maps the panel shows, or `undefined` while none claims the session. */
  readonly workspaceId: string | undefined
  /** The session this tab belongs to, so "back to the conversation" has a target. */
  readonly sessionId: string | undefined
}

/** Props a right-sidebar tab body receives from the plugin. */
export interface LibraryProps {
  readonly api: ClientApi
  readonly locale: ClientLocaleLike
  readonly t: Translate
  readonly context: LibraryContext
  readonly useTabInfo: UseSidebarRightTabInfo
  /** Select the wide canvas panel, or `null` to return to the conversation. */
  readonly selectPanel: (panelId: string | null) => void
}

/** Load state for the list. */
type Load =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly maps: readonly MindMapSummary[] }
  | { readonly status: 'failed'; readonly message: string }

/**
 * The library panel.
 *
 * @param props - the API, copy, workspace context, and panel navigation.
 * @returns the panel.
 */
export function LibraryPanel(props: LibraryProps): JSX.Element {
  const { api, t, context } = props
  const [load, setLoad] = useState<Load>({ status: 'idle' })
  const [query, setQuery] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [importing, setImporting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [menuFor, setMenuFor] = useState<{ id: string; x: number; y: number } | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const workspaceId = context.workspaceId

  /** Read the list from the Host. */
  const refresh = useCallback(async (): Promise<void> => {
    if (workspaceId === undefined) {
      setLoad({ status: 'ready', maps: [] })
      return
    }
    setLoad((current) => (current.status === 'ready' ? current : { status: 'loading' }))
    try {
      const result = await api.list(workspaceId, true)
      if (!alive.current) return
      setLoad({ status: 'ready', maps: result.maps })
    } catch (error) {
      if (!alive.current) return
      setLoad({ status: 'failed', message: errorText(error) })
    }
  }, [api, workspaceId])

  useEffect(() => { void refresh() }, [refresh])

  const filtered = useMemo(() => {
    if (load.status !== 'ready') return []
    const needle = query.trim().toLowerCase()
    return load.maps.filter((map) => {
      if (!showArchived && map.archived) return false
      if (needle === '') return true
      return map.title.toLowerCase().includes(needle)
    })
  }, [load, query, showArchived])

  const archivedCount = load.status === 'ready' ? load.maps.filter((map) => map.archived).length : 0

  /** Open one map on the wide canvas. */
  const open = useCallback((id: string): void => {
    if (workspaceId === undefined) return
    openMapInCanvas({
      selectPanel: props.selectPanel,
      workspaceId,
      mapId: id,
      sessionId: context.sessionId,
    })
  }, [context.sessionId, props.selectPanel, workspaceId])

  /** Create a blank map and open it. */
  const createBlank = useCallback(async (): Promise<void> => {
    if (workspaceId === undefined || busy) return
    setBusy(true)
    try {
      const map = await api.create(workspaceId, t('canvas.emptyNode'))
      await refresh()
      open(map.id)
    } catch (error) {
      setLoad({ status: 'failed', message: errorText(error) })
    } finally {
      if (alive.current) setBusy(false)
    }
  }, [api, busy, open, refresh, t, workspaceId])

  /** Archive or restore one map. */
  const setArchived = useCallback(async (id: string, archived: boolean): Promise<void> => {
    if (workspaceId === undefined) return
    try {
      await api.archive(workspaceId, id, archived)
      await refresh()
    } catch (error) {
      setLoad({ status: 'failed', message: errorText(error) })
    }
  }, [api, refresh, workspaceId])

  /** Delete one map after confirmation. */
  const remove = useCallback(async (id: string): Promise<void> => {
    if (workspaceId === undefined) return
    if (!window.confirm(t('library.delete.confirm'))) return
    try {
      await api.remove(workspaceId, id)
      await refresh()
    } catch (error) {
      setLoad({ status: 'failed', message: errorText(error) })
    }
  }, [api, refresh, t, workspaceId])

  return (
    <div className="mm-library mm-root">
      <StyleHost />
      <div className="mm-library__head">
        <span className="mm-card__glyph" aria-hidden="true"><MapGlyph size={18} /></span>
        <span className="mm-library__title">{t('library.title')}</span>
        <button
          type="button"
          className="mm-btn mm-btn--icon mm-btn--ghost"
          title={t('library.new')}
          aria-label={t('library.new')}
          onClick={() => { void createBlank() }}
          disabled={workspaceId === undefined || busy || load.status === 'ready' && load.maps.length >= LIMITS.mapsPerWorkspace}
        >
          <PlusGlyph />
        </button>
      </div>

      <div className="mm-library__tools">
        <label className="mm-sr" htmlFor="mm-library-search">{t('library.search')}</label>
        <div style={{ position: 'relative' }}>
          <span
            aria-hidden="true"
            style={{ position: 'absolute', left: 8, top: 7, color: 'var(--dsw-alias-label-secondary)', pointerEvents: 'none' }}
          >
            <SearchGlyph size={15} />
          </span>
          <input
            id="mm-library-search"
            className="mm-input"
            style={{ paddingLeft: 28 }}
            placeholder={t('library.search')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="mm-library__actions">
          <button type="button" className="mm-btn" onClick={() => { void createBlank() }} disabled={workspaceId === undefined || busy}>
            {t('library.new')}
          </button>
          <button type="button" className="mm-btn" onClick={() => setImporting(true)} disabled={workspaceId === undefined}>
            {t('library.paste')}
          </button>
        </div>
      </div>

      {archivedCount > 0 ? (
        <label className="mm-library__toggle">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(event) => setShowArchived(event.target.checked)}
          />
          {showArchived ? t('library.hideArchived') : `${t('library.showArchived')} (${String(archivedCount)})`}
        </label>
      ) : null}

      <div className="mm-library__list" role="list">
        {workspaceId === undefined ? (
          <div className="mm-notice">{t('library.noWorkspace')}</div>
        ) : load.status === 'loading' || load.status === 'idle' ? (
          <div className="mm-notice">{t('library.loading')}</div>
        ) : load.status === 'failed' ? (
          <div className="mm-notice mm-notice--error">
            {format(t('library.error'), { message: load.message })}
            <div style={{ marginTop: 8 }}>
              <button type="button" className="mm-btn" onClick={() => { void refresh() }}>{t('library.retry')}</button>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mm-empty">
            <div className="mm-empty__title">
              {query.trim() === '' ? t('library.empty.title') : t('library.empty.search')}
            </div>
            {query.trim() === '' ? (
              <>
                <div className="mm-empty__body">{t('library.empty.body')}</div>
                <div className="mm-empty__actions">
                  <button type="button" className="mm-btn mm-btn--primary" onClick={() => { void createBlank() }} disabled={busy}>
                    {t('library.new')}
                  </button>
                  <button type="button" className="mm-btn" onClick={() => setImporting(true)}>
                    {t('library.paste')}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        ) : (
          filtered.map((map) => (
            <div
              key={map.id}
              role="listitem"
              className="mm-card"
              aria-current={false}
              onClick={() => open(map.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  open(map.id)
                }
              }}
              tabIndex={0}
            >
              <span className="mm-card__glyph" aria-hidden="true"><MapGlyph size={16} /></span>
              <span className="mm-card__body">
                <span className="mm-card__name">{map.title === '' ? t('canvas.emptyNode') : map.title}</span>
                <span className="mm-card__meta">
                  {format(t('library.nodes'), { count: map.nodeCount })}
                  {' · '}
                  {format(t('library.updated'), { when: formatWhen(map.updatedAt, localeOf(props.locale)) })}
                </span>
              </span>
              {map.archived ? <span className="mm-card__tag">{t('library.archived')}</span> : null}
              <button
                type="button"
                className="mm-btn mm-btn--icon mm-btn--ghost mm-card__menu"
                aria-label={t('canvas.detail')}
                onClick={(event) => {
                  event.stopPropagation()
                  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
                  setMenuFor({ id: map.id, x: rect.left, y: rect.bottom + 4 })
                }}
              >
                <MoreGlyph />
              </button>
            </div>
          ))
        )}
      </div>

      {menuFor === null ? null : (
        <RowMenu
          map={load.status === 'ready' ? load.maps.find((entry) => entry.id === menuFor.id) : undefined}
          x={menuFor.x}
          y={menuFor.y}
          t={t}
          onClose={() => setMenuFor(null)}
          onArchive={(archived) => { void setArchived(menuFor.id, archived) }}
          onDelete={() => { void remove(menuFor.id) }}
        />
      )}

      {importing ? (
        <ImportDialog
          api={api}
          t={t}
          workspaceId={workspaceId}
          onClose={() => setImporting(false)}
          onCreated={(id) => {
            setImporting(false)
            void refresh()
            open(id)
          }}
        />
      ) : null}
    </div>
  )
}

/** The row's overflow menu. */
function RowMenu(props: {
  readonly map: MindMapSummary | undefined
  readonly x: number
  readonly y: number
  readonly t: Translate
  readonly onClose: () => void
  readonly onArchive: (archived: boolean) => void
  readonly onDelete: () => void
}): JSX.Element {
  const { t, map } = props
  const archived = map?.archived === true
  return (
    <MenuHost x={props.x} y={props.y} onClose={props.onClose}>
      <button
        type="button"
        role="menuitem"
        className="mm-menu__item"
        onClick={() => { props.onArchive(!archived); props.onClose() }}
      >
        {archived ? t('library.restore') : t('library.archive')}
      </button>
      <button
        type="button"
        role="menuitem"
        className="mm-menu__item mm-menu__item--danger"
        onClick={() => { props.onDelete(); props.onClose() }}
      >
        {t('library.delete')}
      </button>
    </MenuHost>
  )
}

/** A minimal anchored popup; the canvas's richer `Menu` is not needed here. */
function MenuHost(props: {
  readonly x: number
  readonly y: number
  readonly onClose: () => void
  readonly children: React.ReactNode
}): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const onDown = (event: PointerEvent): void => {
      if (ref.current !== null && !ref.current.contains(event.target as Node)) props.onClose()
    }
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') props.onClose() }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [props])
  return (
    <div
      className="mm-menu mm-root"
      style={{ left: Math.min(props.x, window.innerWidth - 180), top: Math.min(props.y, window.innerHeight - 120) }}
      role="menu"
      ref={ref}
    >
      {props.children}
    </div>
  )
}

/** The active locale id, for `Intl` formatting. */
function localeOf(locale: ClientLocaleLike): string {
  try {
    return locale.getSnapshot().active
  } catch {
    return 'en'
  }
}

/** A readable message for a thrown value. */
function errorText(error: unknown): string {
  if (error instanceof MindMapApiError) return error.message
  return error instanceof Error ? error.message : String(error)
}
