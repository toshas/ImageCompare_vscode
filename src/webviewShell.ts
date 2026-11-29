/**
 * Single source of truth for the ImageCompare webview shell (styles + body),
 * rendered identically by the production panel (imageCompareProvider.getHtmlContent)
 * and the Playwright test harness (test/webview/harness.ts).
 */

export const WEBVIEW_STYLES = `* { margin: 0; padding: 0; box-sizing: border-box; }
body {
  background: var(--vscode-editor-background, #1a1a1a);
  color: var(--vscode-editor-foreground, #fff);
  font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
  height: 100vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

#loading {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--vscode-descriptionForeground, #888);
}
#loading.hidden { display: none; }

#viewer {
  display: none;
  flex: 1;
  position: relative;
  overflow: hidden;
  cursor: grab;
}
#viewer.active { display: block; }
#viewer.dragging { cursor: grabbing; }

#canvas {
  position: absolute;
  top: 50%;
  left: 50%;
  transform-origin: center center;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
}

#image-loader {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  z-index: 5;
  pointer-events: none;
}
#image-loader.active { display: flex; }
#viewer.has-carousel #image-loader {
  left: calc(50% + var(--carousel-offset, 0px) / 2);
}
#loader-spinner {
  width: 32px;
  height: 32px;
  border: 3px solid var(--vscode-editor-background, #333);
  border-top-color: var(--vscode-textLink-foreground, #0af);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to { transform: rotate(360deg); }
}
#canvas.preview {
  opacity: 0.5;
  filter: blur(2px);
}
/* Terminal notice for an emptied comparison; the canvas is hidden under it, never left showing a stale frame (docs/loading-architecture.md: empty-comparison-is-terminal). */
#canvas.hidden { display: none; }
#empty-notice {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  display: none;
  max-width: 80%;
  text-align: center;
  z-index: 6;
  pointer-events: none;
}
#empty-notice.active { display: block; }
/* Gated on the class, like the spinner's: the offset variable outlives the carousel it was set for. */
#viewer.has-carousel #empty-notice {
  left: calc(50% + var(--carousel-offset, 0px) / 2);
}
#empty-notice-title {
  font-size: 15px;
  color: var(--vscode-foreground, #ccc);
  margin-bottom: 6px;
}
#empty-notice-detail {
  font-size: 12px;
  color: var(--vscode-descriptionForeground, #999);
  word-break: break-all;
}

/* Floating panel (navigator + crop) */
#floating-panel {
  position: absolute;
  top: 10px;
  right: 10px;
  background: rgba(0, 0, 0, 0.85);
  border: 1px solid var(--vscode-panel-border, #444);
  border-radius: 6px;
  z-index: 20;
  min-width: 160px;
  max-width: 168px;
  user-select: none;
}
#fp-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1px 6px;
  cursor: pointer;
  background: rgba(255,255,255,0.18);
  border-radius: 6px 6px 0 0;
  font-size: 11px;
  font-weight: 600;
  color: #ccc;
  letter-spacing: 0.3px;
}
#fp-collapse-btn {
  cursor: pointer;
  font-size: 18px;
  padding: 0 2px;
  line-height: 1;
  color: #fff;
}
#fp-body { padding: 4px; }
#floating-panel.collapsed #fp-body { display: none; }
#floating-panel.collapsed { min-width: auto; }
#floating-panel.collapsed #fp-header { border-radius: 6px; }
#fp-minimap {
  position: relative;
  margin-bottom: 4px;
}
#thumb-canvas {
  display: block;
  margin: 0 auto;
  max-width: 160px;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
}
#thumb-viewport {
  position: absolute;
  border: 2px solid #f0f;
  pointer-events: none;
  box-sizing: border-box;
  display: none;
}
#fp-actions {
  display: flex;
  gap: 4px;
  justify-content: flex-end;
}
#crop-btn {
  padding: 3px 8px;
  background: var(--vscode-button-secondaryBackground, #444);
  color: var(--vscode-button-secondaryForeground, #fff);
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 11px;
}
#crop-btn:hover { background: var(--vscode-button-secondaryHoverBackground, #555); }
#crop-btn.active {
  background: var(--vscode-button-background, #0078d4);
  color: var(--vscode-button-foreground, #fff);
}
#delete-btn, #pptx-btn, #results-btn {
  padding: 3px 8px;
  background: var(--vscode-button-secondaryBackground, #444);
  color: var(--vscode-button-secondaryForeground, #fff);
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 11px;
}
#delete-btn:hover { background: #a33; }
#delete-btn:disabled { opacity: 0.4; cursor: default; background: var(--vscode-button-secondaryBackground, #444); }
#pptx-btn:hover { background: #383; }
#results-btn:hover { background: #335; }
#pptx-btn.busy {
  position: relative;
  color: transparent;
  cursor: default;
}
#pptx-btn.busy::after {
  content: '';
  position: absolute;
  inset: 0;
  margin: auto;
  width: 10px;
  height: 10px;
  border: 2px solid var(--vscode-button-secondaryForeground, #fff);
  border-top-color: transparent;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

/* Crop overlay */
#crop-overlay {
  position: absolute;
  inset: 0;
  z-index: 15;
  cursor: crosshair;
}
.crop-dim {
  position: absolute;
  background: rgba(0, 0, 0, 0.5);
  pointer-events: none;
}
.crop-rect {
  position: absolute;
  border: 2px solid #0f0;
  box-sizing: border-box;
  pointer-events: none;
}
.crop-handle {
  position: absolute;
  width: 10px;
  height: 10px;
  background: #fff;
  border: 1px solid #333;
  border-radius: 2px;
  z-index: 16;
}
.crop-toolbar {
  position: absolute;
  transform: translateX(-50%);
  display: flex;
  gap: 4px;
  z-index: 16;
}
.crop-toolbar-btn {
  padding: 3px 10px;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 11px;
}
.crop-confirm {
  background: #2ea043;
  color: #fff;
}
.crop-confirm:hover { background: #3fb950; }
.crop-cancel {
  background: var(--vscode-button-secondaryBackground, #444);
  color: var(--vscode-button-secondaryForeground, #fff);
}
.crop-cancel:hover { background: var(--vscode-button-secondaryHoverBackground, #555); }

#info {
  background: var(--vscode-sideBar-background, #2a2a2a);
  padding: 6px 12px;
  display: flex;
  align-items: center;
  font-size: 13px;
  flex-shrink: 0;
  min-height: 36px;
  gap: 12px;
  border-top: 1px solid var(--vscode-panel-border, #333);
}
#info.hidden { display: none; }

/* One scrollable row, never wrapping: #info is flex-shrink:0, so a wrapped pill wall grew the bar and ate the viewer at high modality counts. position:relative makes a pill's offsetLeft the scroll coordinate (docs/loading-architecture.md: selection-centres-on-navigation). */
#modality-selector {
  position: relative;
  display: flex;
  gap: 4px;
  flex-wrap: nowrap;
  align-items: center;
  min-width: 0;
  /* Capped so #status keeps a readable share: the strip's natural width is unbounded and #status collapses to 0 before it. Fewer pills visible than the old wrap showed, deliberately — the wrap paid for them in viewer height. */
  max-width: 60%;
  /* The active pill's ring is a 2px OUTER box-shadow and :hover scales 5%, both outside the pill's box, so the strip pads on EVERY side — vertically the overflow crops them, and horizontally the first and last pill's ring falls outside the scroll range at either end. 5% of a long pill outgrows this padding, so the end pills scale from their outer edge instead, and a sole pill, which has no inner side to grow into, is underlined rather than scaled (below). */
  padding: 4px;
  overflow-x: auto;
  overflow-y: hidden;
  /* No scrollbar: Chromium's is an OVERLAY here, so on a 22px strip it painted across a quarter of the pills, and reserving space for it cost the whole info bar 12px of permanent height. The strip's affordance is the active pill, which every navigation scrolls into view. */
  scrollbar-width: none;
}
#modality-selector::-webkit-scrollbar { display: none; }
/* Every gesture on the row is the row's own, in every layout: a browser pan cannot be handed to a pill lifted mid-gesture (docs/pointer-input.md: row-owns-touch). */
#modality-selector { touch-action: none; }

#status {
  color: var(--vscode-descriptionForeground, #888);
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  line-height: 1.2;
}
#status-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
/* Direct #info child so flex reserves its width — nested under #status it got squeezed under the help button. */
#status-info {
  flex-shrink: 0;
  white-space: nowrap;
  color: var(--vscode-descriptionForeground, #888);
}
#status-info:empty { display: none; }

.modality-btn {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: opacity 0.15s, transform 0.15s;
  border: none;
  color: #000;
  user-select: none;
  position: relative;
  flex-shrink: 0;
  white-space: nowrap;
}
/* Only a pointer that can hover gets the hover look: a tap on a phone would leave it stuck on. */
@media (hover: hover) {
  .modality-btn:hover { transform: scale(1.05); }
  .modality-btn:first-child { transform-origin: left center; }
  .modality-btn:last-child { transform-origin: right center; }
  .modality-btn:only-child:hover { transform: none; text-decoration: underline; }
}
/* A lifted pill follows the pointer with no easing; the others slide aside on the base transition. */
.modality-btn.pill-dragging { transition: none; z-index: 2; cursor: grabbing; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.6); }
#modality-selector.pill-reordering { cursor: grabbing; }

/* Native title= tooltips drop on re-render and never reappear without leaving the pill, so pills use this instead. */
#pill-tooltip, #name-tooltip {
  position: fixed;
  z-index: 200;
  display: none;
  max-width: min(70vw, 700px);
  padding: 6px 9px;
  border-radius: 5px;
  background: var(--vscode-editorHoverWidget-background, #252526);
  color: var(--vscode-editorHoverWidget-foreground, #ccc);
  border: 1px solid var(--vscode-editorHoverWidget-border, #454545);
  font-family: var(--vscode-editor-font-family, monospace);
  font-size: 11px;
  line-height: 1.4;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  pointer-events: none;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
}
#pill-tooltip.visible, #name-tooltip.visible { display: block; }
#copy-toast {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 201;
  padding: 8px 14px;
  border-radius: 6px;
  background: var(--vscode-notifications-background, #2a2a2a);
  color: var(--vscode-notifications-foreground, #ccc);
  border: 1px solid var(--vscode-panel-border, #444);
  font-size: 12px;
  opacity: 0;
  transition: opacity 0.15s;
  pointer-events: none;
}
#copy-toast.visible { opacity: 1; }
/* The comparison's own context menu: one implementation, so the standalone offers exactly what the panel does (docs/standalone.md: affordances-rendered-by-the-webview). */
#context-menu {
  position: fixed;
  z-index: 202;
  display: none;
  min-width: 150px;
  padding: 4px 0;
  border-radius: 5px;
  background: var(--vscode-menu-background, #252526);
  border: 1px solid var(--vscode-menu-border, #454545);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.5);
}
#context-menu.visible { display: block; }
.context-menu-item {
  display: block;
  width: 100%;
  padding: 5px 22px 5px 12px;
  border: none;
  background: none;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  color: var(--vscode-menu-foreground, #ccc);
}
.context-menu-item:hover {
  background: var(--vscode-menu-selectionBackground, #04395e);
  color: var(--vscode-menu-selectionForeground, #fff);
}
.context-menu-sep {
  height: 1px;
  margin: 4px 0;
  background: var(--vscode-menu-separatorBackground, #454545);
}
#copy-toast.has-action { pointer-events: auto; }
#copy-toast.error { color: var(--vscode-errorForeground, #f66); }
#notice-action {
  margin-left: 10px;
  border: none;
  background: none;
  padding: 0;
  cursor: pointer;
  font: inherit;
  text-decoration: underline;
  color: var(--vscode-textLink-foreground, #4daafc);
}
.modality-btn.active {
  opacity: 1;
  box-shadow: 0 0 0 2px var(--vscode-focusBorder, #fff);
}
.modality-btn.inactive { opacity: 0.4; }
/* Hidden modality: grayed but clickable; keyboard cycling skips it (docs/session-files.md: hidden-is-presentation-only). */
.modality-btn.hidden-modality { opacity: 0.25; filter: grayscale(1); }
.modality-btn.hidden-modality.active { opacity: 0.55; }

#reorder-buttons {
  display: flex;
  gap: 2px;
  flex-shrink: 0;
  align-items: center;
}
.reorder-btn {
  background: var(--vscode-button-secondaryBackground, #444);
  color: var(--vscode-button-secondaryForeground, #fff);
  width: 24px;
  height: 24px;
  padding: 0;
  border-radius: 4px;
  font-size: 14px;
  cursor: pointer;
  border: none;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.reorder-btn:hover { background: var(--vscode-button-secondaryHoverBackground, #555); }

#help-btn {
  background: var(--vscode-button-secondaryBackground, #444);
  color: var(--vscode-button-secondaryForeground, #fff);
  width: 24px;
  height: 24px;
  padding: 0;
  border-radius: 50%;
  font-size: 14px;
  font-weight: bold;
  cursor: pointer;
  border: none;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
#help-btn:hover { background: var(--vscode-button-secondaryHoverBackground, #555); }

#progress-container {
  position: absolute;
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
  background: var(--vscode-notifications-background, rgba(0, 0, 0, 0.8));
  border: 1px solid var(--vscode-panel-border, #444);
  border-radius: 8px;
  padding: 12px 20px;
  z-index: 50;
  display: none;
  min-width: 250px;
  text-align: center;
}
#progress-container.active { display: block; }
#progress-text {
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--vscode-descriptionForeground, #aaa);
}
#progress-bar {
  width: 100%;
  height: 6px;
  background: var(--vscode-progressBar-background, #333);
  border-radius: 3px;
  overflow: hidden;
}
#progress-fill {
  height: 100%;
  background: var(--vscode-progressBar-background, #0af);
  width: 0%;
  transition: width 0.1s;
}

/* Carousel styles */
/* Not a native scroll container: the wall is transform-positioned and steps land whole row heights, keeping the grid pixel-stationary (docs/loading-architecture.md). */
#carousel {
  display: none;
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: var(--vscode-sideBar-background, rgba(0, 0, 0, 0.85));
  border-right: 1px solid var(--vscode-panel-border, #333);
  overflow: hidden;
  z-index: 10;
}
#carousel.active { display: block; }
#carousel-wall { position: relative; will-change: transform; }
/* Horizontal scroll kicks in only when tiles at their floor cannot fit the pane width. */
#carousel-hscroll { position: absolute; inset: 0; overflow-x: auto; overflow-y: hidden; }
#carousel-hscroll::-webkit-scrollbar { height: 6px; }
#carousel-hscroll::-webkit-scrollbar-track { background: transparent; }
#carousel-hscroll::-webkit-scrollbar-thumb { background: var(--vscode-scrollbarSlider-activeBackground, #444); border-radius: 3px; }
#carousel-thumb {
  position: absolute;
  top: 0;
  right: 1px;
  width: 6px;
  border-radius: 3px;
  background: var(--vscode-scrollbarSlider-activeBackground, #444);
  opacity: 0;
  transition: opacity 0.3s;
  z-index: 2;
}
#carousel:hover #carousel-thumb,
#carousel.scrolling #carousel-thumb { opacity: 1; }
/* Below 3x the circle, a tile click is a coin-flip between navigate and vote (docs/session-files.md: tiny-tiles-never-vote). */
#carousel.tiny-tiles .winner-circle { pointer-events: none; }

/* 1px top+bottom on adjacent rows = 2px vertical space, matching the 2px column gap — an equidistant wall, no separator lines. */
/* No transitions on selection styling: the wall jumps instantly, so a fading highlight pulses the center on every step. */
/* Absolutely positioned: rows are a recycled pool placed at tupleIndex * rowHeight inside the virtual wall. */
/* Containment bounds paint, layout and hit-testing to the row: a profile of a wide grid spent ~2000ms of 4000 in Paint (12055 of them), Layerize and HitTest, against 270ms of script (docs/loading-architecture.md: rows-contain-their-own-paint). */
.carousel-row {
  position: absolute;
  left: 0;
  right: 0;
  padding: 1px 6px;
  /* Explicit, because absolutely-positioned tiles no longer size their row (docs/loading-architecture.md: columns-virtualize-like-rows). */
  height: calc(var(--thumb-size, 50px) + 2px);
  cursor: pointer;
  contain: content;
}
/* The row's padding is the column axis's origin: main.ts mirrors it as CAROUSEL_ROW_PAD to place a tile and to centre a column (docs/loading-architecture.md: columns-virtualize-like-rows, selection-centres-on-navigation). */
.carousel-row:hover { background: rgba(255, 255, 255, 0.05); }
.carousel-row.current { background: rgba(255, 255, 255, 0.1); }

.carousel-thumb {
  object-fit: cover;
  background: #111;
  border-radius: 3px;
  border: 2px solid transparent;
  opacity: 0.6;
}
.carousel-thumb:hover { opacity: 1; }
.carousel-thumb.active { opacity: 1; }
.carousel-thumb.selected { border-color: #f0f; }
.carousel-thumb.placeholder {
  background: var(--vscode-input-background, #333);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--vscode-descriptionForeground, #666);
  font-size: 10px;
}
.carousel-thumb.missing {
  opacity: 0.5;
  filter: grayscale(1);
}
.carousel-thumb.missing.selected {
  filter: grayscale(1) drop-shadow(0 0 2px #f0f);
  opacity: 0.8;
}
.carousel-thumb.selected {
  outline: 2px solid #f0f;
  outline-offset: -2px;
}

/* Winner voting indicators */
/* Sized by one CSS variable so a resize drag writes one style, not one per tile. Absolute because a row materializes a moving subset of columns, which flex cannot place (docs/loading-architecture.md: columns-virtualize-like-rows). */
.carousel-thumb-container {
  position: absolute;
  top: 1px;
  width: var(--thumb-size, 50px);
  height: var(--thumb-size, 50px);
}
.carousel-thumb-container .carousel-thumb {
  width: 100%;
  height: 100%;
}
.winner-circle {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 7px;
  height: 7px;
  background: rgba(255, 255, 255, 0.2);
  border: 1px solid rgba(255, 255, 255, 0.4);
  cursor: pointer;
  transition: all 0.15s;
  z-index: 5;
}
.winner-circle:hover {
  background: rgba(255, 255, 255, 0.4);
  border-color: rgba(255, 255, 255, 0.6);
}
.winner-circle.winner {
  background: #0f0;
  border-color: #fff;
  box-shadow: 0 0 3px rgba(0, 255, 0, 0.5);
}
.winner-circle.winner:hover {
  background: #0c0;
  border-color: #fff;
}

#carousel-resize {
  display: none;
  position: absolute;
  left: 216px;
  top: 0;
  bottom: 0;
  width: 8px;
  cursor: ew-resize;
  background: transparent;
  z-index: 11;
}
#carousel-resize.active { display: block; }
#carousel-resize:hover,
#carousel-resize.dragging { background: var(--vscode-focusBorder, rgba(0, 170, 255, 0.3)); }

#help-modal {
  display: none;
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(0,0,0,0.8);
  align-items: center;
  justify-content: center;
  z-index: 100;
}
#help-modal.active { display: flex; }
/* Must always fit the viewport (13" laptops clipped a fixed 450px box): cap both axes and scroll inside. */
.modal-content {
  background: var(--vscode-notifications-background, #2a2a2a);
  padding: clamp(12px, 4vmin, 30px);
  border-radius: 12px;
  text-align: center;
  max-width: min(450px, 92vw);
  max-height: 90vh;
  overflow-y: auto;
  border: 1px solid var(--vscode-panel-border, #444);
}
.modal-content h3 {
  color: var(--vscode-textLink-foreground, #0af);
  margin-bottom: 15px;
}
.modal-content table {
  width: 100%;
  text-align: left;
  border-collapse: collapse;
}
.modal-content td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--vscode-panel-border, #444);
}
.modal-content td:first-child {
  color: var(--vscode-textLink-foreground, #0af);
  font-family: monospace;
  white-space: nowrap;
}
.btn {
  padding: 10px 24px;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
}
.btn-primary {
  background: var(--vscode-button-background, #0af);
  color: var(--vscode-button-foreground, #000);
}
.btn:hover { opacity: 0.9; }
#help-version {
  margin-top: 14px;
  font-size: 11px;
  color: var(--vscode-descriptionForeground, #888);
}
#help-version:empty { display: none; }

/* The touch layout, only under a coarse primary pointer (docs/pointer-input.md: touch-layout-by-primary-pointer): no Tools panel, menus or tooltips, larger targets, the strip on demand. */
/* The ▦ box exists only with a strip, keyed on the class main.ts sets beside #carousel.active, not on the :has pseudo-class, which Safari < 15.4 and Firefox < 121 lack; hidden, it takes no width and no #info gap. */
#reorder-buttons, .touch-only { display: none; }
body.touch-ui #viewer.has-carousel ~ #info #reorder-buttons { display: flex; }
/* The copy button needs no strip: it shows in every touch comparison, a single-tuple one included. */
#copy-btn { display: none; }
body.touch-ui #copy-btn { display: flex; }
body.touch-ui .touch-only { display: revert; }
body.touch-ui #help-modal tr:not(.touch-only), body.touch-ui #help-modal h3:not(.touch-only) { display: none; }
body.touch-ui #floating-panel, body.touch-ui #carousel-resize, body.touch-ui .winner-circle, body.touch-ui #pill-tooltip { display: none !important; }
body.touch-ui { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
body.touch-ui .carousel-thumb { -webkit-user-drag: none; }
body.touch-ui #carousel { background: var(--vscode-editor-background, #1e1e1e); border-right: 0; }
/* The strip's inner scroller is a scroll container, so it must say none itself: an ancestor's none stops at it, and the browser's pan then cancels the finger. */
body.touch-ui #viewer, body.touch-ui #carousel, body.touch-ui #carousel-hscroll { touch-action: none; }
body.touch-ui #info { gap: 8px; padding: 6px 8px; }
body.touch-ui .reorder-btn, body.touch-ui #help-btn { width: 40px; height: 40px; font-size: 18px; }
body.touch-ui #status-name { touch-action: none; }
body.touch-ui .modality-btn { padding: 9px 12px; font-size: 14px; }
body.touch-ui #status-info { padding: 10px 4px; cursor: pointer; }
#viewer.strip-closed #carousel, #viewer.strip-closed #carousel-resize { display: none !important; }
@media (orientation: portrait) {
  body.touch-ui #info { flex-wrap: wrap; }
  body.touch-ui #modality-selector { order: -1; flex-basis: 100%; max-width: 100%; }
}`;

