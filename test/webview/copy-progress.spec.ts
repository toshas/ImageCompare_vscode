import { test, expect, Page } from '@playwright/test';
import { loadInited, getState, focusViewer, pickMenuAction, send } from './helpers';
import { TouchDriver, centreOf } from './touchDriver';
import { makeSolidPng } from '../fixtures/synthetic';

/**
 * "Copying…" and the latest copy winning (docs/pointer-input.md, "Copying the image";
 * latest-copy-wins), on the real bundle, for all three triggers. The PNG encode is held on a gate
 * per copy, which is what makes a copy slow on a phone; the stubbed clipboard records the dims of
 * each PNG it would hold, so the "image" checks are width x height, never pixels.
 */

const SPEC = { tupleNames: ['scene_000', 'scene_001'], modalities: ['GT'], width: 320, height: 200, votingEnabled: false };
const A = '320x200';
const B = '200x120';

async function setup(page: Page): Promise<void> {
  await loadInited(page, SPEC);
  const dataUrl = 'data:image/png;base64,' + makeSolidPng(200, 120, [10, 200, 60]).toString('base64');
  await send(page, { type: 'image', tupleIndex: 1, modalityIndex: 0, dataUrl, width: 200, height: 120 });
  await page.evaluate(() => {
    const w = window as any;
    w.__encodes = [];
    w.__clip = [];
    w.__settled = 0;
    const realToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback, type?: string, q?: number) {
      let open!: () => void;
      const gate = new Promise<void>((r) => { open = r; });
      w.__encodes.push(open);
      realToBlob.call(this, (b) => { void gate.then(() => cb(b)); }, type, q);
    };
    w.ClipboardItem = function (this: { data: unknown }, data: unknown) { this.data = data; };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (items: { data: Record<string, Blob | Promise<Blob>> }[]) => {
          try {
            const blob = await items[0].data['image/png'];
            if (w.__failWrites) throw new DOMException('Write refused', 'NotAllowedError');
            const bmp = await createImageBitmap(blob);
            w.__clip.push(`${bmp.width}x${bmp.height}`);
          } finally {
            w.__settled++;
          }
        },
      },
    });
  });
  await focusViewer(page);
}

const toast = (page: Page) => page.locator('#copy-toast');
const encodes = (page: Page) => page.evaluate(() => (window as any).__encodes.length as number);
const openEncode = (page: Page, i: number) => page.evaluate((i) => (window as any).__encodes[i](), i);
const settled = (page: Page) => page.evaluate(() => (window as any).__settled as number);
const clip = (page: Page) => page.evaluate(() => (window as any).__clip as string[]);
const clearToast = (page: Page) => page.evaluate(() => { document.getElementById('copy-toast')!.textContent = ''; });

async function toB(page: Page): Promise<void> {
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await getState(page)).currentTupleIndex).toBe(1);
}

