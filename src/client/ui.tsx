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
export function StyleHost(): React.JSX.Element {
  return <style>{STYLES}</style>
}

/** One 16px line glyph, drawn with `currentColor`. */
export interface GlyphProps {
  readonly size?: number
}

/** A small mind-map glyph: one node branching into two. */
export function MapGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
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
export function PlusGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** Add a child: a node branching down to a new child. */
export function AddChildGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.8" y="2.3" width="6" height="4.1" rx="1.1" stroke="currentColor" strokeWidth="1.25" />
      <path
        d="M4.8 6.4v3.1c0 .9.7 1.6 1.6 1.6h1.4"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <path
        d="M11.5 8.7v5.2M8.9 11.3h5.2"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
    </svg>
  )
}

/** Add a sibling: an existing pair of equal-level rows with a new add mark. */
export function AddSiblingGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.8" y="2.8" width="5.7" height="3.3" rx="1.1" stroke="currentColor" strokeWidth="1.25" />
      <rect x="1.8" y="9.9" width="5.7" height="3.3" rx="1.1" stroke="currentColor" strokeWidth="1.25" />
      <path
        d="M11.8 5.7v5.2M9.2 8.3h5.2"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
    </svg>
  )
}

/** A left chevron, used for "back". */
export function BackGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** A magnifier. */
export function SearchGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="4.2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10.2 10.2L14 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

/** A chevron pointing right (collapsed) or down (expanded). */
export function ChevronGlyph({ size = 12, open }: GlyphProps & { open: boolean }): React.JSX.Element {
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
export function MoreGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="3.5" r="1.1" fill="currentColor" />
      <circle cx="8" cy="8" r="1.1" fill="currentColor" />
      <circle cx="8" cy="12.5" r="1.1" fill="currentColor" />
    </svg>
  )
}

/** A close cross. */
export function CloseGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** A plus/minus pair for zoom, drawn as text so it scales with the control. */
export function ZoomGlyph({ plus }: { plus: boolean }): React.JSX.Element {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8.8 8.8L12 12" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d={plus ? 'M4 6h4M6 4v4' : 'M4 6h4'} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

/** A tick, for the custom checkbox. */
export function CheckGlyph({ size = 12 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2.5 6.2l2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** A curved arrow, for undo. */
export function UndoGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M5.8 2.8L2.6 6l3.2 3.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 6h6.1a3.7 3.7 0 010 7.4H6.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

/** The mirror of the undo arrow, for redo. */
export function RedoGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M10.2 2.8L13.4 6l-3.2 3.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 6H6.9a3.7 3.7 0 000 7.4h2.9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

/** A tiny keyboard, for the shortcut guide button. */
export function KeyboardGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.6" y="3.6" width="12.8" height="8.8" rx="2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.3 6.3h.1M6.7 6.3h.1M9.1 6.3h.1M11.5 6.3h.1M4.3 8.5h.1M6.7 8.5h.1M9.1 8.5h.1M11.5 8.5h.1M5.2 10.4h5.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** A pencil, for renaming a node. */
export function PencilGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M10.9 2.6l2.5 2.5-7.5 7.5-3 .5.5-3 7.5-7.5zM9.6 3.9l2.5 2.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** A right-hand panel, for opening the node's detail drawer. */
export function PanelGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="2.75" width="12" height="10.5" rx="2.2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M9.7 2.75v10.5" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  )
}

/** Two overlapping sheets, for "copy as Markdown". */
export function CopyGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.8" stroke="currentColor" strokeWidth="1.3" />
      <path d="M10.5 5.5V4.3c0-.9-.7-1.6-1.6-1.6H4.3c-.9 0-1.6.7-1.6 1.6v4.6c0 .9.7 1.6 1.6 1.6h1.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

/** A wastebasket, for deleting a node. */
export function TrashGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.8 4.4h10.4M6.2 4.4V3.1c0-.5.4-.9.9-.9h1.8c.5 0 .9.4.9.9v1.3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M4.2 4.4l.5 8c0 .8.7 1.4 1.5 1.4h3.6c.8 0 1.5-.6 1.5-1.4l.5-8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6.8 7v4M9.2 7v4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

/** Four corner brackets, for "fit the whole map". */
export function FitGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.5 6V3.5a1 1 0 011-1H6M10 2.5h2.5a1 1 0 011 1V6M13.5 10v2.5a1 1 0 01-1 1H10M6 13.5H3.5a1 1 0 01-1-1V10" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="5.3" y="5.3" width="5.4" height="5.4" rx="1.2" stroke="currentColor" strokeWidth="1.2" opacity=".55" />
    </svg>
  )
}

