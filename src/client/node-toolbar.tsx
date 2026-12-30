/**
 * The contextual editing toolbar shown above a node while its title is edited.
 *
 * It renders in screen coordinates (not inside the scaled world), so it stays
 * readable at every zoom. Popovers use fixed positioning and stop pointer
 * events at the toolbar boundary, which keeps canvas pan/deselect handlers out
 * of their way.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MindNode, NodeAlign, NodeFillColor, NodeFontSize, NodeTextColor } from '../types.js'
import type { Translate } from './text.js'
import {
  AddChildGlyph,
  AddSiblingGlyph,
  AlignGlyph,
  BoldGlyph,
  ClearFormatGlyph,
  CopyGlyph,
  FillGlyph,
  FontSizeGlyph,
  ItalicGlyph,
  MoreGlyph,
  PanelGlyph,
  PencilGlyph,
  SizeGlyph,
  StrikeGlyph,
  TextColorGlyph,
  TrashGlyph,
  UnderlineGlyph,
} from './ui.js'

/** One command the floating toolbar can ask the canvas to perform. */
export type NodeToolbarAction =
  | { readonly type: 'addChild' }
  | { readonly type: 'addSibling' }
  | { readonly type: 'editText' }
  | { readonly type: 'delete' }
  | { readonly type: 'toggleStyle'; readonly key: 'bold' | 'italic' | 'underline' | 'strike' }
  | { readonly type: 'textColor'; readonly value: NodeTextColor }
  | { readonly type: 'fontSize'; readonly value: NodeFontSize | undefined }
  | { readonly type: 'align'; readonly value: NodeAlign }
  | { readonly type: 'fillColor'; readonly value: NodeFillColor }
  | { readonly type: 'clearFormat' }
  | { readonly type: 'width'; readonly value: number | undefined }
  | { readonly type: 'minHeight'; readonly value: number | undefined }
  | { readonly type: 'details' }
  | { readonly type: 'copy' }
  | { readonly type: 'toggleCollapse' }
  | { readonly type: 'reorder'; readonly direction: 'up' | 'down' }
  | { readonly type: 'indent' }
  | { readonly type: 'outdent' }

