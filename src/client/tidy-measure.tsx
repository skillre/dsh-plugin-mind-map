/**
 * Off-screen measurement stage for "Tidy map".
 *
 * It renders every node with the same surface as the canvas — including nodes
 * hidden inside collapsed branches — then reads natural widths and heights
 * through real browser layout. Nothing here writes document state: the parent
 * receives one final size or null when measuring failed.
 */

import { useLayoutEffect, useMemo, useRef } from 'react'
import type { MindNode } from '../types.js'
import { NodeSurface } from './node-surface.js'
import type { Translate } from './text.js'
import {
  chooseUniformSize,
  heightEnvelope,
  initialUniformWidth,
  type TidyNodeMeasure,
  type UniformSize,
} from './tidy.js'
import type { MapState } from './tree.js'

/** The default DOM reader: natural width for null, outer height otherwise. */
export const measureTidyElement: TidyNodeMeasure = (element, _node, width) => {
  const rect = element.getBoundingClientRect()
  if (!(rect.width > 0) || !(rect.height > 0)) return null
  return width === null ? rect.width : rect.height
}

interface StageFacts {
  readonly depth: ReadonlyMap<string, number>
  readonly hasChildren: ReadonlyMap<string, boolean>
  readonly hiddenCount: ReadonlyMap<string, number>
}

function factsOf(nodes: readonly MindNode[]): StageFacts {
  const children = new Map<string, MindNode[]>()
  for (const node of nodes) {
    if (node.parentId === null) continue
    const list = children.get(node.parentId)
    if (list === undefined) children.set(node.parentId, [node])
    else list.push(node)
  }
  const depth = new Map<string, number>()
  const root = nodes.find((node) => node.parentId === null)
  const walkDepth = (node: MindNode, value: number): void => {
    depth.set(node.id, value)
    for (const child of children.get(node.id) ?? []) walkDepth(child, value + 1)
  }
  if (root !== undefined) walkDepth(root, 0)

  const countCache = new Map<string, number>()
  const countDescendants = (id: string): number => {
    const cached = countCache.get(id)
    if (cached !== undefined) return cached
    let total = 0
    for (const child of children.get(id) ?? []) total += 1 + countDescendants(child.id)
    countCache.set(id, total)
    return total
  }

  const hasChildren = new Map<string, boolean>()
  const hiddenCount = new Map<string, number>()
  for (const node of nodes) {
    hasChildren.set(node.id, (children.get(node.id)?.length ?? 0) > 0)
    hiddenCount.set(node.id, node.collapsed ? countDescendants(node.id) : 0)
  }
  return { depth, hasChildren, hiddenCount }
}

/** Props for the hidden measurement stage. */
export interface TidyMeasureStageProps {
  readonly state: MapState
  readonly t: Translate
  /** Called exactly once with the chosen size, or null on failure/cancel. */
  readonly onResult: (size: UniformSize | null) => void
  /** Test seam: override the DOM reader without changing the algorithm. */
  readonly measure?: TidyNodeMeasure
}

/**
 * Render every node once and solve its common width/height.
 *
 * The first tick yields so the busy state can paint before a large map is
 * measured. The node cards stay mounted for the whole measurement session.
 */
