/**
 * The pure visual body of a node card.
 *
 * `NodeBox` wraps this in the interactive element (drag/drop, editing and
 * resize handles); the hidden tidy-measurement stage renders the same body so
 * its natural sizes match what the canvas really draws. Keeping one surface
 * avoids a second, drifting copy of badge and title markup.
 */

import type { CSSProperties, ReactNode } from 'react'
import type { MindNode, NodeStyle } from '../types.js'
import type { Translate } from './text.js'
import { ChevronGlyph, NoteGlyph } from './ui.js'

/** Text styling shared by the display title and the title textarea. */
export function nodeTitleStyle(style: NodeStyle | undefined): CSSProperties {
  const deco = [style?.underline === true ? 'underline' : null, style?.strike === true ? 'line-through' : null]
    .filter((value): value is string => value !== null)
    .join(' ')
  return {
    fontWeight: style?.bold === true ? 700 : undefined,
    fontStyle: style?.italic === true ? 'italic' : undefined,
    textDecorationLine: deco === '' ? undefined : deco as CSSProperties['textDecorationLine'],
    fontSize: style?.fontSize === 'sm' ? '0.88em' : style?.fontSize === 'lg' ? '1.18em' : undefined,
    textAlign: style?.align ?? 'left',
    color: style?.textColor === undefined ? undefined : `var(--mm-node-text-${style.textColor})`,
  }
}

/** Props for one shared node surface. */
export interface NodeSurfaceProps {
  readonly node: MindNode
  readonly depth: number
  readonly hasChildren: boolean
  readonly hiddenCount: number
  readonly t: Translate
  readonly sourceReachable: boolean
  /** Branch accent bar; only used on the first level under the root. */
  readonly accent?: string | null
  /** Replace the display title (the live textarea while editing). */
  readonly title?: ReactNode
  /** Render badges as inert spans for the off-screen measurement stage. */
  readonly inert?: boolean
  readonly onToggle?: () => void
}

/** One node's complete inner content: accent bar, title and badges. */
export function NodeSurface(props: NodeSurfaceProps): React.JSX.Element {
  const { node, depth, hasChildren, hiddenCount, t } = props
  const titleStyle = nodeTitleStyle(node.style)
  const displayTitle = node.title === ''
    ? (depth === 0 ? t('canvas.rootPlaceholder') : t('canvas.emptyNode'))
    : node.title
  const foldLabel = hiddenCount > 0 ? t('canvas.expand') : t('canvas.collapse')
  const fold = hiddenCount > 0 ? (
    <>
      <ChevronGlyph open={false} />
      {String(hiddenCount)}
    </>
  ) : (
    <ChevronGlyph open />
  )

  return (
    <div className="mm-node__content">
      {props.accent == null ? null : (
        <span className="mm-node__accent" style={{ background: props.accent }} aria-hidden="true" />
      )}
      <span className="mm-node__text" style={{ flex: '1 1 auto' }}>
        {props.title ?? <span className="mm-node__title" style={titleStyle}>{displayTitle}</span>}
      </span>
      <span className="mm-node__badges">
        {node.note !== '' ? (
          <span className="mm-node__noteMark" title={t('canvas.noteMark')} aria-label={t('canvas.noteMark')} role="img">
            <NoteGlyph size={13} />
          </span>
        ) : null}
        {node.source === null ? null : (
          <span
            className={props.sourceReachable ? 'mm-node__source' : 'mm-node__source mm-node__source--unavailable'}
            title={t('canvas.source')}
          >
            {t('canvas.source')}
          </span>
        )}
        {hiddenCount > 0 || hasChildren ? (
          props.inert === true ? (
            <span
              className="mm-node__fold"
              title={foldLabel}
              aria-label={foldLabel}
              aria-keyshortcuts="Space"
            >
              {fold}
            </span>
          ) : (
            <button
              type="button"
              className="mm-node__fold"
              title={`${foldLabel} · Space`}
              aria-label={foldLabel}
              aria-keyshortcuts="Space"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                props.onToggle?.()
              }}
            >
              {fold}
            </button>
          )
        ) : null}
      </span>
    </div>
  )
}
