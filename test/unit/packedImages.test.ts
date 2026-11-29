/**
 * Image packs (docs/standalone.md, "Packed images"; invariants packed-images-read-as-files and
 * packs-counted-not-images): the plan the sharing script makes from file sizes alone, the text it
 * writes, and the page's reader. Imports the REAL standalone/packedImages.ts; the staged packs are
 * pinned in test/unit/shareComparison.test.ts, and the adapter's wiring (a packed comparison
 * opening with no image file served) end to end in test/webview/standalone-build.spec.ts.
 */
import { describe, it, expect } from 'vitest';
import {
  createImagePackReader,
  imagePackLimit,
  imagePackText,
  packedImageMime,
  parseImagePack,
  planImagePacks,
} from '../../standalone/packedImages';

const utf8 = (text: string) => new TextEncoder().encode(text).length;
const bytesOf = (n: number, seed = 1) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 31 + seed) & 255));
// The text the sharing script writes for these files: each entry the base64 of the file's bytes.
const packText = (paths: string[], files: Record<string, Buffer>) =>
  imagePackText(paths.map(p => ({ path: p, mime: packedImageMime(p), data: files[p].toString('base64') })));
const sized = (files: Record<string, Buffer>, paths: string[]) => paths.map(p => ({ path: p, bytes: files[p].length }));

describe('image pack format', () => {
  it('reads every entry back byte for byte as the writer stored it', () => {
    const files = { 'gt/a.png': bytesOf(10), 'pred/a b.jpg': bytesOf(7, 3) };
    const parsed = parseImagePack(packText(Object.keys(files), files));
    expect([...parsed.keys()]).toEqual(['gt/a.png', 'pred/a b.jpg']);
    expect(Buffer.from(parsed.get('pred/a b.jpg')!.data, 'base64').equals(files['pred/a b.jpg'])).toBe(true);
    expect(parsed.get('gt/a.png')!.mime).toBe('image/png');
  });

  // The parse itself is the thumbs parser's (test/unit/packedThumbs.test.ts); only the format and the mime rule differ.
  it('reads only its own format, and keeps any mime string where a thumbs file keeps two', () => {
    expect(() => parseImagePack(JSON.stringify({ format: 'imagecompare-thumbs-1', entries: {} }))).toThrow();
    const parsed = parseImagePack(JSON.stringify({ format: 'imagecompare-images-1', entries: {
      'a.gif': { mime: 'image/gif', data: 'AQ==' },
      'b.ppmx': { mime: 'application/octet-stream', data: 'Ag==' },
      'c.png': { data: 'Aw==' },
    } }));
    expect([...parsed.keys()]).toEqual(['a.gif', 'b.ppmx']);
  });

  it('stores each image under the browser\'s type for its extension, else a generic binary one', () => {
    expect(packedImageMime('gt/a.PNG')).toBe('image/png');
    expect(packedImageMime('v1.2/a.jpeg')).toBe('image/jpeg');
    expect(packedImageMime('gt/a.webp')).toBe('image/webp');
    expect(packedImageMime('gt/depth.ppmx')).toBe('application/octet-stream');
  });
});

describe('image pack plan: from file sizes alone', () => {
  it('plans each pack at exactly the UTF-8 size of the text written for it', () => {
    // One to six bytes cover every base64 padding case; the wide name counts in bytes, not characters.
    const files: Record<string, Buffer> = {};
    for (let n = 1; n <= 6; n++) files[`gt/场景_${n}.png`] = bytesOf(n, n);
    const paths = Object.keys(files);
    expect(planImagePacks([sized(files, paths)], 1_000_000)).toEqual([{ paths, bytes: utf8(packText(paths, files)) }]);
  });

  // Four equal entries, one row of two per column pair: a pack has room for three entries.
  const files: Record<string, Buffer> = {};
  for (const r of ['r1', 'r2', 'r3']) for (const c of ['c1', 'c2']) files[`${c}/${r}.png`] = bytesOf(300);
  const row = (r: string) => sized(files, [`c1/${r}.png`, `c2/${r}.png`]);
  const entry = utf8(packText(['c1/r1.png'], files)) - utf8(imagePackText([]));
  const roomForThree = utf8(imagePackText([])) + 3 * entry + 2;

  it('keeps a row that fits a pack whole in one pack, even when the pack before has room for part of it', () => {
    const packs = planImagePacks([row('r1'), row('r2'), row('r3')], roomForThree);
    expect(packs.map(p => p.paths)).toEqual([['c1/r1.png', 'c2/r1.png'], ['c1/r2.png', 'c2/r2.png'], ['c1/r3.png', 'c2/r3.png']]);
  });

  it('fills a pack with consecutive rows, every pack within the limit', () => {
    const limit = utf8(imagePackText([])) + 4 * entry + 3;
    const packs = planImagePacks([row('r1'), row('r2'), row('r3')], limit);
    expect(packs.map(p => p.paths)).toEqual([['c1/r1.png', 'c2/r1.png', 'c1/r2.png', 'c2/r2.png'], ['c1/r3.png', 'c2/r3.png']]);
    for (const p of packs) expect(p.bytes).toBe(utf8(packText(p.paths, files)));
  });

  it('continues a row too big for one pack in the next, losing no image and keeping the order', () => {
    const wide = sized(files, Object.keys(files));
    const packs = planImagePacks([wide], roomForThree);
    expect(packs.flatMap(p => p.paths)).toEqual(Object.keys(files));
    expect(packs.map(p => p.paths.length)).toEqual([3, 3]);
    for (const p of packs) expect(p.bytes).toBeLessThanOrEqual(roomForThree);
  });

  it('leaves an image too big for any pack out of every pack, so it is staged as its own file', () => {
    const packs = planImagePacks([[{ path: 'c1/huge.png', bytes: 10_000 }, ...row('r1')], row('r2')], roomForThree);
    expect(packs.flatMap(p => p.paths)).toEqual(['c1/r1.png', 'c2/r1.png', 'c1/r2.png', 'c2/r2.png']);
  });

  it('keeps every pack at most 8 MB and within 90% of the host\'s text-file limit', () => {
    expect(imagePackLimit(16_000_000)).toBe(8_000_000);
    expect(imagePackLimit(5_000_000)).toBe(4_500_000);
    expect(imagePackLimit(null)).toBe(8_000_000);
  });
});