/** Equal blocks on a grid, for "tidy map". */
export function TidyGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.2" y="2.2" width="4.7" height="4.7" rx="1.1" stroke="currentColor" strokeWidth="1.25" />
      <rect x="9.1" y="2.2" width="4.7" height="4.7" rx="1.1" stroke="currentColor" strokeWidth="1.25" />
      <rect x="2.2" y="9.1" width="4.7" height="4.7" rx="1.1" stroke="currentColor" strokeWidth="1.25" />
      <rect x="9.1" y="9.1" width="4.7" height="4.7" rx="1.1" stroke="currentColor" strokeWidth="1.25" />
    </svg>
  )
}

/** An outlined warning triangle, for error states. */
export function WarningGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 2.2c.3 0 .6.2.8.6l5.4 9.2c.4.7-.1 1.5-.9 1.5H2.7c-.8 0-1.3-.8-.9-1.5l5.4-9.2c.2-.4.5-.6.8-.6z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M8 6.2v3.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="8" cy="11.5" r=".8" fill="currentColor" />
    </svg>
  )
}

/** Three indented lines, for "paste an outline". */
export function OutlineGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.5 3.5h11M6.5 8h7M6.5 12.5h7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="3.2" cy="8" r="1" fill="currentColor" />
      <circle cx="3.2" cy="12.5" r="1" fill="currentColor" />
    </svg>
  )
}

/** Bold "B" for the node toolbar. */
export function BoldGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4.5 2.8h4a2.7 2.7 0 010 5.4h-4V2.8zM4.5 8.2h4.5a2.5 2.5 0 010 5h-4.5v-5z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  )
}

/** Italic "I". */
export function ItalicGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M6.8 3h4.2M5 13h4.2M9.5 3l-3 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** Underlined "U". */
export function UnderlineGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4.2 2.8v4.6a3.8 3.8 0 007.6 0V2.8M3 13.5h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** Struck-through "S". */
export function StrikeGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M11.3 4.2c-.5-1-1.7-1.5-3.2-1.5-1.9 0-3.2.9-3.2 2.3 0 .8.4 1.3 1.1 1.7M4.8 11.6c.5 1 1.7 1.6 3.2 1.6 2 0 3.4-.9 3.4-2.4 0-.7-.3-1.2-.8-1.6M2.2 8h11.6" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  )
}

/** Letter "A" with a colour bar. */
export function TextColorGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 10.2l3.6-7.4h.8l3.6 7.4M5.4 8h5.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 13h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

/** Two "A" sizes for the font-size menu. */
export function FontSizeGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M1.8 12l3.1-7h.6l3.1 7M2.8 9.7h4.8M9.8 12l2.2-4.6h.4L14.6 12M10.4 10.6h4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Paragraph alignment icon. */
export function AlignGlyph({ size = 16, align = 'left' }: GlyphProps & { readonly align?: 'left' | 'center' | 'right' }): React.JSX.Element {
  const widths = [12, 8, 10, 7]
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      {widths.map((width, index) => (
        <path
          key={index}
          d={`M${String(align === 'center' ? 8 - width / 2 : align === 'right' ? 14 - width : 2)} ${String(3.5 + index * 3)}h${String(width)}`}
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      ))}
    </svg>
  )
}

