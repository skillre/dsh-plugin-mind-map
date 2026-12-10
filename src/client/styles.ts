/**
 * Every style this plugin draws, as one CSS string injected by the components.
 *
 * Rules followed here:
 * - colours come from `--dsw-alias-*` theme tokens, so light/dark switching and
 *   the host's palette work without a single literal colour in the chrome;
 * - the canvas ground uses a low-contrast dot grid, which the requirement asks
 *   for ("低对比点阵、细连线");
 * - class names are prefixed `mm-` so nothing collides with host CSS.
 *
 * The map's own accent colours (the branch colour chips) are the one place
 * literal values appear: they are content, not chrome, and they must stay
 * distinguishable from each other in both themes.
 */

export const STYLES = `
.mm-root {
  --mm-font: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
  --mm-dot: color-mix(in srgb, var(--dsw-alias-label-secondary) 18%, transparent);
  --mm-line: color-mix(in srgb, var(--dsw-alias-label-secondary) 34%, transparent);
  --mm-line-strong: color-mix(in srgb, var(--dsw-alias-label-secondary) 55%, transparent);
  font-family: var(--mm-font);
  color: var(--dsw-alias-label-primary);
}

/* ---------- shared controls ---------- */

.mm-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
}
.mm-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.mm-btn:disabled { opacity: 0.45; cursor: default; }
.mm-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.mm-btn--primary {
  background: var(--dsw-alias-brand-primary);
  border-color: transparent;
  color: #fff;
}
.mm-btn--primary:hover:not(:disabled) { filter: brightness(1.06); background: var(--dsw-alias-brand-primary); }
.mm-btn--ghost { background: transparent; border-color: transparent; }
.mm-btn--ghost:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.mm-btn--icon { width: 28px; padding: 0; }
.mm-btn--danger { color: var(--dsw-alias-state-error-primary); }

.mm-input {
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
}
.mm-input:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.mm-input::placeholder { color: var(--dsw-alias-label-secondary); }

/* ---------- right sidebar library ---------- */

.mm-library {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-base));
}
.mm-library__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 12px 8px;
}
.mm-library__title {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.01em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mm-library__tools { padding: 0 12px 8px; display: flex; flex-direction: column; gap: 6px; }
.mm-library__actions { display: flex; gap: 6px; }
.mm-library__actions .mm-btn { flex: 1; }
.mm-library__toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 12px 6px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}
.mm-library__list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mm-card {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.mm-card:hover { background: var(--dsw-alias-bg-layer-1); }
.mm-card[aria-current="true"] {
  background: var(--dsw-alias-bg-layer-1);
  border-color: var(--dsw-alias-border-l1);
}
.mm-card__glyph { flex: none; color: var(--dsw-alias-label-secondary); }
.mm-card__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
/* Both rows are spans in the markup, so they must be told to stack: an inline
   name and meta run together on one line and the ellipsis never applies. */
.mm-card__name {
  display: block;
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mm-card__meta {
  display: block;
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mm-card__tag {
  flex: none;
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
}
.mm-card__menu { flex: none; opacity: 0; }
.mm-card:hover .mm-card__menu, .mm-card:focus-within .mm-card__menu { opacity: 1; }

.mm-empty {
  margin: 24px 12px;
  padding: 20px 14px;
  border: 1px dashed var(--dsw-alias-border-l1);
  border-radius: 10px;
  text-align: center;
}
.mm-empty__title { font-size: 13px; font-weight: 600; margin-bottom: 6px; }
.mm-empty__body { font-size: 12px; color: var(--dsw-alias-label-secondary); line-height: 1.5; margin-bottom: 12px; }
.mm-empty__actions { display: flex; gap: 6px; justify-content: center; }

.mm-notice {
  margin: 12px;
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 12.5px;
  line-height: 1.5;
  border: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
}
.mm-notice--error {
  border-color: var(--dsw-alias-state-error-primary);
  color: var(--dsw-alias-state-error-primary);
}

/* ---------- wide canvas ---------- */

.mm-canvas {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--dsw-alias-bg-base);
}
.mm-canvas__bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  flex: none;
}
.mm-canvas__title {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  font-family: inherit;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mm-canvas__title:hover { border-color: var(--dsw-alias-border-l1); }
.mm-canvas__title:focus { outline: none; border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-1); }
.mm-canvas__save {
  flex: none;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
  min-width: 64px;
  text-align: right;
}
.mm-canvas__save--failed { color: var(--dsw-alias-state-error-primary); }
.mm-canvas__save--saving { color: var(--dsw-alias-label-secondary); }
.mm-canvas__save--saved { color: var(--dsw-alias-state-success-primary); }

.mm-viewport {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  cursor: grab;
  background-image: radial-gradient(var(--mm-dot) 1px, transparent 1px);
  background-size: 22px 22px;
}
.mm-viewport[data-panning="true"] { cursor: grabbing; }
.mm-viewport__world {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
  will-change: transform;
}
.mm-edges { position: absolute; top: 0; left: 0; overflow: visible; pointer-events: none; }
.mm-edge { fill: none; stroke: var(--mm-line); stroke-width: 1.4; }
.mm-edge--to-selected { stroke: var(--mm-line-strong); stroke-width: 1.8; }

.mm-node {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.mm-node:hover { border-color: var(--dsw-alias-border-l2); }
.mm-node[data-selected="true"] {
  border-color: var(--dsw-alias-brand-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, transparent);
}
.mm-node[data-droptarget="true"] {
  border-color: var(--dsw-alias-brand-primary);
  border-style: dashed;
}
.mm-node[data-depth="0"] { font-size: 20px; font-weight: 600; border-radius: 12px; }
.mm-node[data-depth="1"] { font-size: 16px; font-weight: 600; }
.mm-node[data-depth="2"] { font-size: 14px; }
.mm-node[data-depth="3"], .mm-node[data-depth="4"], .mm-node[data-depth="5"] { font-size: 14px; }
.mm-node__accent {
  flex: none;
  width: 3px;
  align-self: stretch;
  border-radius: 2px;
  margin: -2px 0;
}
.mm-node__text { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mm-node__title {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.mm-node__note {
  font-size: 11.5px;
  font-weight: 400;
  color: var(--dsw-alias-label-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mm-node__badges { flex: none; display: flex; align-items: center; gap: 4px; }
.mm-node__source {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  white-space: nowrap;
}
.mm-node__source--unavailable { border-style: dashed; }
.mm-node__fold {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 10.5px;
  color: var(--dsw-alias-label-secondary);
  padding: 1px 4px;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  cursor: pointer;
}
.mm-node__fold:hover { background: var(--dsw-alias-bg-layer-2); }
.mm-node__input {
  width: 100%;
  min-width: 60px;
  border: none;
  outline: none;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 0;
}
.mm-drop-line {
  position: absolute;
  height: 2px;
  border-radius: 1px;
  background: var(--dsw-alias-brand-primary);
  pointer-events: none;
}

.mm-canvas__foot {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  flex: none;
  flex-wrap: wrap;
}
.mm-canvas__zoom {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}
.mm-canvas__zoomValue { min-width: 40px; text-align: center; font-variant-numeric: tabular-nums; }
.mm-sep { width: 1px; height: 18px; background: var(--dsw-alias-border-l1); }

/* ---------- find bar ---------- */

.mm-find {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  flex: none;
}
.mm-find .mm-input { height: 26px; max-width: 260px; }
.mm-find__count { font-size: 12px; color: var(--dsw-alias-label-secondary); min-width: 44px; }

/* ---------- detail drawer ---------- */

.mm-drawer {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 320px;
  max-width: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  box-sizing: border-box;
  background: var(--dsw-alias-bg-layer-1);
  border-left: 1px solid var(--dsw-alias-border-l1);
  box-shadow: -8px 0 24px color-mix(in srgb, #000 10%, transparent);
  overflow-y: auto;
  z-index: 4;
}
.mm-drawer__head { display: flex; align-items: center; gap: 8px; }
.mm-drawer__title { flex: 1; font-size: 13px; font-weight: 600; }
.mm-field { display: flex; flex-direction: column; gap: 4px; }
.mm-field__label { font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.mm-field textarea {
  width: 100%;
  min-height: 96px;
  padding: 8px 10px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.5;
  resize: vertical;
}
.mm-field textarea:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.mm-source {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}
.mm-source__label { font-weight: 600; color: var(--dsw-alias-label-primary); }
.mm-source__id { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; overflow-wrap: anywhere; }

/* ---------- modal ---------- */

.mm-modalBackdrop {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: color-mix(in srgb, #000 38%, transparent);
  z-index: 40;
}
.mm-modal {
  width: min(560px, 100%);
  max-height: min(680px, 90vh);
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  box-sizing: border-box;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1));
  box-shadow: 0 18px 48px color-mix(in srgb, #000 22%, transparent);
}
.mm-modal__title { font-size: 14px; font-weight: 600; }
.mm-modal__body { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.mm-modal__foot { display: flex; align-items: center; gap: 8px; justify-content: flex-end; }
.mm-modal__foot .mm-spacer { flex: 1; }
.mm-modal textarea {
  width: 100%;
  min-height: 180px;
  padding: 10px 12px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12.5px;
  line-height: 1.6;
  resize: vertical;
}
.mm-modal textarea:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.mm-preview {
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  padding: 10px 12px;
  max-height: 240px;
  overflow-y: auto;
  font-size: 12.5px;
  line-height: 1.7;
}
.mm-preview__row { display: flex; gap: 6px; }
.mm-preview__bullet { flex: none; color: var(--dsw-alias-label-secondary); }
.mm-preview__count { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.mm-hint { font-size: 12px; color: var(--dsw-alias-label-secondary); line-height: 1.5; }
.mm-hint--error { color: var(--dsw-alias-state-error-primary); }

.mm-menu {
  position: fixed;
  min-width: 168px;
  padding: 4px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1));
  box-shadow: 0 12px 32px color-mix(in srgb, #000 18%, transparent);
  z-index: 50;
}
.mm-menu__item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.mm-menu__item:hover { background: var(--dsw-alias-bg-layer-2); }
.mm-menu__item--danger { color: var(--dsw-alias-state-error-primary); }
.mm-menu__sep { height: 1px; margin: 4px 6px; background: var(--dsw-alias-border-l1); }

.mm-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

@media (max-width: 720px) {
  .mm-drawer { width: 100%; border-left: none; border-top: 1px solid var(--dsw-alias-border-l1); top: auto; height: 55%; }
}
`
