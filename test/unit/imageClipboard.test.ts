import { describe, it, expect } from 'vitest';
import { copyCanvasNow, copySequence } from '../../src/webview/imageClipboard';

// Pins the write order of docs/pointer-input.md: copy-writes-inside-the-tap; no layer here runs WebKit.

class FakeItem {
  constructor(public readonly data: Record<string, unknown>) {}
}

function rig(isCurrent?: () => boolean) {
  let encoded: ((b: Blob | null) => void) | null = null;
  const canvas = { toBlob: (cb: BlobCallback, type?: string) => { expect(type).toBe('image/png'); encoded = cb; } };
  const writes: FakeItem[][] = [];
  const clipboard = { write: (items: FakeItem[]) => { writes.push(items); return Promise.resolve(); } };
  const copy = () => copyCanvasNow(canvas, clipboard as unknown as Clipboard, FakeItem as unknown as typeof ClipboardItem, isCurrent);
  return { copy, writes, finishEncode: (b: Blob | null) => encoded!(b) };
}

describe('copy inside the tap (imageClipboard.ts, real code)', () => {
  it('writes before returning, while the encode is still running, with the PNG as a promise', async () => {
    const r = rig();
    const done = r.copy();
    expect(r.writes).toHaveLength(1);
    const png = r.writes[0][0].data['image/png'];
    expect(png).toBeInstanceOf(Promise);
    const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    r.finishEncode(blob);
    expect(await png).toBe(blob);
    await done;
  });

  it('a failed encode rejects the promise the clipboard holds', async () => {
    const r = rig();
    void r.copy();
    const png = r.writes[0][0].data['image/png'] as Promise<Blob>;
    r.finishEncode(null);
    await expect(png).rejects.toThrow();
  });
});

// Pins docs/pointer-input.md: latest-copy-wins — which copy is the latest, and what a superseded one hands the clipboard.
describe('the latest copy wins (imageClipboard.ts, real code)', () => {
  it('a copy is current until the next one starts, and never again after it', () => {
    const start = copySequence();
    const a = start();
    expect(a()).toBe(true);
    const b = start();
    expect([a(), b()]).toEqual([false, true]);
    const c = start();
    expect([a(), b(), c()]).toEqual([false, false, true]);
  });

  it('a copy superseded while it encodes rejects its PNG instead of resolving to it', async () => {
    const start = copySequence();
    const first = rig(start());
    void first.copy();
    start();
    const png = first.writes[0][0].data['image/png'] as Promise<Blob>;
    first.finishEncode(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    await expect(png).rejects.toThrow(/Superseded/);
  });
});
