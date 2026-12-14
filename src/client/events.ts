/**
 * The one "the stored maps changed" signal the library and the editor share.
 *
 * The library stays mounted while the canvas owns the main panel, so a title
 * saved on the canvas cannot refresh it by remounting. The editor announces a
 * successful save; every mounted library re-reads the list and is current by
 * the time the user returns to it.
 */

/** Event name used on `window`; namespaced so it cannot collide with host events. */
export const MAPS_CHANGED_EVENT = 'mind-map:maps-changed'

/**
 * The browser event surface, read through `globalThis` without naming `window`:
 * this `.ts` module is also checked by the Host tsconfig, whose lib predates
 * the DOM. In the browser (and jsdom) all three members are present.
 */
interface EventScope {
  readonly Event?: new (type: string) => unknown
  readonly dispatchEvent?: (event: unknown) => boolean
  readonly addEventListener?: (type: string, listener: () => void) => void
  readonly removeEventListener?: (type: string, listener: () => void) => void
}

function eventScope(): EventScope {
  return globalThis as unknown as EventScope
}

/** Tell every mounted library that stored maps changed. */
export function notifyMapsChanged(): void {
  const scope = eventScope()
  if (typeof scope.Event !== 'function' || typeof scope.dispatchEvent !== 'function') return
  scope.dispatchEvent(new scope.Event(MAPS_CHANGED_EVENT))
}

/** Subscribe to map-change announcements; returns the unsubscribe callback. */
export function onMapsChanged(listener: () => void): () => void {
  const scope = eventScope()
  if (typeof scope.addEventListener !== 'function' || typeof scope.removeEventListener !== 'function') {
    return () => {}
  }
  scope.addEventListener(MAPS_CHANGED_EVENT, listener)
  return () => { scope.removeEventListener?.(MAPS_CHANGED_EVENT, listener) }
}