test.describe('copy progress: the touch copy button', () => {
  test.use({ hasTouch: true });

  async function tapCopy(page: Page, touch: TouchDriver, expectedEncodes: number): Promise<void> {
    await touch.tap(await centreOf(page, '#copy-btn'));
    await expect.poll(() => encodes(page)).toBe(expectedEncodes);
  }

  test('a tap shows Copying… past the 1.4 s hide until the copy settles, then Image copied; a refused write shows Copy failed', async ({ page }) => {
    await setup(page);
    const touch = await TouchDriver.attach(page);
    await tapCopy(page, touch, 1);
    await expect(toast(page)).toHaveText('Copying…');
    await page.waitForTimeout(1700);
    await expect(toast(page)).toHaveText('Copying…');
    await expect(toast(page)).toHaveClass(/visible/);
    await openEncode(page, 0);
    await expect(toast(page)).toHaveText('Image copied');
    expect(await clip(page)).toEqual([A]);

    await page.evaluate(() => { (window as any).__failWrites = true; });
    await tapCopy(page, touch, 2);
    await expect(toast(page)).toHaveText('Copying…');
    await openEncode(page, 1);
    await expect(toast(page)).toHaveText('Copy failed');
  });

  test('overlap, the later copy settling first: the earlier one settles silently and the clipboard ends with the later image', async ({ page }) => {
    await setup(page);
    const touch = await TouchDriver.attach(page);
    await tapCopy(page, touch, 1);
    await toB(page);
    await tapCopy(page, touch, 2);
    await openEncode(page, 1);
    await expect(toast(page)).toHaveText('Image copied');
    expect(await clip(page)).toEqual([B]);
    await clearToast(page);
    await openEncode(page, 0);
    await expect.poll(() => settled(page)).toBe(2);
    await expect(toast(page)).toHaveText('');
    expect(await clip(page)).toEqual([B]);
  });

  test('overlap, the earlier copy settling first: the toast keeps Copying… until the later one settles; the clipboard ends with the later image', async ({ page }) => {
    await setup(page);
    const touch = await TouchDriver.attach(page);
    await tapCopy(page, touch, 1);
    await toB(page);
    await tapCopy(page, touch, 2);
    await openEncode(page, 0);
    await expect.poll(() => settled(page)).toBe(1);
    await expect(toast(page)).toHaveText('Copying…');
    await openEncode(page, 1);
    await expect(toast(page)).toHaveText('Image copied');
    expect(await clip(page)).toEqual([B]);
  });
});

test.describe('copy progress: Copy Image and Ctrl+C', () => {
  async function copyViaMenu(page: Page, expectedEncodes: number): Promise<void> {
    await page.locator('#canvas').click({ button: 'right' });
    await pickMenuAction(page, 'copyImage');
    await expect.poll(() => encodes(page)).toBe(expectedEncodes);
  }

  async function copyViaKeys(page: Page, expectedEncodes: number): Promise<void> {
    await page.keyboard.press('ControlOrMeta+c');
    await expect.poll(() => encodes(page)).toBe(expectedEncodes);
  }

  test('Copy Image and Ctrl+C show Copying… first, also while an unfocused copy waits for focus', async ({ page }) => {
    await setup(page);
    await copyViaKeys(page, 1);
    await expect(toast(page)).toHaveText('Copying…');
    await openEncode(page, 0);
    await expect(toast(page)).toHaveText('Image copied');

    await page.evaluate(() => { (window as any).__unfocused = true; document.hasFocus = () => !(window as any).__unfocused; });
    await copyViaMenu(page, 2);
    await openEncode(page, 1);
    await page.waitForTimeout(1700);
    await expect(toast(page)).toHaveText('Copying…');
    await expect(toast(page)).toHaveClass(/visible/);
  });

  test('overlap across triggers: Copy Image on one image, then Ctrl+C on another, ends with the later image and its toast', async ({ page }) => {
    await setup(page);
    await copyViaMenu(page, 1);
    await toB(page);
    await copyViaKeys(page, 2);
    await openEncode(page, 1);
    await expect(toast(page)).toHaveText('Image copied');
    await clearToast(page);
    await openEncode(page, 0);
    await page.waitForTimeout(300);
    expect(await settled(page)).toBe(1);
    await expect(toast(page)).toHaveText('');
    expect(await clip(page)).toEqual([B]);
  });

  test('a pending unfocused blob is never written once a newer copy has started', async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { (window as any).__unfocused = true; document.hasFocus = () => !(window as any).__unfocused; });
    await copyViaMenu(page, 1);
    await openEncode(page, 0);
    await toB(page);
    await copyViaKeys(page, 2);
    await page.evaluate(() => { (window as any).__unfocused = false; window.dispatchEvent(new Event('focus')); });
    await page.waitForTimeout(300);
    expect(await settled(page)).toBe(0);
    await expect(toast(page)).toHaveText('Copying…');
    await openEncode(page, 1);
    await expect(toast(page)).toHaveText('Image copied');
    expect(await clip(page)).toEqual([B]);
  });
});
