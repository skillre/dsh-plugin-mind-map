/**
 * How a map gets from the narrow column to the wide canvas.
 *
 * The two panels are separate slot entries with no shared React tree, so the
 * hand-off goes through the one thing they do share: the frame's panel
 * selection. The library writes the map it wants to open into a tiny module
 * store and selects the canvas panel; the canvas reads the request when it
 * mounts. This keeps the contract to one action and lets the canvas open a map
 * that was never visited in this page load.
 */

import { PANEL_KEY } from '../types.js'

/** What the canvas should open next. */
export interface OpenRequest {
  readonly workspaceId: string
  readonly mapId: string
  /** The session the map was opened from, for the "back to the conversation" path. */
  readonly sessionId: string | undefined
  /** Bumped on every request so a repeat open of the same map still counts. */
  readonly nonce: number
}

let pending: OpenRequest | null = null
let nonce = 0
const listeners = new Set<(request: OpenRequest | null) => void>()

/** Ask the canvas to open one map. */
export function openMapInCanvas(options: {
  readonly selectPanel: (panelId: string | null) => void
  readonly workspaceId: string
  readonly mapId: string
  readonly sessionId: string | undefined
}): void {
  nonce += 1
  pending = {
    workspaceId: options.workspaceId,
    mapId: options.mapId,
    sessionId: options.sessionId,
    nonce,
  }
  for (const listener of listeners) listener(pending)
  options.selectPanel(PANEL_KEY)
}

/** Read the current request without consuming it. */
export function peekOpenRequest(): OpenRequest | null {
  return pending
}

/** Observe new requests; returns the unsubscribe callback. */
export function subscribeOpenRequests(listener: (request: OpenRequest | null) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Clear the request once the canvas has opened it. */
export function clearOpenRequest(): void {
  pending = null
}