/** Paint bucket for node fill colour. */
export function FillGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.8 8.4l5.4-5.4 4.2 4.2-5.4 5.4-4.2-4.2zM5.5 5.7L3.8 4M12.7 9.8c.8 1.1 1.2 1.9 1.2 2.4a1.4 1.4 0 01-2.8 0c0-.5.4-1.3 1.6-2.4z" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Resize frame with a diagonal arrow. */
export function SizeGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.5" y="2.5" width="11" height="11" rx="1.6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6 10l4-4M6.8 6H10v3.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Eraser-like clear formatting icon. */
export function ClearFormatGlyph({ size = 16 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 4h6M6 4l-1.5 8M9.8 8.4l4.2 4.2M14 8.4l-4.2 4.2" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  )
}

/** Small note marker for a node with details. */
export function NoteGlyph({ size = 14 }: GlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 2.5h5.5L12.5 5.5V13.5H4V2.5zM9.5 2.5v3h3M6 8h4.5M6 10.5h4.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * The illustration the empty library shows.
 *
 * It is drawn, not a raster: the branch colours are the same theme-aware
 * variables the canvas uses, so it sits correctly in both the light and dark
 * theme and never picks up a white rectangle on a dark panel.
 */
export function EmptyMapArt(): React.JSX.Element {
  return (
    <svg className="mm-art" viewBox="0 0 224 142" fill="none" aria-hidden="true">
      <g className="mm-art__links">
        <path d="M143 71C158 71 154 37 170 37" />
        <path d="M143 71H170" />
        <path d="M143 71C158 71 154 105 170 105" />
        <path d="M81 71C67 71 70 43 56 43" />
        <path d="M81 71C67 71 70 101 56 101" />
      </g>
      <rect className="mm-art__root" x="81" y="53" width="62" height="36" rx="12" />
      <rect className="mm-art__rootInk" x="94" y="63" width="36" height="6" rx="3" />
      <rect className="mm-art__rootInk mm-art__rootInk--faint" x="94" y="73" width="22" height="4" rx="2" />

      <rect className="mm-art__leaf mm-art__leaf--1" x="170" y="26" width="38" height="22" rx="8" />
      <rect className="mm-art__leaf mm-art__leaf--2" x="170" y="60" width="44" height="22" rx="8" />
      <rect className="mm-art__leaf mm-art__leaf--3" x="170" y="94" width="32" height="22" rx="8" />
      <rect className="mm-art__leaf mm-art__leaf--4" x="20" y="32" width="36" height="22" rx="8" />
      <rect className="mm-art__leaf mm-art__leaf--5" x="26" y="90" width="30" height="22" rx="8" />

      <circle className="mm-art__dot mm-art__dot--1" cx="177" cy="37" r="2.2" />
      <circle className="mm-art__dot mm-art__dot--2" cx="177" cy="71" r="2.2" />
      <circle className="mm-art__dot mm-art__dot--3" cx="177" cy="105" r="2.2" />
      <circle className="mm-art__dot mm-art__dot--4" cx="27" cy="43" r="2.2" />
      <circle className="mm-art__dot mm-art__dot--5" cx="33" cy="101" r="2.2" />

      <circle className="mm-art__spark" cx="47" cy="18" r="2" />
      <circle className="mm-art__spark mm-art__spark--faint" cx="192" cy="14" r="1.6" />
      <circle className="mm-art__spark mm-art__spark--faint" cx="205" cy="126" r="2" />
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
  /** Accessible label for the corner close button. */
  readonly closeLabel?: string
}): React.JSX.Element {
  const dialog = useRef<HTMLDivElement | null>(null)
  const opener = useRef<Element | null>(null)

  useLayoutEffect(() => {
    opener.current = document.activeElement
    const node = dialog.current
    if (node !== null) {
      // The first field in the body wins over the corner close button: opening
      // "Import" should put the cursor in the textarea, not on "Close".
      const first = node.querySelector<HTMLElement>(
        '.mm-modal__body textarea, .mm-modal__body input, .mm-modal__body button:not([disabled])',
      ) ?? node.querySelector<HTMLElement>(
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
        <div className="mm-modal__head">
          <div className="mm-modal__title">{props.title}</div>
          <button
            type="button"
            className="mm-modal__close"
            aria-label={props.closeLabel ?? props.title}
            onClick={props.onClose}
          >
            <CloseGlyph size={15} />
          </button>
        </div>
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
  /** Optional keyboard hint shown on the right, e.g. `Tab`. */
  readonly hint?: string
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
}): React.JSX.Element {
  const [position, setPosition] = useState({ x: props.x, y: props.y })
  const menu = useRef<HTMLDivElement | null>(null)
  const opener = useRef<Element | null>(null)

  // Keep the menu inside the window: a right-click near the bottom edge must not
  // open a menu the user cannot reach.
  useLayoutEffect(() => {
    const node = menu.current
    if (node === null) return
    opener.current = document.activeElement
    const rect = node.getBoundingClientRect()
    const x = Math.min(props.x, window.innerWidth - rect.width - 8)
    const y = Math.min(props.y, window.innerHeight - rect.height - 8)
    if (x !== props.x || y !== props.y) setPosition({ x: Math.max(8, x), y: Math.max(8, y) })
    // A menu opened from the keyboard (or a right click) owns focus while it is
    // open, so arrow keys and Enter work without a mouse.
    node.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [props.x, props.y])

  useEffect(() => {
    const restoreFocus = (): void => {
      const previous = opener.current
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (menu.current !== null && !menu.current.contains(event.target as Node)) props.onClose()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        props.onClose()
        restoreFocus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [props])

  /** Roving focus inside the popup; Enter/Space activate a native button. */
  const moveFocus = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const node = menu.current
    if (node === null) return
    const items = [...node.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    if (items.length === 0) return
    const current = items.indexOf(document.activeElement as HTMLElement)
    let next = current
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length
    else if (event.key === 'ArrowUp') next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else if (event.key === 'Tab') {
      // The popup is not modal: Tab closes it and lets focus continue naturally.
      props.onClose()
      return
    } else {
      return
    }
    event.preventDefault()
    items[next]?.focus()
  }

  return (
    <div
      className="mm-menu mm-root"
      style={{ left: position.x, top: position.y }}
      ref={menu}
      role="menu"
      onKeyDown={moveFocus}
    >
      {props.items.map((item, index) => (
        <div key={`${item.label}-${String(index)}`}>
          {item.separated === true ? <div className="mm-menu__sep" /> : null}
          <button
            type="button"
            role="menuitem"
            className={item.danger === true ? 'mm-menu__item mm-menu__item--danger' : 'mm-menu__item'}
            onClick={() => { item.onSelect(); props.onClose() }}
          >
            <span className="mm-menu__label">{item.label}</span>
            {item.hint === undefined ? null : <span className="mm-menu__hint" aria-hidden="true">{item.hint}</span>}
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