/** Screen-space anchor of the selected node, relative to the viewport. */
export interface ToolbarAnchor {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** Props for the node toolbar. */
export interface NodeToolbarProps {
  readonly node: MindNode
  readonly isRoot: boolean
  readonly hasChildren: boolean
  readonly t: Translate
  readonly anchor: ToolbarAnchor
  readonly viewport: { readonly width: number; readonly height: number }
  readonly editingTitle: boolean
  /** Space kept clear on the right, e.g. for the open detail drawer. */
  readonly rightInset?: number
  readonly onCommand: (action: NodeToolbarAction) => void
}

type MenuKind = 'textColor' | 'fontSize' | 'align' | 'fillColor' | 'size' | 'more'

interface OpenMenu {
  readonly kind: MenuKind
  readonly x: number
  readonly y: number
  readonly focusMenu: boolean
}

const TEXT_COLORS: readonly NodeTextColor[] = ['default', 'muted', 'accent', 'success', 'warning', 'danger']
const FILL_COLORS: readonly NodeFillColor[] = ['default', 'blue', 'green', 'amber', 'rose', 'violet', 'slate']
const FONT_SIZES: readonly NodeFontSize[] = ['sm', 'md', 'lg']
const ALIGNS: readonly NodeAlign[] = ['left', 'center', 'right']
const WIDTH_PRESETS = [200, 320, 480, 640] as const

function colorLabel(t: Translate, color: string): string {
  return t(`canvas.color.${color}` as Parameters<Translate>[0])
}

function fontLabel(t: Translate, size: NodeFontSize): string {
  return t(`canvas.fontSize.${size}` as Parameters<Translate>[0])
}

function alignLabel(t: Translate, align: NodeAlign): string {
  return t(`canvas.align.${align}` as Parameters<Translate>[0])
}

/** Whether any formatting reset by “clear formatting” is active. */
function hasFormatting(node: MindNode): boolean {
  const style = node.style
  if (style === undefined) return false
  return style.bold === true
    || style.italic === true
    || style.underline === true
    || style.strike === true
    || style.textColor !== undefined
    || style.fontSize !== undefined
    || style.align !== undefined
    || style.fillColor !== undefined
}

/**
 * The editing-state floating toolbar.
 *
 * @param props - selected node, screen anchor and the shared command callback.
 * @returns the toolbar and, when open, its menu popover.
 */
export function NodeToolbar(props: NodeToolbarProps): React.JSX.Element {
  const { node, t, anchor, viewport } = props
  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const openerRef = useRef<HTMLButtonElement | null>(null)
  const pointerOpened = useRef(false)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [openMenu, setOpenMenu] = useState<OpenMenu | null>(null)
  const [popoverPos, setPopoverPos] = useState<{ left: number; top: number } | null>(null)

  // Measure the bar so it can sit above the node and be clamped to the viewport.
  useLayoutEffect(() => {
    const element = toolbarRef.current
    if (element === null) return
    const update = (): void => {
      const rect = element.getBoundingClientRect()
      if (!(rect.width > 0) || !(rect.height > 0)) return
      setSize((previous) => (
        Math.abs(previous.width - rect.width) < 0.5 && Math.abs(previous.height - rect.height) < 0.5
          ? previous
          : { width: rect.width, height: rect.height }
      ))
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => { observer.disconnect() }
  }, [node.id, node.style, props.editingTitle, t])

  const closeMenu = (restoreFocus = true): void => {
    pointerOpened.current = false
    const active = document.activeElement
    const focusWasInPopover = popoverRef.current?.contains(active) === true
    setOpenMenu(null)
    setPopoverPos(null)
    if (restoreFocus && focusWasInPopover) {
      const opener = openerRef.current
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }

  // Close a popover on outside press or Escape. Capture phase ensures Escape
  // does not also cancel the canvas's active title edit.
  useEffect(() => {
    if (openMenu === null) return
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target instanceof Node ? event.target : null
      if (target === null) return
      if (toolbarRef.current?.contains(target) === true || popoverRef.current?.contains(target) === true) return
      closeMenu(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeMenu(true)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [openMenu])

  // Position and focus a freshly opened popover inside the window.
  useLayoutEffect(() => {
    if (openMenu === null) return
    const element = popoverRef.current
    if (element === null) return
    const rect = element.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      const maxLeft = Math.max(8, window.innerWidth - rect.width - 8)
      const maxTop = Math.max(8, window.innerHeight - rect.height - 8)
      setPopoverPos({
        left: Math.max(8, Math.min(openMenu.x, maxLeft)),
        top: Math.max(8, Math.min(openMenu.y, maxTop)),
      })
    }
    if (openMenu.focusMenu) {
      const first = element.querySelector<HTMLElement>('[role="menuitem"], [role="menuitemradio"]')
      first?.focus({ preventScroll: true })
    }
  }, [openMenu])

  const toggleMenu = (kind: MenuKind, button: HTMLButtonElement): void => {
    if (openMenu?.kind === kind) {
      pointerOpened.current = false
      closeMenu(true)
      return
    }
    openerRef.current = button
    const focusMenu = !pointerOpened.current
    pointerOpened.current = false
    const rect = button.getBoundingClientRect()
    setOpenMenu({ kind, x: rect.left, y: rect.bottom + 6, focusMenu })
    setPopoverPos(null)
  }

  const emit = (action: NodeToolbarAction): void => {
    const focusWasInPopover = popoverRef.current?.contains(document.activeElement) === true
    const opener = openerRef.current
    setOpenMenu(null)
    setPopoverPos(null)
    props.onCommand(action)
    if (focusWasInPopover) {
      window.requestAnimationFrame(() => {
        if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true })
      })
    }
  }

  const style = node.style
  const bold = style?.bold === true
  const italic = style?.italic === true
  const underline = style?.underline === true
  const strike = style?.strike === true
  const textColor = style?.textColor ?? 'default'
  const fontSize = style?.fontSize ?? 'md'
  const align = style?.align ?? 'left'
  const fillColor = style?.fillColor ?? 'default'
  const width = style?.width
  const minHeight = style?.minHeight

  const button = (
    label: string,
    glyph: React.JSX.Element,
    onClick: () => void,
    options?: { readonly pressed?: boolean; readonly disabled?: boolean; readonly danger?: boolean; readonly hint?: string },
  ): React.JSX.Element => (
    <button
      type="button"
      className={options?.danger === true ? 'mm-node-toolbar__btn mm-node-toolbar__btn--danger' : 'mm-node-toolbar__btn'}
      aria-label={label}
      title={options?.hint === undefined ? label : `${label} · ${options.hint}`}
      aria-pressed={options?.pressed === undefined ? undefined : options.pressed}
      disabled={options?.disabled === true}
      onPointerDown={(event) => { event.preventDefault(); event.stopPropagation() }}
      onClick={onClick}
    >
      {glyph}
    </button>
  )

  const trigger = (
    kind: MenuKind,
    label: string,
    glyph: React.JSX.Element,
    current: string,
  ): React.JSX.Element => (
    <button
      type="button"
      className="mm-node-toolbar__btn"
      aria-label={current === '' ? label : `${label}: ${current}`}
      title={label}
      aria-haspopup="menu"
      aria-expanded={openMenu?.kind === kind}
      onPointerDown={(event) => {
        pointerOpened.current = true
        event.preventDefault()
        event.stopPropagation()
      }}
      onClick={(event) => { toggleMenu(kind, event.currentTarget) }}
    >
      {glyph}
    </button>
  )

  const menuItem = (
    label: string,
    action: NodeToolbarAction,
    options?: { readonly checked?: boolean; readonly disabled?: boolean; readonly swatch?: React.JSX.Element },
  ): React.JSX.Element => (
    <button
      key={label}
      type="button"
      role={options?.checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={options?.checked === undefined ? undefined : options.checked}
      className="mm-node-popover__item"
      disabled={options?.disabled === true}
      onPointerDown={(event) => { event.preventDefault(); event.stopPropagation() }}
      onClick={() => { emit(action) }}
    >
      {options?.swatch}
      <span>{label}</span>
    </button>
  )

  // Clamp the bar: above the node by default, below when there is no room,
  // and finally inside the viewport (even for nodes taller than the viewport).
  const margin = 8
  const rightInset = Math.max(margin, props.rightInset ?? margin)
  const measuredWidth = size.width > 0 ? size.width : 520
  const measuredHeight = size.height > 0 ? size.height : 38
  let left = anchor.left + anchor.width / 2 - measuredWidth / 2
  if (viewport.width > 0) {
    const availableRight = Math.max(margin, viewport.width - rightInset)
    left = Math.max(margin, Math.min(left, Math.max(margin, availableRight - measuredWidth)))
  } else {
    left = anchor.left
  }
  let top = anchor.top - measuredHeight - margin
  if (viewport.height > 0) {
    if (top < margin) top = anchor.top + anchor.height + margin
    if (top + measuredHeight > viewport.height - margin) {
      top = Math.max(margin, viewport.height - measuredHeight - margin)
    }
  } else {
    top = Math.max(margin, anchor.top - measuredHeight)
  }

  const popoverStyle: React.CSSProperties = popoverPos === null
    ? { left: openMenu?.x ?? 0, top: openMenu?.y ?? 0 }
    : popoverPos

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const element = popoverRef.current
    if (element === null) return
    const items = [...element.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]')]
      .filter((item) => !item.hasAttribute('disabled'))
    if (items.length === 0) return
    const current = items.indexOf(document.activeElement as HTMLElement)
    let next = current
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length
    else if (event.key === 'ArrowUp') next = current <= 0 ? items.length - 1 : current - 1
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else if (event.key === 'Tab') {
      closeMenu(false)
      return
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeMenu(true)
      return
    } else {
      return
    }
    event.preventDefault()
    items[next]?.focus()
  }

  return (
    <>
      <div
        ref={toolbarRef}
        className="mm-node-toolbar"
        role="toolbar"
        aria-label={t('canvas.nodeToolbar')}
        style={{
          left,
          top,
          maxWidth: viewport.width > 0 ? Math.max(160, viewport.width - 16) : undefined,
        }}
        onPointerDown={(event) => { event.stopPropagation() }}
      >
        <div className="mm-node-toolbar__group">
          {button(t('canvas.child'), <AddChildGlyph size={15} />, () => emit({ type: 'addChild' }), { hint: 'Tab' })}
          {button(t('canvas.sibling'), <AddSiblingGlyph size={15} />, () => emit({ type: 'addSibling' }), { hint: 'Enter' })}
          {button(t('canvas.editText'), <PencilGlyph size={15} />, () => emit({ type: 'editText' }), { hint: 'Alt+Enter' })}
        </div>
        <span className="mm-node-toolbar__sep" aria-hidden="true" />
        <div className="mm-node-toolbar__group">
          {button(t('canvas.bold'), <BoldGlyph size={15} />, () => emit({ type: 'toggleStyle', key: 'bold' }), { pressed: bold, hint: 'Ctrl/⌘ B' })}
          {button(t('canvas.italic'), <ItalicGlyph size={15} />, () => emit({ type: 'toggleStyle', key: 'italic' }), { pressed: italic, hint: 'Ctrl/⌘ I' })}
          {button(t('canvas.underline'), <UnderlineGlyph size={15} />, () => emit({ type: 'toggleStyle', key: 'underline' }), { pressed: underline, hint: 'Ctrl/⌘ U' })}
          {button(t('canvas.strike'), <StrikeGlyph size={15} />, () => emit({ type: 'toggleStyle', key: 'strike' }), { pressed: strike })}
          {button(t('canvas.clearFormat'), <ClearFormatGlyph size={15} />, () => emit({ type: 'clearFormat' }), { disabled: !hasFormatting(node) })}
        </div>
        <span className="mm-node-toolbar__sep" aria-hidden="true" />
        <div className="mm-node-toolbar__group">
          {trigger('textColor', t('canvas.textColor'), <TextColorGlyph size={15} />, colorLabel(t, textColor))}
          {trigger('fontSize', t('canvas.fontSize'), <FontSizeGlyph size={15} />, fontLabel(t, fontSize))}
          {trigger('align', t('canvas.align'), <AlignGlyph size={15} align={align} />, alignLabel(t, align))}
          {trigger('fillColor', t('canvas.fillColor'), <FillGlyph size={15} />, colorLabel(t, fillColor))}
          {trigger('size', t('canvas.size'), <SizeGlyph size={15} />, width === undefined ? t('canvas.size.autoWidth') : t('canvas.size.widthPreset', { width }))}
        </div>
        <span className="mm-node-toolbar__sep" aria-hidden="true" />
        <div className="mm-node-toolbar__group">
          {button(t('canvas.deleteAction'), <TrashGlyph size={15} />, () => emit({ type: 'delete' }), { disabled: props.isRoot, danger: true, hint: 'Delete' })}
          {trigger('more', t('canvas.more'), <MoreGlyph size={15} />, '')}
        </div>
      </div>

      {openMenu === null ? null : (
        <div
          ref={popoverRef}
          className="mm-node-popover mm-root"
          role="menu"
          aria-label={openMenu.kind === 'more' ? t('canvas.more') : openMenu.kind === 'size' ? t('canvas.size') : t('canvas.nodeToolbar')}
          style={popoverStyle}
          onPointerDown={(event) => { event.stopPropagation() }}
          onKeyDown={onMenuKeyDown}
        >
          {openMenu.kind === 'textColor' ? (
            <>
              <div className="mm-node-popover__title">{t('canvas.textColor')}</div>
              {TEXT_COLORS.map((color) => menuItem(colorLabel(t, color), { type: 'textColor', value: color }, {
                checked: textColor === color,
                swatch: (
                  <span className="mm-node-popover__swatch" aria-hidden="true" style={{ color: color === 'default' ? 'inherit' : `var(--mm-node-text-${color})` }}>A</span>
                ),
              }))}
            </>
          ) : null}
          {openMenu.kind === 'fillColor' ? (
            <>
              <div className="mm-node-popover__title">{t('canvas.fillColor')}</div>
              {FILL_COLORS.map((color) => menuItem(colorLabel(t, color), { type: 'fillColor', value: color }, {
                checked: fillColor === color,
                swatch: (
                  <span
                    className="mm-node-popover__swatch mm-node-popover__swatch--fill"
                    aria-hidden="true"
                    data-swatch-fill={color}
                    style={{ background: color === 'default' ? 'var(--dsw-alias-bg-layer-1)' : `var(--mm-swatch-${color})` }}
                  />
                ),
              }))}
            </>
          ) : null}
          {openMenu.kind === 'fontSize' ? (
            <>
              <div className="mm-node-popover__title">{t('canvas.fontSize')}</div>
              {FONT_SIZES.map((value) => menuItem(fontLabel(t, value), { type: 'fontSize', value: value === 'md' ? undefined : value }, {
                checked: fontSize === value,
              }))}
            </>
          ) : null}
          {openMenu.kind === 'align' ? (
            <>
              <div className="mm-node-popover__title">{t('canvas.align')}</div>
              {ALIGNS.map((value) => menuItem(alignLabel(t, value), { type: 'align', value }, {
                checked: align === value,
              }))}
            </>
          ) : null}
          {openMenu.kind === 'size' ? (
            <>
              <div className="mm-node-popover__title">{t('canvas.size')}</div>
              {menuItem(t('canvas.size.autoWidth'), { type: 'width', value: undefined }, { checked: width === undefined })}
              {WIDTH_PRESETS.map((value) => menuItem(t('canvas.size.widthPreset', { width: value }), { type: 'width', value }, { checked: width === value }))}
              {menuItem(t('canvas.size.autoHeight'), { type: 'minHeight', value: undefined }, { checked: minHeight === undefined })}
            </>
          ) : null}
          {openMenu.kind === 'more' ? (
            <>
              <div className="mm-node-popover__title">{t('canvas.more')}</div>
              {menuItem(t('canvas.detail'), { type: 'details' }, { swatch: <PanelGlyph size={14} /> })}
              {menuItem(t('canvas.copy'), { type: 'copy' }, { swatch: <CopyGlyph size={14} /> })}
              {props.hasChildren
                ? menuItem(node.collapsed ? t('canvas.expand') : t('canvas.collapse'), { type: 'toggleCollapse' })
                : null}
              {menuItem(t('canvas.moveUp'), { type: 'reorder', direction: 'up' })}
              {menuItem(t('canvas.moveDown'), { type: 'reorder', direction: 'down' })}
              {menuItem(t('canvas.indent'), { type: 'indent' })}
              {menuItem(t('canvas.outdent'), { type: 'outdent' })}
            </>
          ) : null}
        </div>
      )}
    </>
  )
}