export const WEBVIEW_BODY = `  <div id="loading">Loading images...</div>

  <div id="viewer">
    <div id="carousel"></div>
    <div id="carousel-resize"></div>
    <div id="progress-container">
      <div id="progress-text">Loading thumbnails...</div>
      <div id="progress-bar"><div id="progress-fill"></div></div>
    </div>
    <canvas id="canvas"></canvas>
    <div id="image-loader">
      <div id="loader-spinner"></div>
    </div>
    <div id="empty-notice">
      <div id="empty-notice-title"></div>
      <div id="empty-notice-detail"></div>
    </div>
    <div id="floating-panel">
      <div id="fp-header">
        <span id="fp-title">Tools</span>
        <span id="fp-collapse-btn">&#9662;</span>
      </div>
      <div id="fp-body">
        <div id="fp-minimap">
          <canvas id="thumb-canvas" width="160" height="100"></canvas>
          <div id="thumb-viewport"></div>
        </div>
        <div id="fp-actions">
          <button id="crop-btn" title="Crop all modalities (C)">Crop</button>
          <button id="delete-btn" title="Delete current tuple files (Del)">Delete</button><!-- title restated on init: what Del removes is the host's to say (docs/session-files.md: mode-behaviour-is-a-table) -->
          <button id="pptx-btn" title="Export voted tuples to PPTX">PPTX</button>
          <button id="results-btn" title="Copy results.txt to the clipboard" hidden>results.txt</button>
        </div>
      </div>
    </div>
  </div>

  <div id="info" class="hidden">
    <div id="reorder-buttons">
      <button id="strip-btn" class="reorder-btn" title="Show or hide the film strip"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M0 0h4v4H0zM6 0h4v4H6zM12 0h4v4h-4zM0 6h4v4H0zM6 6h4v4H6zM12 6h4v4h-4zM0 12h4v4H0zM6 12h4v4H6zM12 12h4v4h-4z"/></svg></button>
    </div>
    <button id="copy-btn" class="reorder-btn" title="Copy the image on screen"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5.25" y="5.25" width="9.5" height="9.5" rx="1.5"/><path d="M10.75 3.25v-0.5a1.5 1.5 0 0 0-1.5-1.5h-6.5a1.5 1.5 0 0 0-1.5 1.5v6.5a1.5 1.5 0 0 0 1.5 1.5h0.5"/></svg></button>
    <div id="modality-selector"></div>
    <span id="status"><span id="status-name">Loading...</span></span>
    <span id="status-info"></span>
    <button id="help-btn" title="Keyboard shortcuts">?</button>
  </div>
  <div id="pill-tooltip"></div>
  <div id="name-tooltip"></div>
  <div id="copy-toast"></div>
  <div id="context-menu"></div>

  <div id="help-modal">
    <div class="modal-content">
      <h3>Keyboard Shortcuts</h3>
      <h3 class="touch-only">Touch</h3>
      <table>
        <tr class="touch-only"><td>Swipe \u2190 \u2192</td><td>Switch modality (skips hidden)</td></tr>
        <tr class="touch-only"><td>Swipe \u2191 \u2193</td><td>Next/previous tuple</td></tr>
        <tr class="touch-only"><td>Touch and hold</td><td>Flip to previous modality until you let go</td></tr>
        <tr class="touch-only"><td>Hold a pill, then drag</td><td>Reorder modalities</td></tr>
        <tr class="touch-only"><td>Pinch</td><td>Zoom</td></tr>
        <tr class="touch-only"><td>Two-finger drag</td><td>Pan</td></tr>
        <tr class="touch-only"><td>\u25a6</td><td>Show or hide the film strip; drag it to scroll, tap a tile to go there</td></tr>
        <tr class="touch-only"><td>Zoom readout</td><td>Reset zoom</td></tr>
        <tr class="touch-only"><td>Copy button</td><td>Copy the image on screen</td></tr>
        <tr class="touch-only"><td>Hold the file name</td><td>Show the whole name until you let go</td></tr>
        <tr class="touch-only"><td>Pinch the pills</td><td>Show more or less of each folder name</td></tr>
        <tr><td>\u2190 \u2192</td><td>Switch modality (skips hidden)</td></tr>
        <tr><td>\u2191 \u2193</td><td>Previous/next tuple</td></tr>
        <tr><td>Space</td><td>Flip to previous modality (hold)</td></tr>
        <tr><td>1-9</td><td>Jump to modality N</td></tr>
        <tr><td>Drag a pill</td><td>Reorder modalities</td></tr>
        <tr><td>[ ]</td><td>Reorder current modality</td></tr>
        <tr><td>Enter</td><td>Toggle winner / confirm crop (in crop mode)</td></tr>
        <tr><td>Scroll</td><td>Zoom in/out; scroll tuples on the film strip</td></tr>
        <tr><td>Shift+Scroll</td><td>On the film strip: scroll the film strip sideways</td></tr>
        <tr><td>Scroll (pills)</td><td>On the modality row: scroll it sideways when it overflows</td></tr>
        <tr><td>Alt+Scroll</td><td>Anywhere above: 5\u00d7 faster</td></tr>
        <tr><td>Ctrl+Scroll (pills)</td><td>On the modality row: show more or less of each folder name</td></tr>
        <tr><td>Drag</td><td>Pan image</td></tr>
        <tr><td>Click</td><td>Film-strip tile: go to it; its corner circle: toggle winner</td></tr>
        <tr id="help-row-contextmenu"><td>Right-click</td><td>On the image or a pill: <span id="help-contextmenu-items"></span></td></tr>
        <tr><td>Ctrl/Cmd+C</td><td>Copy current image (when no text is selected)</td></tr>
        <tr id="help-row-savesession"><td>Ctrl/Cmd+S</td><td>Save Session As \u2014 keep a copy of this comparison</td></tr>
        <tr><td>C</td><td>Toggle crop mode</td></tr>
        <tr><td>2\u00d7-click</td><td>On a crop edge handle, square the crop toward that edge (in crop mode)</td></tr>
        <tr><td>Del / Backspace</td><td id="help-delete-text">Delete current tuple files (permanent!)</td></tr><!-- restated on init: the modal may not promise the wrong unit (docs/session-files.md: mode-behaviour-is-a-table) -->
        <tr><td>Esc</td><td>Reset zoom / cancel crop / close this help</td></tr>
      </table>
      <div style="margin-top: 20px;">
        <button class="btn btn-primary" id="close-help-btn">Close</button>
      </div>
      <div id="help-version"></div>
    </div>
  </div>
`;


export interface WebviewHtmlOptions {
  /** CSP source for images (webview.cspSource in production). */
  cspSource: string;
  /** Nonce permitting the bundle script to run. */
  nonce: string;
  /** URI/href of the webview bundle (dist/webview.js). */
  scriptUri: string;
}

/** Render the full webview HTML document; the test harness builds its own head/stub and reuses WEBVIEW_STYLES + WEBVIEW_BODY. */
export function renderWebviewHtml(opts: WebviewHtmlOptions): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${opts.cspSource} data: blob:; script-src 'nonce-${opts.nonce}'; style-src 'unsafe-inline';">
  <title>ImageCompare</title>
  <style>
${WEBVIEW_STYLES}
  </style>
</head>
<body>
${WEBVIEW_BODY}
  <script nonce="${opts.nonce}" src="${opts.scriptUri}"></script>
</body>
</html>`;
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
