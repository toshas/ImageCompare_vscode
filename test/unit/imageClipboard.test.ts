import { describe, it, expect } from 'vitest';
import { copyCanvasNow } from '../../src/webview/imageClipboard';

// Pins the write order of docs/pointer-input.md: copy-writes-inside-the-tap; no layer here runs WebKit.

class FakeItem {
  constructor(public readonly data: Record<string, unknown>) {}
}

function rig() {
  let encoded: ((b: Blob | null) => void) | null = null;
  const canvas = { toBlob: (cb: BlobCallback, type?: string) => { expect(type).toBe('image/png'); encoded = cb; } };
  const writes: FakeItem[][] = [];
  const clipboard = { write: (items: FakeItem[]) => { writes.push(items); return Promise.resolve(); } };
  const copy = () => copyCanvasNow(canvas, clipboard as unknown as Clipboard, FakeItem as unknown as typeof ClipboardItem);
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
