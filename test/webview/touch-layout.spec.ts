import { test, expect, Page } from '@playwright/test';
import { loadInited, getState, hideModalityViaMenu, wallOffset } from './helpers';
import { DEFAULT_SPEC, FixtureSpec } from '../fixtures/messages';
import { TouchDriver, centreOf } from './touchDriver';
import { WEBVIEW_STYLES } from '../../src/webviewShell';
import { makeSolidPng } from '../fixtures/synthetic';

/**
 * The touch layout (docs/pointer-input.md, "The touch layout"), on the real bundle. A `hasTouch`
 * context makes `(pointer: coarse)` match in Chromium, which is the one thing the layout is gated on;
 * the default context is the fine-pointer negative. All of it is DOM and pointer wiring in
 * webview/touchInput.ts, webview/main.ts and webviewShell.ts, outside the Vitest-only mutation
 * harness — see docs/testing.md, "What nothing covers".
 */

const THREE: FixtureSpec = { ...DEFAULT_SPEC, modalities: ['GT', 'PRED', 'X'] };
const STRIP: FixtureSpec = {
  ...DEFAULT_SPEC,
  modalities: ['M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7'],
  tupleNames: Array.from({ length: 40 }, (_, i) => `scene_${String(i).padStart(3, '0')}`),
};

test.describe('touch layout gate', () => {
  test('a fine primary pointer keeps the desktop layout: no touch-ui, no ▦, the strip beside the image', async ({ page }) => {
    await loadInited(page);
    expect(await page.evaluate(() => document.body.classList.contains('touch-ui'))).toBe(false);
    await expect(page.locator('#strip-btn')).toBeHidden();
    await expect(page.locator('#copy-btn')).toBeHidden();
    await expect(page.locator('#carousel')).toBeVisible();
    await expect(page.locator('#viewer')).not.toHaveClass(/strip-closed/);
    const { offset, width } = await page.evaluate(() => ({
      offset: document.getElementById('viewer')!.style.getPropertyValue('--carousel-offset'),
      width: document.getElementById('carousel')!.getBoundingClientRect().width,
    }));
    expect(parseFloat(offset)).toBeGreaterThan(0);
    expect(parseFloat(offset)).toBeCloseTo(width, 0);
    // Tiles are centre-cropped in both layouts.
    expect(await page.locator('.carousel-thumb').first().evaluate((el) => getComputedStyle(el).objectFit)).toBe('cover');
    // Desktop help never shows the touch rows, and does list the drag.
    await page.click('#help-btn');
    const help = await page.locator('#help-modal').innerText();
    expect(help).not.toContain('Touch and hold');
    expect(help).toContain('Drag a pill');
    expect(help).toContain('Keyboard Shortcuts');
  });
});