export function TidyMeasureStage(props: TidyMeasureStageProps): React.JSX.Element {
  const stage = useRef<HTMLDivElement | null>(null)
  const onResult = useRef(props.onResult)
  onResult.current = props.onResult
  const measure = useRef<TidyNodeMeasure>(props.measure ?? measureTidyElement)
  measure.current = props.measure ?? measureTidyElement
  const facts = useMemo(() => factsOf(props.state.nodes), [props.state.nodes])

  useLayoutEffect(() => {
    let cancelled = false
    let finished = false
    const finish = (size: UniformSize | null): void => {
      if (cancelled || finished) return
      finished = true
      onResult.current(size)
    }
    const timer = setTimeout(() => {
      const root = stage.current
      if (cancelled || root === null) return
      const nodes = props.state.nodes
      const cards = new Map<string, HTMLElement>()
      for (const card of root.querySelectorAll<HTMLElement>('[data-tidy-id]')) {
        const id = card.dataset.tidyId
        if (id !== undefined) cards.set(id, card)
      }
      if (cards.size !== nodes.length) {
        finish(null)
        return
      }
      try {
        const reader = measure.current
        const naturalWidths: number[] = []
        for (const node of nodes) {
          const card = cards.get(node.id)
          if (card === undefined) throw new Error('missing tidy card')
          card.classList.add('mm-tidy-card--natural')
          card.style.width = 'max-content'
          const width = reader(card, node, null)
          if (width === null || !Number.isFinite(width) || width <= 0) throw new Error('invalid natural width')
          naturalWidths.push(width)
        }
        for (const card of cards.values()) card.classList.remove('mm-tidy-card--natural')

        // One full pass at W0 both validates the stage and finds the nodes
        // most likely to set the height envelope (widest lines, tallest boxes).
        // Candidate widths then only re-measure that shortlist; the winner is
        // verified against every node before it is returned, so a missed
        // outlier can only enlarge the height, never clip content.
        const w0 = initialUniformWidth(naturalWidths)
        if (w0 === null) throw new Error('invalid natural widths')
        const baselineHeights: number[] = []
        for (const node of nodes) {
          const card = cards.get(node.id)
          if (card === undefined) throw new Error('missing tidy card')
          card.style.width = `${String(w0)}px`
        }
        for (const node of nodes) {
          const card = cards.get(node.id)
          if (card === undefined) throw new Error('missing tidy card')
          const height = reader(card, node, w0)
          if (height === null || !Number.isFinite(height) || height <= 0) throw new Error('invalid baseline height')
          baselineHeights.push(height)
        }
        const shortlistSize = Math.min(16, nodes.length)
        const indices = nodes.map((_, index) => index)
        const widest = [...indices]
          .sort((left, right) => (naturalWidths[right] ?? 0) - (naturalWidths[left] ?? 0))
          .slice(0, shortlistSize)
        const tallest = [...indices]
          .sort((left, right) => (baselineHeights[right] ?? 0) - (baselineHeights[left] ?? 0))
          .slice(0, shortlistSize)
        const shortlist = new Set<number>([...widest, ...tallest])
        const rootIndex = nodes.findIndex((node) => node.parentId === null)
        if (rootIndex >= 0) shortlist.add(rootIndex)

        const result = chooseUniformSize(nodes, naturalWidths, (width) => {
          if (cancelled) return null
          for (const index of shortlist) {
            const node = nodes[index]
            if (node === undefined) return null
            const card = cards.get(node.id)
            if (card === undefined) return null
            card.style.width = `${String(width)}px`
          }
          return nodes.map((node, index) => {
            if (!shortlist.has(index)) return null
            const card = cards.get(node.id)
            if (card === undefined) return null
            const height = reader(card, node, width)
            if (height === null || !Number.isFinite(height) || height <= 0) return null
            return height
          })
        })
        if (result === null) {
          finish(null)
          return
        }
        // Verify the winner against every node (including hidden branches).
        const actualHeights: number[] = []
        for (const node of nodes) {
          const card = cards.get(node.id)
          if (card === undefined) throw new Error('missing tidy card')
          card.style.width = `${String(result.width)}px`
        }
        for (const node of nodes) {
          const card = cards.get(node.id)
          if (card === undefined) throw new Error('missing tidy card')
          const height = reader(card, node, result.width)
          if (height === null || !Number.isFinite(height) || height <= 0) throw new Error('invalid final height')
          actualHeights.push(height)
        }
        const envelope = heightEnvelope(actualHeights)
        if (envelope === null) {
          finish(null)
          return
        }
        finish({ width: result.width, height: Math.max(result.height, envelope) })
      } catch {
        finish(null)
      }
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [props.state])

  return (
    <div className="mm-tidy-stage" ref={stage} aria-hidden="true">
      {props.state.nodes.map((node) => {
        const depth = facts.depth.get(node.id) ?? 0
        const hasChildren = facts.hasChildren.get(node.id) === true
        const hiddenCount = facts.hiddenCount.get(node.id) ?? 0
        return (
          <div
            key={node.id}
            className="mm-node mm-tidy-card"
            data-tidy-id={node.id}
            data-depth={Math.min(depth, 5)}
            data-fill={node.style?.fillColor}
          >
            <NodeSurface
              node={node}
              depth={depth}
              hasChildren={hasChildren}
              hiddenCount={hiddenCount}
              t={props.t}
              sourceReachable={false}
              accent={depth === 1 ? 'var(--mm-accent)' : null}
              inert
            />
          </div>
        )
      })}
    </div>
  )
}
