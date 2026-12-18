/**
 * Every style this plugin draws, as one CSS string injected by the components.
 *
 * Rules followed here:
 * - the chrome uses the host's theme tokens ONLY. That matters for contrast:
 *   `--dsw-alias-brand-primary` is the primary *text* colour (near black in
 *   the light theme, near white in the dark theme), so painting white text on
 *   it made the dark-theme primary button white-on-white. A filled button uses
 *   `--dsw-alias-button-primary-fill` with `--dsw-alias-label-primary-foreground`
 *   (and `--dsw-alias-button-primary-hover` on hover), which the host defines
 *   as a pair for exactly this purpose;
 * - the canvas ground keeps a low-contrast dot grid and thin edges ("低对比点阵、
 *   细连线"); the branch colours are theme variables too, so both themes stay
 *   readable;
 * - class names are prefixed `mm-` so nothing collides with host CSS;
 * - the library is often a narrow column, but the host can make it much wider.
 *   A centred width cap plus container queries keep both shapes intentional.
 */

export const STYLES = `
.mm-root {
  --mm-font: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
  --mm-accent: var(--dsw-alias-state-business-primary);
  --mm-focus: var(--dsw-alias-state-business-primary);
  --mm-dot: color-mix(in srgb, var(--dsw-alias-label-secondary) 15%, transparent);
  --mm-line: color-mix(in srgb, var(--dsw-alias-label-secondary) 30%, transparent);
  --mm-branch-1: var(--dsw-alias-state-business-primary);
  --mm-branch-2: var(--dsw-alias-state-success-primary);
  --mm-branch-3: var(--dsw-alias-state-warn-primary);
  --mm-branch-4: var(--dsw-alias-state-done-primary);
  --mm-branch-5: var(--dsw-alias-state-error-secondary);
  --mm-branch-6: color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, var(--dsw-alias-state-business-primary));
  font-family: var(--mm-font);
  color: var(--dsw-alias-label-primary);
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
}
.mm-root,
.mm-root *,
.mm-root *::before,
.mm-root *::after { box-sizing: border-box; }
.mm-root button,
.mm-root input,
.mm-root textarea { font-family: inherit; }
.mm-root ::selection { background: color-mix(in srgb, var(--mm-focus) 28%, transparent); }
.mm-root kbd {
  display: inline-block;
  margin-right: 3px;
  padding: 3px 5px;
  border-radius: 5px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l2), 0 1px 0 var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1;
  vertical-align: 0.05em;
}

/* ---------- shared controls ---------- */

.mm-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  gap: 6px;
  height: 34px;
  padding: 0 12px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l3);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  transition: background-color 140ms ease, box-shadow 140ms ease, color 140ms ease, opacity 140ms ease;
}
.mm-btn svg { flex: none; }
.mm-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.mm-btn:active:not(:disabled) { background: var(--dsw-alias-interactive-bg-active); }
.mm-btn:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: 1px; }
.mm-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.mm-btn[aria-pressed="true"] { background: var(--dsw-alias-interactive-bg-active); color: var(--dsw-alias-label-primary); }

.mm-btn--primary {
  background: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-primary-foreground);
  box-shadow: none;
}
.mm-btn--primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); color: var(--dsw-alias-label-primary-foreground); }
.mm-btn--primary:active:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.mm-btn--ghost {
  background: transparent;
  box-shadow: none;
  color: var(--dsw-alias-label-secondary);
}
.mm-btn--ghost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.mm-btn--icon { width: 34px; padding: 0; }
.mm-btn--sm { height: 28px; padding: 0 9px; border-radius: 8px; font-size: 12px; }
.mm-btn--sm.mm-btn--icon { width: 28px; }
.mm-btn--danger { color: var(--dsw-alias-state-error-primary); }
.mm-btn--danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }

.mm-input {
  width: 100%;
  height: 36px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l2);
  font-family: inherit;
  font-size: 13px;
  line-height: normal;
  transition: box-shadow 140ms ease, background-color 140ms ease;
}
.mm-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.mm-input:hover:not(:disabled) { box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l4); }
.mm-input:focus {
  outline: none;
  box-shadow: inset 0 0 0 1px var(--mm-focus), 0 0 0 3px color-mix(in srgb, var(--mm-focus) 17%, transparent);
}

.mm-sep { width: 1px; height: 18px; background: var(--dsw-alias-border-l1); }

/* ---------- right sidebar library ---------- */

.mm-library {
  container: mmlib / inline-size;
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background-color: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-base));
  background-image: linear-gradient(180deg, color-mix(in srgb, var(--mm-accent) 5%, transparent), transparent 170px);
  color: var(--dsw-alias-label-primary);
}
.mm-library__head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px max(16px, calc((100% - 1080px) / 2)) 10px;
}
.mm-library__brand { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; }
.mm-library__mark {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  background: color-mix(in srgb, var(--mm-accent) 12%, var(--dsw-alias-bg-layer-1));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--mm-accent) 18%, transparent);
  color: var(--mm-accent);
}
.mm-library__heading { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mm-library__title {
  display: block;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.01em;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mm-library__subtitle {
  display: block;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11.5px;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mm-count {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 26px;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}
.mm-library__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 2px 16px 26px;
  scrollbar-gutter: stable;
}
.mm-library__inner {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 1080px;
  min-height: 100%;
  margin: 0 auto;
}

.mm-library__tools { display: flex; flex-direction: column; gap: 10px; padding: 4px 0 4px; }
.mm-search { position: relative; display: flex; align-items: center; min-width: 0; }
.mm-search__icon {
  position: absolute;
  left: 12px;
  display: inline-flex;
  color: var(--dsw-alias-label-tertiary);
  pointer-events: none;
}
.mm-search__input { padding: 0 36px 0 36px; }
.mm-search__clear {
  position: absolute;
  right: 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}
.mm-search__clear:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.mm-search__clear:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: 1px; }

.mm-library__actions { display: flex; gap: 8px; }
.mm-library__actions .mm-btn { flex: 1; height: 36px; }

.mm-library__toggle {
  position: relative;
  display: inline-flex;
  align-self: flex-start;
  align-items: center;
  gap: 7px;
  padding: 4px 4px 10px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  user-select: none;
}
.mm-toggle__input {
  position: absolute;
  width: 16px;
  height: 16px;
  margin: 0;
  opacity: 0;
  pointer-events: none;
}
.mm-toggle__box {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 5px;
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l4);
  color: transparent;
  transition: background-color 120ms ease, box-shadow 120ms ease, color 120ms ease;
}
.mm-toggle__input:checked + .mm-toggle__box {
  background: var(--mm-accent);
  box-shadow: inset 0 0 0 1px var(--mm-accent);
  color: var(--dsw-alias-label-primary-foreground);
}
.mm-toggle__input:focus-visible + .mm-toggle__box {
  outline: 2px solid var(--mm-focus);
  outline-offset: 2px;
}

.mm-library__loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 2px 14px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px;
}
.mm-spinner {
  flex: none;
  width: 16px;
  height: 16px;
  border: 2px solid color-mix(in srgb, var(--mm-accent) 22%, transparent);
  border-top-color: var(--mm-accent);
  border-radius: 50%;
  animation: mm-spin 800ms linear infinite;
}
@keyframes mm-spin { to { transform: rotate(360deg); } }
.mm-skeletons { display: flex; flex-direction: column; gap: 4px; }
.mm-skeleton { display: flex; align-items: center; gap: 12px; padding: 11px 8px; border-radius: 12px; }
.mm-skeleton__mark { flex: none; width: 36px; height: 36px; border-radius: 11px; background: var(--dsw-alias-bg-skeleton); }
.mm-skeleton__lines { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.mm-skeleton__line { display: block; width: 52%; height: 10px; border-radius: 999px; background: var(--dsw-alias-bg-skeleton); }
.mm-skeleton__line--short { width: 30%; height: 8px; }
.mm-skeleton__mark,
.mm-skeleton__line { animation: mm-pulse 1600ms ease-in-out infinite; }
@keyframes mm-pulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }

.mm-state { display: flex; align-items: flex-start; gap: 11px; padding: 14px; border-radius: 14px; font-size: 12.5px; line-height: 1.6; }
.mm-state--error {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, var(--dsw-alias-bg-layer-1));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-state-error-primary) 22%, transparent);
}
.mm-state__icon { flex: none; display: inline-flex; margin-top: 1px; color: var(--dsw-alias-state-error-primary); }
.mm-state__copy { min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.mm-state__text { color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.mm-state__actions { display: flex; flex-wrap: wrap; gap: 8px; }

.mm-notice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px;
  line-height: 1.6;
}
.mm-notice--info { background: color-mix(in srgb, var(--mm-accent) 6%, var(--dsw-alias-bg-layer-1)); }
.mm-notice__icon { flex: none; display: inline-flex; margin-top: 1px; color: var(--mm-accent); }
.mm-notice--error { color: var(--dsw-alias-state-error-primary); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-state-error-primary) 25%, transparent); }

.mm-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  max-width: 360px;
  margin: auto;
  padding: 22px 8px 32px;
  text-align: center;
}
.mm-empty__art {
  width: 100%;
  max-width: 232px;
  margin-bottom: 4px;
  padding: 4px 0 2px;
  border-radius: 26px;
  background: radial-gradient(ellipse at 50% 52%, color-mix(in srgb, var(--mm-accent) 8%, transparent), transparent 68%);
}
.mm-art { display: block; width: 100%; height: auto; overflow: visible; }
.mm-art__links path { fill: none; stroke: var(--mm-line); stroke-width: 1.5; stroke-linecap: round; }
.mm-art__root { fill: var(--dsw-alias-button-primary-fill); }
.mm-art__rootInk { fill: var(--dsw-alias-label-primary-foreground); opacity: 0.92; }
.mm-art__rootInk--faint { opacity: 0.42; }
.mm-art__leaf {
  fill: color-mix(in srgb, var(--mm-branch) 13%, var(--dsw-alias-bg-layer-1));
  stroke: color-mix(in srgb, var(--mm-branch) 44%, transparent);
  stroke-width: 1.2;
}
.mm-art__leaf--1 { --mm-branch: var(--mm-branch-1); }
.mm-art__leaf--2 { --mm-branch: var(--mm-branch-2); }
.mm-art__leaf--3 { --mm-branch: var(--mm-branch-3); }
.mm-art__leaf--4 { --mm-branch: var(--mm-branch-4); }
.mm-art__leaf--5 { --mm-branch: var(--mm-branch-5); }
.mm-art__dot--1 { fill: var(--mm-branch-1); }
.mm-art__dot--2 { fill: var(--mm-branch-2); }
.mm-art__dot--3 { fill: var(--mm-branch-3); }
.mm-art__dot--4 { fill: var(--mm-branch-4); }
.mm-art__dot--5 { fill: var(--mm-branch-5); }
.mm-art__spark { fill: var(--mm-accent); opacity: 0.55; }
.mm-art__spark--faint { opacity: 0.28; }
.mm-empty__title {
  margin-bottom: 7px;
  color: var(--dsw-alias-label-primary);
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.01em;
  line-height: 24px;
}
.mm-empty__body {
  max-width: 310px;
  margin: 0 0 16px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px;
  line-height: 1.65;
  text-wrap: pretty;
}
.mm-empty__actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.mm-empty__actions .mm-btn { height: 36px; min-width: 112px; }
.mm-empty__tip {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 18px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 18px;
}
.mm-empty__tipDot { opacity: 0.5; }
.mm-empty--search { max-width: 330px; margin-top: clamp(28px, 11vh, 110px); padding-top: 14px; }
.mm-empty--search .mm-empty__title { margin-bottom: 0; font-size: 13.5px; font-weight: 500; color: var(--dsw-alias-label-secondary); line-height: 22px; }
.mm-empty--search .mm-empty__body { margin: 0; }
.mm-empty__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 46px;
  margin-bottom: 6px;
  border-radius: 15px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-tertiary);
}
.mm-empty--search .mm-empty__icon { margin-bottom: 8px; }

.mm-library__list { display: flex; flex-direction: column; gap: 2px; margin: 2px -6px 0; }
.mm-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 6px 10px 8px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: inherit;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 140ms ease;
}
.mm-card:hover { background: var(--dsw-alias-interactive-bg-hover); }
.mm-card:active { background: var(--dsw-alias-interactive-bg-active); }
.mm-card:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: -2px; }
.mm-card__glyph {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: color-mix(in srgb, var(--mm-accent) 9%, var(--dsw-alias-bg-layer-1));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--mm-accent) 12%, transparent);
  color: var(--mm-accent);
  transition: background-color 140ms ease;
}
.mm-card:hover .mm-card__glyph { background: color-mix(in srgb, var(--mm-accent) 15%, var(--dsw-alias-bg-layer-1)); }
.mm-card__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.mm-card__name {
  display: block;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  font-size: 13.5px;
  font-weight: 500;
  letter-spacing: 0.005em;
  line-height: 19px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mm-card__meta {
  display: block;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11.5px;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.mm-card__tag {
  flex: none;
  padding: 4px 7px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 1;
  white-space: nowrap;
}
.mm-card__menu { flex: none; width: 28px; height: 28px; opacity: 0.55; transition: opacity 120ms ease, background-color 140ms ease; }
.mm-card:hover .mm-card__menu, .mm-card:focus-within .mm-card__menu { opacity: 1; }
.mm-card__menu:hover:not(:disabled) { opacity: 1; }

/* Wide library: a centred column, a toolbar row, and a card grid. */
@container mmlib (min-width: 600px) {
  .mm-library__tools { flex-direction: row; align-items: center; gap: 12px; padding-top: 6px; }
  .mm-search { flex: 1 1 240px; max-width: 380px; }
  .mm-library__actions { flex: 0 0 auto; }
  .mm-library__actions .mm-btn { flex: 0 0 auto; min-width: 112px; }
  .mm-library__list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 8px; }
  .mm-empty { max-width: 440px; }
  .mm-empty__art { max-width: 250px; }
}
@container mmlib (min-width: 1020px) {
  .mm-library__list { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 10px; }
}

/* ---------- wide canvas ---------- */

.mm-canvas {
  container: mmcanvas / inline-size;
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
}
.mm-canvas__bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 14px 9px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  z-index: 3;
}
.mm-canvas__nav { flex: none; display: flex; align-items: center; gap: 1px; min-width: 0; }
.mm-canvas__library {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 8px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 140ms ease;
}
.mm-canvas__library:hover { background: var(--dsw-alias-interactive-bg-hover); }
.mm-canvas__library:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: 1px; }
.mm-canvas__slash { margin: 0 2px; color: var(--dsw-alias-label-tertiary); font-size: 14px; opacity: 0.55; }
.mm-canvas__title {
  flex: 1;
  min-width: 60px;
  height: 34px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.01em;
  text-overflow: ellipsis;
  transition: border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
}
.mm-canvas__title::placeholder { color: var(--dsw-alias-label-tertiary); }
.mm-canvas__title:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); }
.mm-canvas__title:focus {
  outline: none;
  border-color: var(--mm-focus);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mm-focus) 15%, transparent);
}
.mm-canvas__save {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 18px;
  white-space: nowrap;
}
.mm-canvas__saveDot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.mm-canvas__save--saved { color: var(--dsw-alias-state-success-primary); }
.mm-canvas__save--saving .mm-canvas__saveDot { animation: mm-pulse 1200ms ease-in-out infinite; }
.mm-canvas__save--failed { color: var(--dsw-alias-state-error-primary); }
.mm-canvas__actions { flex: none; display: flex; align-items: center; gap: 2px; }

/* The find bar floats: it must not push the map down or stretch for many hits. */
.mm-find {
  position: absolute;
  top: 62px;
  left: 50%;
  z-index: 8;
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: min(420px, calc(100% - 28px));
  padding: 6px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 18px 50px color-mix(in srgb, #000 26%, transparent), 0 2px 6px color-mix(in srgb, #000 8%, transparent);
  transform: translateX(-50%);
  animation: mm-rise 140ms ease;
}
.mm-find__field { position: relative; display: flex; align-items: center; gap: 4px; }
.mm-find__icon { position: absolute; left: 10px; display: inline-flex; color: var(--dsw-alias-label-tertiary); pointer-events: none; }
.mm-find__input { height: 36px; padding: 0 72px 0 32px; }
.mm-find__count {
  position: absolute;
  right: 39px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.mm-find__close { position: absolute; right: 3px; width: 28px; height: 28px; }
.mm-find__empty { padding: 10px 10px 12px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; text-align: center; }
.mm-find__results { display: flex; flex-direction: column; gap: 1px; max-height: 288px; padding: 0 1px 2px; overflow-y: auto; }
.mm-find__hit {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  width: 100%;
  padding: 8px 9px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: inherit;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.mm-find__hit:hover { background: var(--dsw-alias-interactive-bg-hover); }
.mm-find__hit:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: -2px; }
.mm-find__hitIcon { flex: none; display: inline-flex; margin-top: 2px; color: var(--dsw-alias-label-tertiary); }
.mm-find__hitText { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mm-find__hitTitle { overflow: hidden; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 500; line-height: 18px; text-overflow: ellipsis; white-space: nowrap; }
.mm-find__hitPath { overflow: hidden; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 15px; text-overflow: ellipsis; white-space: nowrap; }

.mm-viewport {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  outline: none;
  cursor: grab;
  background-color: var(--dsw-alias-bg-base);
  background-image:
    radial-gradient(var(--mm-dot) 1.1px, transparent 1.2px),
    radial-gradient(62% 58% at 50% 46%, color-mix(in srgb, var(--mm-accent) 4%, transparent), transparent 72%);
  background-repeat: repeat, no-repeat;
  background-size: 24px 24px, auto;
}
.mm-viewport[data-panning="true"] { cursor: grabbing; }
.mm-viewport:focus-visible { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--mm-focus) 55%, transparent); }
.mm-viewport__world { position: absolute; top: 0; left: 0; transform-origin: 0 0; will-change: transform; }
.mm-viewport__state {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  text-align: center;
  pointer-events: none;
}
.mm-viewport__state svg { flex: none; }
.mm-viewport__state--error { color: var(--dsw-alias-state-error-primary); }
.mm-edges { position: absolute; top: 0; left: 0; overflow: visible; pointer-events: none; }
.mm-edge {
  fill: none;
  stroke: color-mix(in srgb, var(--mm-edge-accent, var(--dsw-alias-label-secondary)) 44%, transparent);
  stroke-width: 1.6;
  stroke-linecap: round;
  transition: stroke 150ms ease;
}
.mm-edge--to-selected { stroke: var(--mm-focus); stroke-width: 2.1; }
.mm-edge--drag { stroke: var(--mm-focus); stroke-width: 2.1; stroke-dasharray: 6 5; }
.mm-viewport[data-drag-motion="true"] .mm-edge {
  transition: d 170ms cubic-bezier(0.2, 0.8, 0.2, 1), stroke 150ms ease;
}

.mm-node {
  position: absolute;
  display: flex;
  align-items: center;
  --mm-node-bg: var(--dsw-alias-bg-layer-1);
  --mm-node-fg: var(--dsw-alias-label-primary);
  --mm-node-fg-muted: var(--dsw-alias-label-secondary);
  --mm-node-border: var(--dsw-alias-border-l3);
  --mm-node-text-muted: var(--dsw-alias-label-secondary);
  --mm-node-text-accent: var(--dsw-alias-state-business-primary);
  --mm-node-text-success: var(--dsw-alias-state-success-primary);
  --mm-node-text-warning: var(--dsw-alias-state-warn-primary);
  --mm-node-text-danger: var(--dsw-alias-state-error-primary);
  padding: 9px 12px;
  border: 1px solid var(--mm-node-border);
  border-radius: 12px;
  background: var(--mm-node-bg);
  color: var(--mm-node-fg);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  box-shadow: 0 1px 2px color-mix(in srgb, #000 6%, transparent), 0 6px 16px -8px color-mix(in srgb, #000 18%, transparent);
  transition: border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease, opacity 140ms ease;
}
.mm-node:hover { border-color: var(--dsw-alias-border-l4); }
.mm-node[data-selected="true"] {
  border-color: var(--mm-focus);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mm-focus) 20%, transparent), 0 8px 22px -10px color-mix(in srgb, #000 24%, transparent);
}
.mm-node[data-drop-state] {
  border-color: var(--mm-focus);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mm-focus) 22%, transparent), 0 8px 22px -10px color-mix(in srgb, #000 24%, transparent);
}
.mm-node[data-drop-state="before"],
.mm-node[data-drop-state="after"] {
  border-style: dashed;
}
.mm-node[data-depth="0"] {
  font-size: 19px;
  font-weight: 600;
  --mm-node-bg: var(--dsw-alias-button-primary-fill);
  --mm-node-fg: var(--dsw-alias-label-primary-foreground);
  --mm-node-fg-muted: color-mix(in srgb, var(--dsw-alias-label-primary-foreground) 68%, transparent);
  --mm-node-border: transparent;
  --mm-node-text-muted: color-mix(in srgb, var(--dsw-alias-label-primary-foreground) 72%, transparent);
  --mm-node-text-accent: color-mix(in srgb, var(--dsw-alias-label-primary-foreground) 72%, var(--dsw-alias-state-business-primary));
  --mm-node-text-success: color-mix(in srgb, var(--dsw-alias-label-primary-foreground) 72%, var(--dsw-alias-state-success-primary));
  --mm-node-text-warning: color-mix(in srgb, var(--dsw-alias-label-primary-foreground) 72%, var(--dsw-alias-state-warn-primary));
  --mm-node-text-danger: color-mix(in srgb, var(--dsw-alias-label-primary-foreground) 72%, var(--dsw-alias-state-error-primary));
  border-radius: 14px;
  background: var(--mm-node-bg);
  color: var(--mm-node-fg);
  box-shadow: 0 2px 5px color-mix(in srgb, #000 12%, transparent), 0 12px 26px -14px color-mix(in srgb, #000 38%, transparent);
}
.mm-node[data-depth="0"]:hover { border-color: var(--mm-node-border); }
.mm-node[data-depth="0"][data-selected="true"] {
  border-color: var(--mm-focus);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mm-focus) 26%, transparent), 0 12px 26px -14px color-mix(in srgb, #000 38%, transparent);
}
.mm-node[data-depth="1"] { font-size: 14.5px; font-weight: 600; }
.mm-node[data-depth="2"], .mm-node[data-depth="3"], .mm-node[data-depth="4"], .mm-node[data-depth="5"] { font-size: 13.5px; }
.mm-node[data-fill="blue"] {
  --mm-node-bg: color-mix(in srgb, var(--dsw-alias-state-business-primary) 14%, var(--dsw-alias-bg-layer-1));
  --mm-node-fg: var(--dsw-alias-label-primary);
  --mm-node-fg-muted: var(--dsw-alias-label-secondary);
  --mm-node-border: color-mix(in srgb, var(--dsw-alias-state-business-primary) 35%, var(--dsw-alias-border-l2));
  --mm-node-text-muted: var(--dsw-alias-label-secondary);
  --mm-node-text-accent: var(--dsw-alias-state-business-primary);
  --mm-node-text-success: var(--dsw-alias-state-success-primary);
  --mm-node-text-warning: var(--dsw-alias-state-warn-primary);
  --mm-node-text-danger: var(--dsw-alias-state-error-primary);
  background: var(--mm-node-bg);
  color: var(--mm-node-fg);
  border-color: var(--mm-node-border);
}
.mm-node[data-fill="green"] {
  --mm-node-bg: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, var(--dsw-alias-bg-layer-1));
  --mm-node-fg: var(--dsw-alias-label-primary);
  --mm-node-fg-muted: var(--dsw-alias-label-secondary);
  --mm-node-border: color-mix(in srgb, var(--dsw-alias-state-success-primary) 35%, var(--dsw-alias-border-l2));
  --mm-node-text-muted: var(--dsw-alias-label-secondary);
  --mm-node-text-accent: var(--dsw-alias-state-business-primary);
  --mm-node-text-success: var(--dsw-alias-state-success-primary);
  --mm-node-text-warning: var(--dsw-alias-state-warn-primary);
  --mm-node-text-danger: var(--dsw-alias-state-error-primary);
  background: var(--mm-node-bg);
  color: var(--mm-node-fg);
  border-color: var(--mm-node-border);
}
.mm-node[data-fill="amber"] {
  --mm-node-bg: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, var(--dsw-alias-bg-layer-1));
  --mm-node-fg: var(--dsw-alias-label-primary);
  --mm-node-fg-muted: var(--dsw-alias-label-secondary);
  --mm-node-border: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 38%, var(--dsw-alias-border-l2));
  --mm-node-text-muted: var(--dsw-alias-label-secondary);
  --mm-node-text-accent: var(--dsw-alias-state-business-primary);
  --mm-node-text-success: var(--dsw-alias-state-success-primary);
  --mm-node-text-warning: var(--dsw-alias-state-warn-primary);
  --mm-node-text-danger: var(--dsw-alias-state-error-primary);
  background: var(--mm-node-bg);
  color: var(--mm-node-fg);
  border-color: var(--mm-node-border);
}
.mm-node[data-fill="rose"] {
  --mm-node-bg: color-mix(in srgb, var(--dsw-alias-state-error-secondary) 14%, var(--dsw-alias-bg-layer-1));
  --mm-node-fg: var(--dsw-alias-label-primary);
  --mm-node-fg-muted: var(--dsw-alias-label-secondary);
  --mm-node-border: color-mix(in srgb, var(--dsw-alias-state-error-secondary) 38%, var(--dsw-alias-border-l2));
  --mm-node-text-muted: var(--dsw-alias-label-secondary);
  --mm-node-text-accent: var(--dsw-alias-state-business-primary);
  --mm-node-text-success: var(--dsw-alias-state-success-primary);
  --mm-node-text-warning: var(--dsw-alias-state-warn-primary);
  --mm-node-text-danger: var(--dsw-alias-state-error-primary);
  background: var(--mm-node-bg);
  color: var(--mm-node-fg);
  border-color: var(--mm-node-border);
}
.mm-node[data-fill="violet"] {
  --mm-node-bg: color-mix(in srgb, var(--dsw-alias-state-done-primary) 14%, var(--dsw-alias-bg-layer-1));
  --mm-node-fg: var(--dsw-alias-label-primary);
  --mm-node-fg-muted: var(--dsw-alias-label-secondary);
  --mm-node-border: color-mix(in srgb, var(--dsw-alias-state-done-primary) 38%, var(--dsw-alias-border-l2));
  --mm-node-text-muted: var(--dsw-alias-label-secondary);
  --mm-node-text-accent: var(--dsw-alias-state-business-primary);
  --mm-node-text-success: var(--dsw-alias-state-success-primary);
  --mm-node-text-warning: var(--dsw-alias-state-warn-primary);
  --mm-node-text-danger: var(--dsw-alias-state-error-primary);
  background: var(--mm-node-bg);
  color: var(--mm-node-fg);
  border-color: var(--mm-node-border);
}
.mm-node[data-fill="slate"] {
  --mm-node-bg: color-mix(in srgb, var(--dsw-alias-label-secondary) 12%, var(--dsw-alias-bg-layer-1));
  --mm-node-fg: var(--dsw-alias-label-primary);
  --mm-node-fg-muted: var(--dsw-alias-label-secondary);
  --mm-node-border: color-mix(in srgb, var(--dsw-alias-label-secondary) 30%, var(--dsw-alias-border-l2));
  --mm-node-text-muted: var(--dsw-alias-label-secondary);
  --mm-node-text-accent: var(--dsw-alias-state-business-primary);
  --mm-node-text-success: var(--dsw-alias-state-success-primary);
  --mm-node-text-warning: var(--dsw-alias-state-warn-primary);
  --mm-node-text-danger: var(--dsw-alias-state-error-primary);
  background: var(--mm-node-bg);
  color: var(--mm-node-fg);
  border-color: var(--mm-node-border);
}
.mm-node__content { flex: 1 1 auto; display: flex; align-items: center; gap: 8px; min-width: 0; }
.mm-node__accent { flex: none; align-self: stretch; width: 3px; border-radius: 999px; }
.mm-node__text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mm-node__title {
  display: block;
  min-width: 0;
  line-height: 1.32;
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.mm-node__badges { flex: none; display: flex; align-items: center; gap: 5px; }
.mm-node__noteMark {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--mm-node-fg-muted) 12%, transparent);
  color: var(--mm-node-fg-muted);
}
.mm-node__source {
  padding: 2px 6px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mm-node-fg-muted) 10%, transparent);
  color: var(--mm-node-fg-muted);
  font-size: 10px;
  line-height: 14px;
  white-space: nowrap;
}
.mm-node__source--unavailable { border-color: var(--dsw-alias-border-l3); border-style: dashed; background: transparent; }
.mm-node__fold {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 22px;
  height: 22px;
  padding: 0 5px;
  border: 0;
  border-radius: 7px;
  background: color-mix(in srgb, var(--mm-node-fg-muted) 12%, transparent);
  color: var(--mm-node-fg-muted);
  font-family: inherit;
  font-size: 10.5px;
  line-height: 1;
  cursor: pointer;
}
.mm-node__fold:hover { background: color-mix(in srgb, var(--mm-node-fg-muted) 20%, transparent); color: var(--mm-node-fg); }
.mm-node__fold:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: 1px; }
.mm-node__input {
  width: 100%;
  min-width: 0;
  padding: 0;
  margin: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  line-height: 1.32;
  resize: none;
  overflow: hidden;
  field-sizing: content;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.mm-node__input::placeholder { color: color-mix(in srgb, currentColor 46%, transparent); opacity: 1; }
.mm-node__resize {
  position: absolute;
  z-index: 2;
  padding: 0;
  border: 0;
  appearance: none;
  background: transparent;
  outline: 0;
  touch-action: none;
}
.mm-node__resize--x {
  top: 0;
  right: -4px;
  bottom: 0;
  width: 10px;
  cursor: col-resize;
}
.mm-node__resize--both {
  right: -4px;
  bottom: -4px;
  width: 16px;
  height: 16px;
  cursor: nwse-resize;
}
.mm-viewport[data-dragging="true"] { cursor: grabbing; }
.mm-viewport[data-dragging="true"] .mm-viewport__world { user-select: none; }
.mm-viewport[data-drag-motion="true"] .mm-viewport__world .mm-node {
  transition: transform 170ms cubic-bezier(0.2, 0.8, 0.2, 1), border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease, opacity 140ms ease;
  will-change: transform;
}
.mm-node[data-drag-role="source"] {
  opacity: 0.28;
  border-style: dashed;
  box-shadow: none;
}
.mm-node[data-dragging-enter="true"] { animation: mm-drag-enter 120ms ease; }
@keyframes mm-drag-enter { from { opacity: 0; } to { opacity: 1; } }

/* The destination slot occupies the dragged node's exact preview box. */
.mm-node.mm-drag-slot {
  z-index: 1;
  padding: 9px 12px;
  border: 1px dashed var(--mm-focus);
  border-radius: 12px;
  background: color-mix(in srgb, var(--mm-focus) 8%, var(--dsw-alias-bg-layer-1));
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--mm-focus) 11%, transparent);
  pointer-events: none;
  transition: none;
  animation: mm-drop-in 130ms ease;
}
.mm-node.mm-drag-slot .mm-node__content { opacity: 0.28; }
.mm-node.mm-drag-slot .mm-node__accent { opacity: 0.8; }
@keyframes mm-drop-in { from { opacity: 0; } to { opacity: 1; } }

.mm-drag-label {
  position: absolute;
  z-index: 40;
  max-width: calc(100% - 24px);
  padding: 5px 9px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  box-shadow: 0 8px 20px -12px color-mix(in srgb, #000 34%, transparent), 0 2px 6px color-mix(in srgb, #000 8%, transparent);
  font-size: 11.5px;
  line-height: 16px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transform: translate(-50%, -100%);
  pointer-events: none;
  animation: mm-rise 120ms ease;
}

.mm-drag-ghost {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 36;
  opacity: 0.82;
  pointer-events: none;
  will-change: transform;
}
.mm-drag-ghost .mm-node.mm-drag-ghost__card {
  position: relative;
  top: auto;
  left: auto;
  width: 100%;
  height: 100%;
  min-height: 0;
  box-shadow: 0 18px 38px -14px color-mix(in srgb, #000 42%, transparent), 0 6px 14px -6px color-mix(in srgb, #000 24%, transparent);
  transform: scale(1.02);
  transform-origin: center;
  transition: none;
  pointer-events: none;
}
.mm-drag-ghost__count {
  position: absolute;
  top: -9px;
  right: -9px;
  min-width: 24px;
  height: 22px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-primary-foreground);
  box-shadow: 0 2px 6px color-mix(in srgb, #000 24%, transparent);
  font-size: 11px;
  font-weight: 600;
  line-height: 22px;
  text-align: center;
  white-space: nowrap;
}
.mm-drag-ghost__invalid {
  position: absolute;
  top: calc(100% + 8px);
  left: 50%;
  padding: 5px 9px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-state-error-primary);
  box-shadow: 0 8px 20px -12px color-mix(in srgb, #000 30%, transparent);
  font-size: 11.5px;
  line-height: 16px;
  white-space: nowrap;
  transform: translateX(-50%);
}

/* Hidden whole-map measurement stage. It stays laid out (never display:none)
   so real fonts, wrapping and badges produce the same boxes as the canvas. */
.mm-tidy-stage {
  position: absolute;
  top: 0;
  left: -100000px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 720px;
  visibility: hidden;
  pointer-events: none;
  z-index: -1;
}
.mm-tidy-stage .mm-node.mm-tidy-card {
  position: relative;
  left: auto;
  top: auto;
  width: max-content;
  max-width: none;
  min-width: 0;
  min-height: 0;
  opacity: 1;
  box-shadow: none;
  transition: none;
}
.mm-tidy-card--natural .mm-node__title { white-space: nowrap; }

.mm-toast {
  position: absolute;
  left: 50%;
  bottom: 18px;
  z-index: 30;
  max-width: calc(100% - 32px);
  padding: 8px 14px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  box-shadow: 0 10px 28px -14px color-mix(in srgb, #000 32%, transparent), 0 2px 6px color-mix(in srgb, #000 8%, transparent);
  font-size: 12.5px;
  line-height: 18px;
  text-align: center;
  transform: translateX(-50%);
  pointer-events: none;
  animation: mm-rise 140ms ease;
}

/* ---------- floating node toolbar ---------- */

.mm-node-toolbar {
  position: absolute;
  z-index: 20;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  max-width: calc(100vw - 16px);
  padding: 5px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 14px 34px -16px color-mix(in srgb, #000 32%, transparent), 0 2px 6px color-mix(in srgb, #000 8%, transparent);
  animation: mm-rise 140ms ease;
}
.mm-node-toolbar__group { display: flex; align-items: center; gap: 1px; }
.mm-node-toolbar__sep { flex: none; width: 1px; height: 20px; margin: 0 4px; background: var(--dsw-alias-border-l2); }
.mm-node-toolbar__btn {
  appearance: none;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-family: inherit;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, opacity 120ms ease;
}
.mm-node-toolbar__btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.mm-node-toolbar__btn[aria-pressed="true"] { background: color-mix(in srgb, var(--mm-focus) 14%, transparent); color: var(--dsw-alias-label-primary); }
.mm-node-toolbar__btn--danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); color: var(--dsw-alias-state-error-primary); }
.mm-node-toolbar__btn:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: -2px; }
.mm-node-toolbar__btn:disabled { opacity: 0.35; cursor: not-allowed; }
.mm-node-toolbar svg { flex: none; }
.mm-node-popover {
  position: fixed;
  z-index: 40;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 176px;
  max-width: min(260px, calc(100vw - 16px));
  max-height: min(360px, calc(100vh - 16px));
  padding: 6px;
  overflow-y: auto;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  box-shadow: 0 18px 44px -18px color-mix(in srgb, #000 34%, transparent), 0 2px 6px color-mix(in srgb, #000 8%, transparent);
  --mm-node-text-muted: var(--dsw-alias-label-secondary);
  --mm-node-text-accent: var(--dsw-alias-state-business-primary);
  --mm-node-text-success: var(--dsw-alias-state-success-primary);
  --mm-node-text-warning: var(--dsw-alias-state-warn-primary);
  --mm-node-text-danger: var(--dsw-alias-state-error-primary);
  --mm-swatch-blue: color-mix(in srgb, var(--dsw-alias-state-business-primary) 42%, var(--dsw-alias-bg-layer-1));
  --mm-swatch-green: color-mix(in srgb, var(--dsw-alias-state-success-primary) 42%, var(--dsw-alias-bg-layer-1));
  --mm-swatch-amber: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 42%, var(--dsw-alias-bg-layer-1));
  --mm-swatch-rose: color-mix(in srgb, var(--dsw-alias-state-error-secondary) 42%, var(--dsw-alias-bg-layer-1));
  --mm-swatch-violet: color-mix(in srgb, var(--dsw-alias-state-done-primary) 42%, var(--dsw-alias-bg-layer-1));
  --mm-swatch-slate: color-mix(in srgb, var(--dsw-alias-label-secondary) 34%, var(--dsw-alias-bg-layer-1));
}
.mm-node-popover__title {
  padding: 4px 8px 5px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 16px;
}
.mm-node-popover__item {
  appearance: none;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 32px;
  padding: 0 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 18px;
  text-align: left;
  cursor: pointer;
}
.mm-node-popover__item:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.mm-node-popover__item:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: -2px; }
.mm-node-popover__item[aria-checked="true"] { background: color-mix(in srgb, var(--mm-focus) 12%, transparent); font-weight: 600; }
.mm-node-popover__item:disabled { opacity: 0.4; cursor: not-allowed; }
.mm-node-popover__swatch {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
}
.mm-node-popover__swatch--fill { border: 1px solid var(--dsw-alias-border-l2); }

/* ---------- bottom dock ---------- */

.mm-canvas__foot {
  flex: none;
  display: flex;
  justify-content: center;
  padding: 10px 14px 16px;
  background: var(--dsw-alias-bg-base);
}
.mm-dock {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 2px;
  max-width: 100%;
  padding: 6px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 12px 32px -14px color-mix(in srgb, #000 28%, transparent), 0 2px 6px color-mix(in srgb, #000 8%, transparent);
}
.mm-dock__group { display: flex; align-items: center; gap: 1px; }
.mm-dock__sep { flex: none; width: 1px; height: 20px; margin: 0 5px; background: var(--dsw-alias-border-l2); }
.mm-dock__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 9px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}
.mm-dock__btn svg { flex: none; }
.mm-dock__btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.mm-dock__btn:active:not(:disabled) { background: var(--dsw-alias-interactive-bg-active); }
.mm-dock__btn:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: 1px; }
.mm-dock__btn:disabled { opacity: 0.35; cursor: not-allowed; }
.mm-dock__btn--accent { background: color-mix(in srgb, var(--mm-accent) 9%, transparent); color: var(--mm-accent); }
.mm-dock__btn--accent:hover:not(:disabled) { background: color-mix(in srgb, var(--mm-accent) 16%, transparent); color: var(--mm-accent); }
.mm-dock__btn--danger { color: var(--dsw-alias-state-error-primary); }
.mm-dock__btn--danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 11%, transparent); color: var(--dsw-alias-state-error-primary); }
.mm-dock__btn[aria-pressed="true"] { background: color-mix(in srgb, var(--mm-accent) 11%, transparent); color: var(--mm-accent); }
.mm-dock__zoom { display: flex; align-items: center; gap: 1px; }
.mm-dock__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.mm-dock__icon:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.mm-dock__icon:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: 1px; }
.mm-canvas__zoomValue { min-width: 42px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 11.5px; font-variant-numeric: tabular-nums; }

/* ---------- detail drawer ---------- */

.mm-drawer {
  position: absolute;
  top: 14px;
  right: 14px;
  bottom: 14px;
  z-index: 4;
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: min(344px, calc(100% - 28px));
  padding: 16px;
  overflow-y: auto;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 24px 60px color-mix(in srgb, #000 25%, transparent), 0 2px 6px color-mix(in srgb, #000 8%, transparent);
  animation: mm-drawer-in 170ms ease;
}
@keyframes mm-drawer-in { from { opacity: 0; transform: translateX(10px); } to { opacity: 1; transform: translateX(0); } }
.mm-drawer__eyebrow { color: var(--dsw-alias-label-tertiary); font-size: 10.5px; font-weight: 600; letter-spacing: 0.08em; line-height: 14px; text-transform: uppercase; }
.mm-drawer__head { display: flex; align-items: flex-start; gap: 8px; margin-top: -6px; }
.mm-drawer__title { flex: 1; min-width: 0; padding-top: 1px; color: var(--dsw-alias-label-primary); font-size: 15px; font-weight: 600; line-height: 22px; overflow-wrap: anywhere; }
.mm-shortcuts { display: flex; flex-direction: column; gap: 0; margin: 0; padding: 0; list-style: none; }
.mm-shortcuts__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 9px 2px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px;
  line-height: 18px;
}
.mm-shortcuts__row:last-child { border-bottom: 0; }
.mm-shortcuts__keys { flex: none; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; max-width: 58%; }
.mm-shortcuts__keys kbd { margin-right: 0; white-space: nowrap; }
.mm-field { display: flex; flex-direction: column; gap: 6px; }
.mm-field__top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.mm-field__label { color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 500; }
.mm-field__count { color: var(--dsw-alias-label-tertiary); font-size: 11px; font-variant-numeric: tabular-nums; }
.mm-field textarea {
  width: 100%;
  min-height: 132px;
  padding: 10px 12px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.6;
  resize: vertical;
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l2);
  transition: box-shadow 140ms ease;
}
.mm-field textarea::placeholder { color: var(--dsw-alias-label-tertiary); }
.mm-field textarea:focus { outline: none; box-shadow: inset 0 0 0 1px var(--mm-focus), 0 0 0 3px color-mix(in srgb, var(--mm-focus) 16%, transparent); }
.mm-source {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 12px;
  background: var(--dsw-alias-bg-base);
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
}
.mm-source__label { color: var(--dsw-alias-label-tertiary); font-size: 11px; font-weight: 600; letter-spacing: 0.04em; }
.mm-source__id {
  padding: 5px 7px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsw-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  overflow-wrap: anywhere;
}
.mm-source__empty { color: var(--dsw-alias-label-tertiary); }
.mm-source .mm-btn { align-self: flex-start; }

/* ---------- modal ---------- */

.mm-modalBackdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: color-mix(in srgb, #000 46%, transparent);
  -webkit-backdrop-filter: blur(6px);
  backdrop-filter: blur(6px);
  animation: mm-fade 160ms ease;
}
@keyframes mm-fade { from { opacity: 0; } to { opacity: 1; } }
.mm-modal {
  display: flex;
  flex-direction: column;
  width: min(580px, 100%);
  max-height: min(720px, 90vh);
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 20px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 24px 70px color-mix(in srgb, #000 32%, transparent), 0 2px 6px color-mix(in srgb, #000 8%, transparent);
  animation: mm-rise 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
@keyframes mm-rise { from { opacity: 0; transform: translateY(8px) scale(0.985); } to { opacity: 1; transform: translateY(0) scale(1); } }
.mm-modal__head { flex: none; display: flex; align-items: center; gap: 12px; padding: 18px 16px 12px 22px; }
.mm-modal__title { flex: 1; min-width: 0; color: var(--dsw-alias-label-primary); font-size: 16px; font-weight: 600; letter-spacing: 0.01em; line-height: 24px; }
.mm-modal__close {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.mm-modal__close:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.mm-modal__close:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: 1px; }
.mm-modal__body { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 14px; padding: 0 22px 4px; overflow-y: auto; }
.mm-modal__foot { flex: none; display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; padding: 16px 22px 18px; }
.mm-modal__foot .mm-spacer { flex: 1; }
.mm-modal textarea {
  width: 100%;
  min-height: 200px;
  padding: 12px 14px;
  border: 1px solid transparent;
  border-radius: 12px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsw-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12.5px;
  line-height: 1.65;
  resize: vertical;
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l2);
}
.mm-modal textarea::placeholder { color: var(--dsw-alias-label-tertiary); }
.mm-modal textarea:focus { outline: none; box-shadow: inset 0 0 0 1px var(--mm-focus), 0 0 0 3px color-mix(in srgb, var(--mm-focus) 16%, transparent); }
.mm-preview {
  max-height: 304px;
  padding: 6px;
  overflow-y: auto;
  border-radius: 12px;
  background: var(--dsw-alias-bg-base);
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l2);
  font-size: 12.5px;
  line-height: 1.5;
}
.mm-preview__row { display: flex; align-items: flex-start; gap: 8px; padding: 5px 8px; border-radius: 7px; }
.mm-preview__row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.mm-preview__row--root { font-weight: 600; }
.mm-preview__bullet { flex: none; width: 14px; color: var(--dsw-alias-label-tertiary); font-size: 10px; line-height: 19px; text-align: center; }
.mm-preview__count { color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.mm-hint { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.mm-hint--error { color: var(--dsw-alias-state-error-primary); }

/* The reply action inherits the host's action bar; only the glyph picks up the
   accent colour so the new entry reads as part of this plugin. */
.mm-replyAction svg { color: var(--mm-accent); }
.mm-replyAction:hover:not(:disabled) { color: var(--dsw-alias-label-primary); }

/* ---------- context menus ---------- */

.mm-menu {
  position: fixed;
  z-index: 50;
  min-width: 176px;
  padding: 5px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 16px 40px color-mix(in srgb, #000 24%, transparent), 0 2px 6px color-mix(in srgb, #000 8%, transparent);
  animation: mm-rise 120ms ease;
}
.mm-menu__item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 18px;
  text-align: left;
  cursor: pointer;
}
.mm-menu__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-menu__hint { flex: none; color: var(--dsw-alias-label-tertiary); font-size: 10.5px; line-height: 18px; }
.mm-menu__item:hover { background: var(--dsw-alias-interactive-bg-hover); }
.mm-menu__item:focus-visible { outline: 2px solid var(--mm-focus); outline-offset: -2px; }
.mm-menu__item--danger { color: var(--dsw-alias-state-error-primary); }
.mm-menu__item--danger:hover { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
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

/* Narrow main panel: keep the title, save state and primary affordances visible. */
@container mmcanvas (max-width: 760px) {
  .mm-canvas__bar { gap: 6px; padding-inline: 10px; }
  .mm-canvas__library span { display: none; }
  .mm-canvas__slash { display: none; }
  .mm-canvas__actions .mm-btn:not(.mm-btn--icon) { width: 30px; padding: 0; }
  .mm-canvas__actions .mm-btn:not(.mm-btn--icon) span { display: none; }
}
@container mmcanvas (max-width: 620px) {
  .mm-drawer { top: auto; right: 10px; bottom: 10px; left: 10px; width: auto; max-height: 58%; }
}
@media (max-width: 560px) {
  .mm-modalBackdrop { align-items: flex-end; padding: 12px; }
  .mm-modal { max-height: 88vh; border-radius: 18px; }
  .mm-modal__head { padding-left: 18px; }
  .mm-modal__body { padding-inline: 18px; }
  .mm-modal__foot { padding-inline: 18px; }
}
@media (prefers-reduced-motion: reduce) {
  .mm-root *,
  .mm-root *::before,
  .mm-root *::after { animation-duration: 0.001ms !important; animation-iteration-count: 1 !important; transition-duration: 0.001ms !important; }
}
`
