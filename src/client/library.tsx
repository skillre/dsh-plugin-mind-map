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
 * - "empty list offers New and Paste" — the empty state carries a small
 *   illustration, both actions, and a keyboard hint, instead of repeating the
 *   toolbar that sits above it.
 *
 * Layout: the tab is often a narrow column, but the host lets the user drag it
 * much wider. Content therefore lives in a centred, width-capped column and the
 * card list switches to a grid through a container query; nothing stretches
 * across a maximised panel any more.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { MindMapSummary } from '../types.js'
import { LIMITS } from '../types.js'
import type { ClientApi } from './api.js'
import { MindMapApiError } from './api.js'
import type { ClientLocaleLike, SidebarRightTabInfo, UseSidebarRightTabInfo } from './contracts.js'
import { format, type Translate } from './text.js'
import { onMapsChanged } from './events.js'
import {
  CheckGlyph,
  CloseGlyph,
  EmptyMapArt,
  MapGlyph,
  MoreGlyph,
  OutlineGlyph,
  PlusGlyph,
  SearchGlyph,
  StyleHost,
  WarningGlyph,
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
export function LibraryPanel(props: LibraryProps): React.JSX.Element {
  const { api, t, context } = props
  const [load, setLoad] = useState<Load>({ status: 'idle' })
  const [query, setQuery] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [importing, setImporting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [menuFor, setMenuFor] = useState<{ id: string; x: number; y: number } | null>(null)
  const alive = useRef(true)
  // The tab body stays mounted while the canvas owns the main panel. Reading
  // the framework's tab info lets the list refresh when it becomes visible
  // again — otherwise a title edited on the canvas would stay stale here.
  const tabInfo: SidebarRightTabInfo | undefined = props.useTabInfo()
  const tabVisible = tabInfo?.tab.visible ?? true
  const wasVisible = useRef(tabVisible)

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
  useEffect(() => onMapsChanged(() => { void refresh() }), [refresh])
  useEffect(() => {
    const was = wasVisible.current
    wasVisible.current = tabVisible
    if (tabVisible && !was) void refresh()
  }, [refresh, tabVisible])

  const maps = load.status === 'ready' ? load.maps : []
  const hasMaps = maps.length > 0
  const archivedCount = maps.filter((map) => map.archived).length
  const atLimit = maps.length >= LIMITS.mapsPerWorkspace

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return maps.filter((map) => {
      if (!showArchived && map.archived) return false
      if (needle === '') return true
      return map.title.toLowerCase().includes(needle)
    })
  }, [maps, query, showArchived])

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
      const map = await api.create(workspaceId, t('canvas.untitledMap'))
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
      <header className="mm-library__head">
        <div className="mm-library__brand">
          <span className="mm-library__mark" aria-hidden="true"><MapGlyph size={17} /></span>
          <div className="mm-library__heading">
            <span className="mm-library__title">{t('library.title')}</span>
            <span className="mm-library__subtitle">{t('library.subtitle')}</span>
          </div>
        </div>
        {hasMaps ? (
          <span className="mm-count" title={format(t('library.count'), { count: maps.length })}>
            {String(maps.length)}
          </span>
        ) : null}
      </header>

      <div className="mm-library__body">
        <div className="mm-library__inner">
          {workspaceId === undefined ? (
            <div className="mm-notice mm-notice--info">
              <span className="mm-notice__icon" aria-hidden="true"><MapGlyph size={15} /></span>
              <span>{t('library.noWorkspace')}</span>
            </div>
          ) : load.status === 'loading' || load.status === 'idle' ? (
            <>
              <div className="mm-library__loading" role="status">
                <span className="mm-spinner" aria-hidden="true" />
                <span>{t('library.loading')}</span>
              </div>
              <div className="mm-skeletons" aria-hidden="true">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="mm-skeleton">
                    <span className="mm-skeleton__mark" />
                    <span className="mm-skeleton__lines">
                      <span className="mm-skeleton__line" />
                      <span className="mm-skeleton__line mm-skeleton__line--short" />
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : load.status === 'failed' ? (
            <div className="mm-state mm-state--error" role="alert">
              <span className="mm-state__icon" aria-hidden="true"><WarningGlyph size={18} /></span>
              <div className="mm-state__copy">
                <div className="mm-state__text">{format(t('library.error'), { message: load.message })}</div>
                <div className="mm-state__actions">
                  <button type="button" className="mm-btn mm-btn--sm" onClick={() => { void refresh() }}>
                    {t('library.retry')}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {hasMaps ? (
                <div className="mm-library__tools">
                  <div className="mm-search">
                    <span className="mm-search__icon" aria-hidden="true"><SearchGlyph size={15} /></span>
                    <label className="mm-sr" htmlFor="mm-library-search">{t('library.search')}</label>
                    <input
                      id="mm-library-search"
                      className="mm-input mm-search__input"
                      placeholder={t('library.search')}
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      onKeyDown={(event) => { if (event.key === 'Escape') setQuery('') }}
                    />
                    {query === '' ? null : (
                      <button
                        type="button"
                        className="mm-search__clear"
                        aria-label={t('library.clearSearch')}
                        title={t('library.clearSearch')}
                        onClick={() => setQuery('')}
                      >
                        <CloseGlyph size={13} />
                      </button>
                    )}
                  </div>
                  <div className="mm-library__actions">
                    <button
                      type="button"
                      className="mm-btn mm-btn--primary mm-library__new"
                      onClick={() => { void createBlank() }}
                      disabled={workspaceId === undefined || busy || atLimit}
                    >
                      <PlusGlyph size={14} />
                      {t('library.new')}
                    </button>
                    <button
                      type="button"
                      className="mm-btn"
                      onClick={() => setImporting(true)}
                      disabled={workspaceId === undefined}
                    >
                      <OutlineGlyph size={14} />
                      {t('library.paste')}
                    </button>
                  </div>
                </div>
              ) : null}

              {hasMaps && archivedCount > 0 ? (
                <label className="mm-library__toggle">
                  <input
                    type="checkbox"
                    className="mm-toggle__input"
                    checked={showArchived}
                    onChange={(event) => setShowArchived(event.target.checked)}
                  />
                  <span className="mm-toggle__box" aria-hidden="true"><CheckGlyph size={11} /></span>
                  <span>
                    {showArchived ? t('library.hideArchived') : `${t('library.showArchived')} (${archivedCount})`}
                  </span>
                </label>
              ) : null}

              {!hasMaps ? (
                <div className="mm-empty">
                  <div className="mm-empty__art"><EmptyMapArt /></div>
                  <div className="mm-empty__title">{t('library.empty.title')}</div>
                  <p className="mm-empty__body">{t('library.empty.body')}</p>
                  <div className="mm-empty__actions">
                    <button
                      type="button"
                      className="mm-btn mm-btn--primary"
                      onClick={() => { void createBlank() }}
                      disabled={busy || atLimit}
                    >
                      <PlusGlyph size={14} />
                      {t('library.new')}
                    </button>
                    <button type="button" className="mm-btn" onClick={() => setImporting(true)}>
                      <OutlineGlyph size={14} />
                      {t('library.paste')}
                    </button>
                  </div>
                  <div className="mm-empty__tip">
                    <span><kbd>Tab</kbd> {t('canvas.child')}</span>
                    <span className="mm-empty__tipDot" aria-hidden="true">·</span>
                    <span><kbd>Enter</kbd> {t('canvas.sibling')}</span>
                  </div>
                </div>
              ) : filtered.length === 0 && query.trim() !== '' ? (
                <div className="mm-empty mm-empty--search">
                  <div className="mm-empty__icon" aria-hidden="true"><SearchGlyph size={20} /></div>
                  <div className="mm-empty__title">{t('library.empty.search')}</div>
                  <button type="button" className="mm-btn mm-btn--sm" onClick={() => setQuery('')}>
                    {t('library.clearSearch')}
                  </button>
                </div>
              ) : filtered.length === 0 && archivedCount > 0 ? (
                <div className="mm-empty mm-empty--search">
                  <div className="mm-empty__icon" aria-hidden="true"><MapGlyph size={20} /></div>
                  <div className="mm-empty__title">{t('library.empty.archivedTitle')}</div>
                  <p className="mm-empty__body">
                    {format(t('library.empty.archivedBody'), { count: archivedCount })}
                  </p>
                  <button type="button" className="mm-btn mm-btn--sm" onClick={() => setShowArchived(true)}>
                    {t('library.showArchived')}
                  </button>
                </div>
              ) : (
                <div className="mm-library__list" role="list">
                  {filtered.map((map) => (
                    <div
                      key={map.id}
                      role="listitem"
                      className="mm-card"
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
                        <span className="mm-card__name">{map.title === '' ? t('canvas.untitledMap') : map.title}</span>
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
                        title={t('canvas.detail')}
                        onClick={(event) => {
                          event.stopPropagation()
                          const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
                          setMenuFor({ id: map.id, x: rect.left, y: rect.bottom + 4 })
                        }}
                      >
                        <MoreGlyph />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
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
}): React.JSX.Element {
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
      <div className="mm-menu__sep" aria-hidden="true" />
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
  readonly children: ReactNode
}): React.JSX.Element {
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