describe('image pack reader: listed files read from their packs', () => {
  const files = { 'gt/a.png': bytesOf(5), 'pred/a.png': bytesOf(6, 2), 'gt/b.png': bytesOf(4, 9) };
  const listing = [{ file: 'imagecompare.images.0.json', paths: ['gt/a.png', 'pred/a.png'] }];
  const text = packText(['gt/a.png', 'pred/a.png'], files);
  const own = async (p: string) => new Uint8Array(files[p as keyof typeof files]).buffer;

  it('reads a packed file\'s bytes from its pack, and a file no pack holds by its own fetch', async () => {
    const fetched: string[] = [];
    const reader = createImagePackReader(listing, async p => { fetched.push(p); return text; }, async p => { fetched.push(`own ${p}`); return own(p); });
    expect(Buffer.from(await reader.read('pred/a.png')).equals(files['pred/a.png'])).toBe(true);
    expect(Buffer.from(await reader.read('gt/b.png')).equals(files['gt/b.png'])).toBe(true);
    expect(fetched).toEqual(['imagecompare.images.0.json', 'own gt/b.png']);
    expect([reader.holds('gt/a.png'), reader.holds('pred/a.png'), reader.holds('gt/b.png')]).toEqual([true, true, false]);
  });

  it('fetches each pack once, however many of its files are read and however concurrently', async () => {
    let fetches = 0;
    const reader = createImagePackReader(listing, async () => { fetches++; return text; }, own);
    await Promise.all([reader.read('gt/a.png'), reader.read('pred/a.png'), reader.read('gt/a.png')]);
    expect(Buffer.from(await reader.read('gt/a.png')).equals(files['gt/a.png'])).toBe(true);
    expect(fetches).toBe(1);
  });

  it('forgets a failed pack fetch, so the next read fetches the pack again', async () => {
    let fetches = 0;
    const reader = createImagePackReader(listing, async () => {
      if (++fetches === 1) throw new Error('imagecompare.images.0.json: HTTP 503');
      return text;
    }, own);
    await expect(reader.read('gt/a.png')).rejects.toThrow('HTTP 503');
    expect(Buffer.from(await reader.read('gt/a.png')).equals(files['gt/a.png'])).toBe(true);
    expect(fetches).toBe(2);
  });

  it('reads a 0-byte image back as 0 bytes from its pack, as it reads unpacked', async () => {
    const withEmpty = { 'gt/empty.png': Buffer.alloc(0), 'gt/a.png': files['gt/a.png'] };
    const paths = Object.keys(withEmpty);
    const packed = packText(paths, withEmpty);
    expect(planImagePacks([sized(withEmpty, paths)], 1_000_000)).toEqual([{ paths, bytes: utf8(packed) }]);
    const reader = createImagePackReader([{ file: 'p.json', paths }], async () => packed, own);
    expect((await reader.read('gt/empty.png')).byteLength).toBe(0);
    expect(Buffer.from(await reader.read('gt/a.png')).equals(files['gt/a.png'])).toBe(true);
  });

  it('fails the read of a path its pack does not hold, and only that read', async () => {
    const reader = createImagePackReader([{ file: 'p.json', paths: ['gt/a.png', 'gt/gone.png'] }], async () => packText(['gt/a.png'], files), own);
    await expect(reader.read('gt/gone.png')).rejects.toThrow('gt/gone.png: not in p.json');
    expect(Buffer.from(await reader.read('gt/a.png')).equals(files['gt/a.png'])).toBe(true);
  });
});