test.describe('touch layout (coarse pointer)', () => {
  test.use({ hasTouch: true });

  test('a coarse primary pointer gets touch-ui, the ▦ button and a closed strip that covers no image width', async ({ page }) => {
    await loadInited(page);
    expect(await page.evaluate(() => document.body.classList.contains('touch-ui'))).toBe(true);
    await expect(page.locator('#strip-btn')).toBeVisible();
    await expect(page.locator('#viewer')).toHaveClass(/strip-closed/);
    await expect(page.locator('#carousel')).toBeHidden();
    const offset = await page.evaluate(() => document.getElementById('viewer')!.style.getPropertyValue('--carousel-offset'));
    expect(offset).toBe('0px');
    expect(await page.locator('.carousel-thumb').first().evaluate((el) => getComputedStyle(el).objectFit)).toBe('cover');
  });

  test('▦ follows the strip class main.ts sets, and the shell CSS uses no :has()', async ({ page }) => {
    // :has() is missing on Safari < 15.4 and Firefox < 121, where a rule using it is dropped whole.
    expect(WEBVIEW_STYLES).not.toContain(':has(');
    await loadInited(page);
    await expect(page.locator('#viewer')).toHaveClass(/has-carousel/);
    await expect(page.locator('#strip-btn')).toBeVisible();
    // The class alone decides: take it away and ▦ goes, with the strip itself still active.
    await page.evaluate(() => document.getElementById('viewer')!.classList.remove('has-carousel'));
    await expect(page.locator('#carousel')).toHaveClass(/active/);
    await expect(page.locator('#strip-btn')).toBeHidden();
  });

  test('the ▦ icon is an SVG centred in its 40 px button, in the button text colour', async ({ page }) => {
    await loadInited(page);
    await expect(page.locator('#strip-btn')).toBeVisible();
    const m = await page.evaluate(() => {
      const btn = document.getElementById('strip-btn')!;
      // Painted shapes only: an unpainted one (fill and stroke none) could pad the union back to centre around an offset glyph.
      const shapes = (Array.from(btn.querySelectorAll('svg *')).filter((el) => el instanceof SVGGeometryElement) as SVGGeometryElement[])
        .filter((el) => getComputedStyle(el).fill !== 'none' || getComputedStyle(el).stroke !== 'none');
      const b = btn.getBoundingClientRect();
      // The painted box: the union of the shapes' own boxes, so an offset inside the viewBox counts too.
      const rs = shapes.map((s) => s.getBoundingClientRect());
      const left = Math.min(...rs.map((r) => r.left)), right = Math.max(...rs.map((r) => r.right));
      const top = Math.min(...rs.map((r) => r.top)), bottom = Math.max(...rs.map((r) => r.bottom));
      const fillBefore = shapes.map((s) => getComputedStyle(s).fill);
      const colorBefore = getComputedStyle(btn).color;
      btn.style.color = 'rgb(1, 2, 3)';
      const fillAfter = shapes.map((s) => getComputedStyle(s).fill);
      btn.style.color = '';
      return {
        shapes: shapes.length, text: (btn.textContent ?? '').trim(),
        btn: { w: b.width, h: b.height }, icon: { w: right - left, h: bottom - top },
        dx: (left + right) / 2 - (b.left + b.right) / 2, dy: (top + bottom) / 2 - (b.top + b.bottom) / 2,
        fillBefore, colorBefore, fillAfter,
      };
    });
    // Drawn, not typed: no text glyph whose ink sits where the font puts it.
    expect(m.text).toBe('');
    expect(m.shapes).toBeGreaterThan(0);
    expect(m.btn).toEqual({ w: 40, h: 40 });
    // Roughly the 18 px glyph's ink (about 15 px square in Chromium's default font).
    expect(m.icon.w).toBeGreaterThanOrEqual(12);
    expect(m.icon.w).toBeLessThanOrEqual(20);
    expect(m.icon.h).toBeGreaterThanOrEqual(12);
    expect(m.icon.h).toBeLessThanOrEqual(20);
    expect(Math.abs(m.dx)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(m.dy)).toBeLessThanOrEqual(0.5);
    // currentColor: the theme's button foreground, and whatever replaces it.
    for (const f of m.fillBefore) expect(f).toBe(m.colorBefore);
    for (const f of m.fillAfter) expect(f).toBe('rgb(1, 2, 3)');
  });

  test('a sideways swipe on the image steps modality and skips a hidden one', async ({ page }) => {
    // The touch layout opens no menu, so the only hide path is unreachable here. This wraps the
    // bundle's window contextmenu blocker so the test can hide a pill through the real menu, then
    // puts the blocker back.
    await page.addInitScript(() => {
      const add = window.addEventListener;
      window.addEventListener = function (this: Window, type: string, fn: any, opts?: any) {
        return add.call(this, type, type === 'contextmenu' ? (e: Event) => (window as any).__allowMenu || fn(e) : fn, opts);
      } as typeof window.addEventListener;
    });
    await loadInited(page, THREE);
    await page.evaluate(() => { (window as any).__allowMenu = true; });
    await hideModalityViaMenu(page, 1);
    await page.evaluate(() => { (window as any).__allowMenu = false; });
    expect((await getState(page)).hiddenModalities).toEqual([1]);

    const touch = await TouchDriver.attach(page);
    const c = await centreOf(page, '#viewer');
    await touch.drag(c, { x: c.x - 120, y: c.y });
    expect((await getState(page)).currentModalityIndex).toBe(2);
    await touch.drag(c, { x: c.x + 120, y: c.y });
    expect((await getState(page)).currentModalityIndex).toBe(0);
  });

  test('an up swipe on the image steps to the next tuple, a down swipe back', async ({ page }) => {
    await loadInited(page);
    const touch = await TouchDriver.attach(page);
    const c = await centreOf(page, '#viewer');
    await touch.drag(c, { x: c.x, y: c.y - 120 });
    expect((await getState(page)).currentTupleIndex).toBe(1);
    await touch.drag(c, { x: c.x, y: c.y + 120 });
    expect((await getState(page)).currentTupleIndex).toBe(0);
    // Clamped at the first tuple.
    await touch.drag(c, { x: c.x, y: c.y + 120 });
    expect((await getState(page)).currentTupleIndex).toBe(0);
    // A swipe is one step however far it goes.
    expect((await getState(page)).currentModalityIndex).toBe(0);
  });

  test('touch and hold on the image flips to the previous modality until release', async ({ page }) => {
    await loadInited(page);
    const touch = await TouchDriver.attach(page);
    await touch.tap(await centreOf(page, '#modality-selector .modality-btn >> nth=1'));
    await expect.poll(async () => (await getState(page)).currentModalityIndex).toBe(1);
    const c = await centreOf(page, '#viewer');
    await touch.start(c);
    await page.waitForTimeout(500);
    expect((await getState(page)).currentModalityIndex).toBe(0);
    await touch.end();
    expect((await getState(page)).currentModalityIndex).toBe(1);
  });

  test('a finger on the image never reaches the mouse handlers', async ({ page }) => {
    await loadInited(page);
    await page.evaluate(() => {
      (window as any).__mousedowns = 0;
      document.getElementById('viewer')!.addEventListener('mousedown', () => { (window as any).__mousedowns++; });
    });
    const touch = await TouchDriver.attach(page);
    await touch.tap(await centreOf(page, '#viewer'));
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => (window as any).__mousedowns)).toBe(0);
  });

  test('a two-finger pinch zooms, and lifting one finger never swipes', async ({ page }) => {
    await loadInited(page);
    const touch = await TouchDriver.attach(page);
    const c = await centreOf(page, '#viewer');
    await touch.start({ x: c.x - 30, y: c.y }, { x: c.x + 30, y: c.y });
    for (let i = 1; i <= 8; i++) {
      await touch.move({ x: c.x - 30 - 12 * i, y: c.y }, { x: c.x + 30 + 12 * i, y: c.y });
      await page.waitForTimeout(16);
    }
    await expect.poll(async () => (await getState(page)).zoom).toBeGreaterThan(2);
    // Lift the second finger, then drag the first well past the swipe threshold.
    await touch.lift(1, { x: c.x + 126, y: c.y });
    for (let i = 1; i <= 6; i++) { await touch.move({ x: c.x - 126 - 30 * i, y: c.y }); await page.waitForTimeout(16); }
    await touch.end();
    const s = await getState(page);
    expect(s.currentModalityIndex).toBe(0);
    expect(s.currentTupleIndex).toBe(0);
  });

  test('two fingers dragged together pan the image', async ({ page }) => {
    await loadInited(page);
    const touch = await TouchDriver.attach(page);
    const c = await centreOf(page, '#viewer');
    await touch.start({ x: c.x - 40, y: c.y }, { x: c.x + 40, y: c.y });
    for (let i = 1; i <= 8; i++) {
      await touch.move({ x: c.x - 40 + 10 * i, y: c.y + 5 * i }, { x: c.x + 40 + 10 * i, y: c.y + 5 * i });
      await page.waitForTimeout(16);
    }
    await touch.end();
    // The finger spread never changed, so the zoom did not; the midpoint moved +80, +40.
    const s = await getState(page);
    expect(s.zoom).toBeCloseTo(1, 5);
    expect(s.panX).toBeCloseTo(80, 0);
    expect(s.panY).toBeCloseTo(40, 0);
    expect(s.currentModalityIndex).toBe(0);
    expect(s.currentTupleIndex).toBe(0);
  });

  test('a tap on the zoom readout resets zoom and pan', async ({ page }) => {
    await loadInited(page);
    const touch = await TouchDriver.attach(page);
    const c = await centreOf(page, '#viewer');
    await touch.start({ x: c.x - 30, y: c.y - 20 }, { x: c.x + 30, y: c.y - 20 });
    for (let i = 1; i <= 6; i++) {
      await touch.move({ x: c.x - 30 - 15 * i, y: c.y }, { x: c.x + 30 + 15 * i, y: c.y });
      await page.waitForTimeout(16);
    }
    await touch.end();
    await expect.poll(async () => (await getState(page)).zoom).toBeGreaterThan(1.5);
    await touch.tap(await centreOf(page, '#status-info'));
    await expect.poll(async () => (await getState(page)).zoom).toBe(1);
    const s = await getState(page);
    expect(s.panX).toBe(0);
    expect(s.panY).toBe(0);
  });

  test('▦ opens a full-width strip; a tile tap navigates and closes it; a finger drag scrolls its rows and taps nothing', async ({ page }) => {
    // Eight columns, so a full-width row's tiles are small enough for three rows to be on screen.
    await loadInited(page, STRIP);
    const touch = await TouchDriver.attach(page);
    // The open strip rebinds its tiles to the new width on the next frame, and re-centres.
    const open = async () => {
      await touch.tap(await centreOf(page, '#strip-btn'));
      await expect(page.locator('#viewer')).not.toHaveClass(/strip-closed/);
      await expect(page.locator('#carousel')).toBeVisible();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
    };
    await open();
    const { strip, viewer } = await page.evaluate(() => ({
      strip: document.getElementById('carousel')!.getBoundingClientRect().width,
      viewer: document.getElementById('viewer')!.getBoundingClientRect().width,
    }));
    expect(strip).toBeCloseTo(viewer, 0);
    const tile = page.locator('.carousel-row[data-tuple-index="2"] .carousel-thumb[data-display-index="5"]');
    await expect(tile).toBeVisible();
    const box = (await tile.boundingBox())!;
    await touch.tap({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await expect.poll(async () => (await getState(page)).currentTupleIndex).toBe(2);
    expect((await getState(page)).currentModalityIndex).toBe(5);
    await expect(page.locator('#viewer')).toHaveClass(/strip-closed/);

    await open();
    const before = await wallOffset(page);
    const c = await centreOf(page, '#carousel');
    await touch.drag(c, { x: c.x, y: c.y - 200 });
    // A finger dragged up 200 px scrolls the rows down by about that much (the slop eats the first few).
    await expect.poll(() => wallOffset(page)).toBeGreaterThan(before + 150);
    expect((await getState(page)).currentTupleIndex).toBe(2);
    await expect(page.locator('#viewer')).not.toHaveClass(/strip-closed/);
  });

  test('no context menu, path tooltip, Tools panel or vote circle', async ({ page }) => {
    await loadInited(page);
    await page.locator('#modality-selector .modality-btn').first().click({ button: 'right' });
    await expect(page.locator('#context-menu')).not.toHaveClass(/visible/);
    const c = await centreOf(page, '#viewer');
    await page.mouse.click(c.x, c.y, { button: 'right' });
    await expect(page.locator('#context-menu')).not.toHaveClass(/visible/);
    const prevented = await page.evaluate(() => {
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      document.querySelector('#modality-selector .modality-btn')!.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    expect(prevented).toBe(true);
    await expect(page.locator('#context-menu')).not.toHaveClass(/visible/);

    await page.locator('#modality-selector .modality-btn').first().hover();
    await expect(page.locator('#pill-tooltip')).toBeHidden();
    await expect(page.locator('#floating-panel')).toBeHidden();
    const touch = await TouchDriver.attach(page);
    await touch.tap(await centreOf(page, '#strip-btn'));
    await expect(page.locator('#carousel')).toBeVisible();
    expect(await page.locator('.winner-circle').count()).toBeGreaterThan(0);
    await expect(page.locator('.winner-circle').first()).toBeHidden();
  });

  test('help shows the touch rows and hides the keyboard rows', async ({ page }) => {
    await loadInited(page);
    const touch = await TouchDriver.attach(page);
    await touch.tap(await centreOf(page, '#help-btn'));
    await expect(page.locator('#help-modal')).toHaveClass(/active/);
    const help = await page.locator('#help-modal').innerText();
    for (const row of ['Touch', 'Swipe ← →', 'Swipe ↑ ↓', 'Touch and hold', 'Hold a pill, then drag', 'Pinch', 'Two-finger drag', '▦', 'Zoom readout', 'Copy button', 'Hold the file name', 'Pinch the pills']) {
      expect(help).toContain(row);
    }
    expect(help).not.toContain('Keyboard Shortcuts');
    expect(help).not.toContain('Ctrl/Cmd+C');
    expect(help).not.toContain('Drag a pill');
  });
});

// Long derived names, enough of them that the row scrolls, so the pinch's anchor has room to act.
const PINCH_NAME = (i: number) => `run_${i}_depth_anything_v2_large`; // 29 characters
const PINCH: FixtureSpec = { ...DEFAULT_SPEC, modalities: Array.from({ length: 8 }, (_, i) => PINCH_NAME(i)) };

/** Pill `i`'s text. */
const pillText = (page: Page, i: number) =>
  page.locator('#modality-selector .modality-btn').nth(i).textContent();

test.describe('touch layout: the copy button, the file-name hold and the row pinch', () => {
  test.use({ hasTouch: true });

  test('the copy button writes inside the tap, its PNG a promise of the image on screen at full size, and toasts', async ({ page }) => {
    await loadInited(page);
    // The second modality gets its own size, so the copied PNG names the image on screen.
    const dataUrl = 'data:image/png;base64,' + makeSolidPng(200, 120, [10, 200, 60]).toString('base64');
    await page.evaluate((m) => (window as any).__ic_send(m), { type: 'image', tupleIndex: 0, modalityIndex: 1, dataUrl, width: 200, height: 120 });
    const touch = await TouchDriver.attach(page);
    await touch.tap(await centreOf(page, '#modality-selector .modality-btn >> nth=1'));
    await expect.poll(async () => (await getState(page)).currentModalityIndex).toBe(1);
    await page.evaluate(() => {
      const w = window as any;
      w.__writes = [];
      w.__writesAtHandlerEnd = -1;
      w.ClipboardItem = function (this: { data: unknown }, data: unknown) { this.data = data; };
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { write: (items: unknown[]) => { w.__writes.push(items); return Promise.resolve(); } },
      });
      // Registered after the bundle's own listener, so it runs as that handler has returned.
      document.getElementById('copy-btn')!.addEventListener('click', () => { w.__writesAtHandlerEnd = w.__writes.length; });
    });
    await expect(page.locator('#copy-btn')).toBeVisible();
    await touch.tap(await centreOf(page, '#copy-btn'));
    await expect.poll(() => page.evaluate(() => (window as any).__writesAtHandlerEnd)).toBe(1);
    const png = await page.evaluate(async () => {
      const value = (window as any).__writes[0][0].data['image/png'];
      const isPromise = value instanceof Promise;
      const blob: Blob = await value;
      const bmp = await createImageBitmap(blob);
      return { isPromise, type: blob.type, width: bmp.width, height: bmp.height };
    });
    expect(png).toEqual({ isPromise: true, type: 'image/png', width: 200, height: 120 });
    await expect(page.locator('#copy-toast')).toHaveText('Image copied');
  });

  test('the copy button shows in a single-tuple comparison, which has no ▦, and sits right of ▦ where there is one', async ({ page }) => {
    await loadInited(page, { ...DEFAULT_SPEC, tupleNames: ['solo'] });
    await expect(page.locator('#strip-btn')).toBeHidden();
    await expect(page.locator('#copy-btn')).toBeVisible();
    expect(await page.locator('#copy-btn').evaluate((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height]; })).toEqual([40, 40]);
    await loadInited(page);
    const strip = (await page.locator('#strip-btn').boundingBox())!;
    const copy = (await page.locator('#copy-btn').boundingBox())!;
    expect(copy.x).toBeGreaterThanOrEqual(strip.x + strip.width);
  });

  test('holding the file name shows it in full above the bar until the finger lifts; a tap or a moved finger shows nothing', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 760 });
    const long = 'a_scene_name_long_enough_that_a_phone_bar_cuts_it_with_an_ellipsis';
    await loadInited(page, { ...DEFAULT_SPEC, tupleNames: [long, 'b', 'c'] });
    const nameEl = page.locator('#status-name');
    // The bar does cut it, so the tooltip is the only place the whole name shows.
    expect(await nameEl.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const full = (await nameEl.textContent())!;
    expect(full).toContain(long);
    const tip = page.locator('#name-tooltip');
    const touch = await TouchDriver.attach(page);
    const c = await centreOf(page, '#status-name');

    await touch.tap(c);
    await page.waitForTimeout(500);
    await expect(tip).toBeHidden();

    await touch.start(c);
    await touch.move({ x: c.x + 15, y: c.y });
    await page.waitForTimeout(500);
    await expect(tip).toBeHidden();
    await touch.end();

    await touch.start(c);
    await page.waitForTimeout(150);
    await expect(tip).toBeHidden();
    await page.waitForTimeout(350);
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText(full);
    const box = await page.evaluate(() => ({
      tip: document.getElementById('name-tooltip')!.getBoundingClientRect().toJSON(),
      bar: document.getElementById('info')!.getBoundingClientRect().toJSON(),
      vw: window.innerWidth,
    }));
    expect(box.tip.bottom).toBeLessThanOrEqual(box.bar.top);
    expect(box.tip.left).toBeGreaterThanOrEqual(0);
    expect(box.tip.right).toBeLessThanOrEqual(box.vw);
    expect(box.tip.top).toBeGreaterThanOrEqual(0);
    await touch.end();
    await expect(tip).toBeHidden();
    await expect(page.locator('#context-menu')).not.toHaveClass(/visible/);
  });

  test('pinching the pill row shows more or less of each derived name, keeps the pill under the midpoint, and never lifts, moves or selects a pill', async ({ page }) => {
    await loadInited(page, PINCH);
    expect(await pillText(page, 1)).toBe('run_1_depth_anythin\u2026');
    const touch = await TouchDriver.attach(page);
    // Pill 2: the two pills before it grow by more than half its width, so it leaves the midpoint unless the row scrolls.
    const c = await centreOf(page, '#modality-selector .modality-btn >> nth=2');
    // Spread from 40 px to 120 px over ~500 ms, well past the 300 ms a hold takes to lift.
    await touch.start({ x: c.x - 20, y: c.y }, { x: c.x + 20, y: c.y });
    for (let i = 1; i <= 20; i++) {
      await touch.move({ x: c.x - 20 - 2 * i, y: c.y }, { x: c.x + 20 + 2 * i, y: c.y });
      await page.waitForTimeout(25);
    }
    expect(await page.locator('.pill-dragging').count()).toBe(0);
    expect(await pillText(page, 1)).toBe(PINCH_NAME(1));
    expect(await pillText(page, 0)).toBe(PINCH_NAME(0));
    const r = (await page.locator('#modality-selector .modality-btn').nth(2).boundingBox())!;
    expect(Math.abs(r.x + r.width / 2 - c.x)).toBeLessThanOrEqual(4);
    await touch.end();
    let s = await getState(page);
    expect(s.modalityOrder).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(s.currentModalityIndex).toBe(0);

    // Pinched to a tenth: the floor of 6 characters, five and an ellipsis.
    const c2 = await centreOf(page, '#modality-selector .modality-btn >> nth=1');
    await touch.start({ x: c2.x - 80, y: c2.y }, { x: c2.x + 80, y: c2.y });
    for (let i = 1; i <= 18; i++) {
      await touch.move({ x: c2.x - 80 + 4 * i, y: c2.y }, { x: c2.x + 80 - 4 * i, y: c2.y });
      await page.waitForTimeout(16);
    }
    await touch.end();
    expect(await pillText(page, 1)).toBe('run_1\u2026');
    expect(await pillText(page, 7)).toBe('run_7\u2026');
    s = await getState(page);
    expect(s.modalityOrder).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(s.currentModalityIndex).toBe(0);
  });

  test('a session file\'s labels stay in full through a pinch', async ({ page }) => {
    await loadInited(page, { ...PINCH, labelsExplicit: true });
    expect(await pillText(page, 1)).toBe(PINCH_NAME(1));
    const touch = await TouchDriver.attach(page);
    const c = await centreOf(page, '#modality-selector .modality-btn >> nth=1');
    await touch.start({ x: c.x - 80, y: c.y }, { x: c.x + 80, y: c.y });
    for (let i = 1; i <= 18; i++) {
      await touch.move({ x: c.x - 80 + 4 * i, y: c.y }, { x: c.x + 80 - 4 * i, y: c.y });
      await page.waitForTimeout(16);
    }
    await touch.end();
    for (let i = 0; i < 8; i++) expect(await pillText(page, i)).toBe(PINCH_NAME(i));
  });
});
