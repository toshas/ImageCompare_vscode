import { test, expect, Page } from '@playwright/test';
import { loadInited, getState } from './helpers';
import { DEFAULT_SPEC, FixtureSpec } from '../fixtures/messages';

// Ctrl+wheel on the pill row (docs/pointer-input.md, "How much of a name a pill shows"). The step's
// arithmetic is mutation-gated in test/unit/pillLabel.test.ts; this pins the wiring on the real bundle.

const NAME = (i: number) => `run_${i}_depth_anything_v2_large`; // 29 characters
const EIGHT: FixtureSpec = { ...DEFAULT_SPEC, modalities: Array.from({ length: 8 }, (_, i) => NAME(i)) };
const TWO: FixtureSpec = { ...DEFAULT_SPEC, modalities: [NAME(0), NAME(1)] };

const pillText = (page: Page, i: number) => page.locator('#modality-selector .modality-btn').nth(i).textContent();
const overflows = (page: Page) => page.evaluate(() => { const r = document.getElementById('modality-selector')!; return r.scrollWidth > r.clientWidth; });

/** Dispatches `n` wheel events of `deltaY` over the centre of pill `i`; returns whether each was default-prevented. */
async function wheelOverPill(page: Page, i: number, deltaY: number, n = 1, ctrlKey = true, metaKey = false): Promise<boolean[]> {
  return page.evaluate(({ i, deltaY, n, ctrlKey, metaKey }) => {
    const row = document.getElementById('modality-selector')!;
    const out: boolean[] = [];
    for (let k = 0; k < n; k++) {
      const r = row.querySelectorAll('.modality-btn')[i].getBoundingClientRect();
      const e = new WheelEvent('wheel', { deltaY, ctrlKey, metaKey, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true });
      row.dispatchEvent(e);
      out.push(e.defaultPrevented);
    }
    return out;
  }, { i, deltaY, n, ctrlKey, metaKey });
}

test.describe('pill names: Ctrl+wheel on the row (desktop)', () => {
  test('Ctrl+wheel up shows more of each derived name and keeps the pill under the pointer; down shows less, not below 6; small steps leave the floor', async ({ page }) => {
    await loadInited(page, EIGHT);
    expect(await pillText(page, 1)).toBe('run_1_depth_anythin…');
    const before = (await page.locator('#modality-selector .modality-btn').nth(2).boundingBox())!;
    expect(await wheelOverPill(page, 2, -100)).toEqual([true]);
    // 20 * 1.15 = 23: 22 characters and an ellipsis.
    expect(await pillText(page, 1)).toBe('run_1_depth_anything_v…');
    await wheelOverPill(page, 2, -100, 3);
    expect(await pillText(page, 1)).toBe(NAME(1));
    expect(await overflows(page)).toBe(true);
    const after = (await page.locator('#modality-selector .modality-btn').nth(2).boundingBox())!;
    expect(Math.abs(after.x + after.width / 2 - (before.x + before.width / 2))).toBeLessThanOrEqual(4);

    await wheelOverPill(page, 1, 100, 30);
    expect(await pillText(page, 1)).toBe('run_1…');
    // Thirty 4 px steps up from the floor of 6 reach 6 * 1.15^1.2 = 7.1; the first alone shows no change.
    await wheelOverPill(page, 1, -4);
    expect(await pillText(page, 1)).toBe('run_1…');
    await wheelOverPill(page, 1, -4, 29);
    expect(await pillText(page, 1)).toBe('run_1_…');

    const s = await getState(page);
    expect(s.modalityOrder).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(s.currentModalityIndex).toBe(0);
    expect(await page.locator('.pill-dragging').count()).toBe(0);
  });

  test('Ctrl+wheel is default-prevented on a row that does not overflow; Cmd+wheel alone is left alone', async ({ page }) => {
    await loadInited(page, TWO);
    expect(await overflows(page)).toBe(false);
    expect(await wheelOverPill(page, 0, 100, 2, false, true)).toEqual([false, false]);
    expect(await pillText(page, 0)).toBe('run_0_depth_anythin…');
    expect(await wheelOverPill(page, 0, 100, 2)).toEqual([true, true]);
    expect(await pillText(page, 0)).toBe('run_0_depth_an…');
  });

  test('a plain wheel still scrolls an overflowing row and changes no label', async ({ page }) => {
    await loadInited(page, EIGHT);
    expect(await overflows(page)).toBe(true);
    expect(await wheelOverPill(page, 1, 120, 1, false)).toEqual([true]);
    for (let i = 0; i < 8; i++) expect(await pillText(page, i)).toBe(NAME(i).slice(0, 19) + '…');
  });
});

test.describe('pill names: Ctrl+wheel on the row (touch layout)', () => {
  test.use({ hasTouch: true });

  test('Ctrl+wheel up shows more of each derived name there too', async ({ page }) => {
    await loadInited(page, EIGHT);
    await wheelOverPill(page, 1, -100);
    expect(await pillText(page, 1)).toBe('run_1_depth_anything_v…');
  });
});
