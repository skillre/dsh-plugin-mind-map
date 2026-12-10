/**
 * Small shared pieces: the style injection, glyphs, and the two overlay
 * primitives the plugin needs.
 *
 * The primitives are written here rather than imported: a Harness Client
 * package may not be loaded as a module by a plugin, and a throwing component
 * blanks the whole slot entry. These keep the behaviour users rely on — Escape
 * closes, focus returns, the backdrop dismisses — with the plugin's own markup.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { STYLES } from './styles.js'

/** Injects the stylesheet once per mount; unmounting removes it. */
export function StyleHost(): JSX.Element {
  return <style>{STYLES}</style>
}

/** One 16px line glyph, drawn with `currentColor`. */
export interface GlyphProps {
  readonly size?: number
}

/** A small mind-map glyph: one node branching into two. */
export function MapGlyph({ size = 16 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1" y="6.5" width="5" height="3" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="10" y="2.5" width="5" height="3" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="10" y="10.5" width="5" height="3" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6 8h2v-4h2M8 8v4h2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  )
}

/** A plus glyph. */
export function PlusGlyph({ size = 16 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** A left chevron, used for "back". */
export function BackGlyph({ size = 16 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** A magnifier. */
export function SearchGlyph({ size = 16 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="4.2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10.2 10.2L14 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

/** A chevron pointing right (collapsed) or down (expanded). */
export function ChevronGlyph({ size = 12, open }: GlyphProps & { open: boolean }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path
        d={open ? 'M2.5 4.5L6 8l3.5-3.5' : 'M4.5 2.5L8 6l-3.5 3.5'}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** A vertical ellipsis, for a row menu. */
export function MoreGlyph({ size = 16 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="3.5" r="1.1" fill="currentColor" />
      <circle cx="8" cy="8" r="1.1" fill="currentColor" />
      <circle cx="8" cy="12.5" r="1.1" fill="currentColor" />
    </svg>
  )
}

/** A close cross. */
export function CloseGlyph({ size = 16 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** A plus/minus pair for zoom, drawn as text so it scales with the control. */
export function ZoomGlyph({ plus }: { plus: boolean }): JSX.Element {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8.8 8.8L12 12" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d={plus ? 'M4 6h4M6 4v4' : 'M4 6h4'} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

/**
 * A modal dialog.
 *
 * Escape closes, the backdrop closes, and focus moves into the dialog on open
 * and back to whatever opened it on close — the behaviour a user expects from a
 * host dialog. Focus is trapped between the first and last focusable element so
 * Tab cannot escape into the page behind it.
 */
export function Modal(props: {
  readonly title: string
  readonly onClose: () => void
  readonly children: ReactNode
  readonly footer?: ReactNode
  readonly labelId?: string
}): JSX.Element {
  const dialog = useRef<HTMLDivElement | null>(null)
  const opener = useRef<Element | null>(null)

  useLayoutEffect(() => {
    opener.current = document.activeElement
    const node = dialog.current
    if (node !== null) {
      const first = node.querySelector<HTMLElement>(
        'input, textarea, button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      first?.focus()
    }
    return () => {
      const previous = opener.current
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        props.onClose()
        return
      }
      if (event.key !== 'Tab') return
      const node = dialog.current
      if (node === null) return
      const focusable = [...node.querySelectorAll<HTMLElement>(
        'input, textarea, button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((element) => element.offsetParent !== null)
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (first === undefined || last === undefined) return
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => { document.removeEventListener('keydown', onKeyDown, true) }
  }, [props])

  return (
    <div
      className="mm-modalBackdrop mm-root"
      onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose() }}
    >
      <div
        className="mm-modal"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        ref={dialog}
      >
        <div className="mm-modal__title">{props.title}</div>
        <div className="mm-modal__body">{props.children}</div>
        {props.footer === undefined ? null : <div className="mm-modal__foot">{props.footer}</div>}
      </div>
    </div>
  )
}

/** One row of a small popup menu. */
export interface MenuItem {
  readonly label: string
  readonly onSelect: () => void
  readonly danger?: boolean
  /** Draw a separator above this item. */
  readonly separated?: boolean
}

/**
 * A popup menu anchored to a point.
 *
 * Positioned `fixed` at the click point so it is never clipped by the canvas's
 * overflow, which is why the viewport cannot host it inline.
 */
export function Menu(props: {
  readonly x: number
  readonly y: number
  readonly items: readonly MenuItem[]
  readonly onClose: () => void
}): JSX.Element {
  const [position, setPosition] = useState({ x: props.x, y: props.y })
  const menu = useRef<HTMLDivElement | null>(null)

  // Keep the menu inside the window: a right-click near the bottom edge must not
  // open a menu the user cannot reach.
  useLayoutEffect(() => {
    const node = menu.current
    if (node === null) return
    const rect = node.getBoundingClientRect()
    const x = Math.min(props.x, window.innerWidth - rect.width - 8)
    const y = Math.min(props.y, window.innerHeight - rect.height - 8)
    if (x !== props.x || y !== props.y) setPosition({ x: Math.max(8, x), y: Math.max(8, y) })
  }, [props.x, props.y])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (menu.current !== null && !menu.current.contains(event.target as Node)) props.onClose()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        props.onClose()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [props])

  return (
    <div className="mm-menu mm-root" style={{ left: position.x, top: position.y }} ref={menu} role="menu">
      {props.items.map((item, index) => (
        <div key={`${item.label}-${String(index)}`}>
          {item.separated === true ? <div className="mm-menu__sep" /> : null}
          <button
            type="button"
            role="menuitem"
            className={item.danger === true ? 'mm-menu__item mm-menu__item--danger' : 'mm-menu__item'}
            onClick={() => { item.onSelect(); props.onClose() }}
          >
            {item.label}
          </button>
        </div>
      ))}
    </div>
  )
}

/** Format an ISO instant for the library row, in the user's locale. */
export function formatWhen(iso: string, locale: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const now = Date.now()
  const age = now - date.getTime()
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  try {
    if (age < minute) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'minute')
    if (age < hour) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-Math.round(age / minute), 'minute')
    if (age < day) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-Math.round(age / hour), 'hour')
    if (age < 7 * day) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-Math.round(age / day), 'day')
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(date)
  } catch {
    return date.toISOString().slice(0, 10)
  }
}
