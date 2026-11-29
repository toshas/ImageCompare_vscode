/** Pure: the image-packs format a published comparison may list — planned and written by the sharing script, read by the page (docs/standalone.md: packed-images-read-as-files). */
import { passthroughMime } from '../src/imageMime';
import { decodePackedThumb, PACK_TAIL, packEntry, packHead, parsePack, utf8Length } from './packedThumbs';

const PACKED_IMAGES_FORMAT = 'imagecompare-images-1';

/** The most one pack weighs. */
const IMAGE_PACK_MAX_BYTES = 8_000_000;

/** The share of a host's text-file limit one pack may fill; the rest is margin. */
const IMAGE_PACK_LIMIT_SHARE = 0.9;

/** One pack as imagecompare.json lists it: the pack file and the listed paths it holds. */
export interface ImagePackListing {
  file: string;
  paths: string[];
}

/** One packed image: the mime it is served as and the base64 of its file's bytes. */
export interface PackedImage {
  mime: string;
  data: string;
}

/** The browser's own type for the listed path's extension, else a generic binary one; the page decodes by name either way. */
export function packedImageMime(path: string): string {
  const name = path.substring(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return passthroughMime(dot >= 0 ? name.substring(dot).toLowerCase() : '') ?? 'application/octet-stream';
}

/** The largest pack under a host's text-file limit (null: the host sets none), never above IMAGE_PACK_MAX_BYTES (docs/standalone.md: packs-counted-not-images). */
export function imagePackLimit(maxBytesPerTextFile: number | null): number {
  return maxBytesPerTextFile === null ? IMAGE_PACK_MAX_BYTES : Math.min(IMAGE_PACK_MAX_BYTES, Math.floor(maxBytesPerTextFile * IMAGE_PACK_LIMIT_SHARE));
}

const HEAD = packHead(PACKED_IMAGES_FORMAT);
const EMPTY_PACK_BYTES = utf8Length(HEAD) + utf8Length(PACK_TAIL);

/** An entry's exact UTF-8 size for a file of `bytes` bytes, computed without reading the file. */
function entryBytes(path: string, bytes: number): number {
  return utf8Length(packEntry(path, packedImageMime(path), '')) + 4 * Math.ceil(bytes / 3);
}

/** A pack's text, entries in order; its size is exactly what planImagePacks planned for the same files. */
export function imagePackText(entries: ReadonlyArray<{ path: string } & PackedImage>): string {
  return HEAD + entries.map(e => packEntry(e.path, e.mime, e.data)).join(',') + PACK_TAIL;
}

/** One planned pack: its paths in entry order, and its exact size in UTF-8 bytes. */
export interface PlannedImagePack {
  paths: string[];
  bytes: number;
}

/** Packs within `maxBytes` from file sizes alone: consecutive rows fill a pack, a row that fits a pack whole is never split, a bigger one continues in the next, and an image no pack can hold is in none (docs/standalone.md, "Packed images"). */
export function planImagePacks(rows: ReadonlyArray<ReadonlyArray<{ path: string; bytes: number }>>, maxBytes: number): PlannedImagePack[] {
  const packs: PlannedImagePack[] = [];
  let current = { paths: [] as string[], bytes: EMPTY_PACK_BYTES };
  const fits = (size: number) => current.bytes + (current.paths.length > 0 ? 1 : 0) + size <= maxBytes;
  const flush = () => {
    if (current.paths.length > 0) packs.push(current);
    current = { paths: [], bytes: EMPTY_PACK_BYTES };
  };
  for (const row of rows) {
    const sizes = row.map(img => entryBytes(img.path, img.bytes));
    const packable = sizes.filter(size => EMPTY_PACK_BYTES + size <= maxBytes);
    const rowBytes = packable.reduce((n, size) => n + size, 0) + Math.max(0, packable.length - 1);
    if (!fits(rowBytes) && EMPTY_PACK_BYTES + rowBytes <= maxBytes) flush();
    row.forEach((img, i) => {
      if (EMPTY_PACK_BYTES + sizes[i] > maxBytes) return;
      if (!fits(sizes[i])) flush();
      current.bytes += sizes[i] + (current.paths.length > 0 ? 1 : 0);
      current.paths.push(img.path);
    });
  }
  flush();
  return packs;
}

/** One pack's entries keyed by listed path, any mime string, empty data kept as a 0-byte file; throws on bad JSON or an unknown format, skips a malformed entry (that image then fails to read). */
export function parseImagePack(text: string): Map<string, PackedImage> {
  return parsePack(text, PACKED_IMAGES_FORMAT, (mime): mime is string => typeof mime === 'string', true);
}

export interface ImagePackReader {
  /** The listed file's bytes: from the pack that holds it, else from `fetchFile`. */
  read(path: string): Promise<ArrayBuffer>;
  /** True for a listed path a pack holds; such a path has no URL of its own. */
  holds(path: string): boolean;
}

/** Reads listed files through their packs: each pack fetched once and kept as Blobs, a failed fetch forgotten so the next read retries, a path no pack holds fetched by itself (docs/standalone.md: packed-images-read-as-files). */
export function createImagePackReader(packs: readonly ImagePackListing[], fetchText: (path: string) => Promise<string>, fetchFile: (path: string) => Promise<ArrayBuffer>): ImagePackReader {
  const packOf = new Map<string, string>();
  for (const pack of packs) for (const path of pack.paths) packOf.set(path, pack.file);
  const loads = new Map<string, Promise<Map<string, Blob>>>();
  const load = (file: string): Promise<Map<string, Blob>> => {
    const known = loads.get(file);
    if (known) return known;
    const loading = fetchText(file).then(text => {
      const blobs = new Map<string, Blob>();
      for (const [path, entry] of parseImagePack(text)) {
        const bytes = entry.data === '' ? new Uint8Array(0) : decodePackedThumb(entry);
        if (bytes) blobs.set(path, new Blob([bytes as BlobPart], { type: entry.mime }));
      }
      return blobs;
    });
    loads.set(file, loading);
    loading.catch(() => loads.delete(file));
    return loading;
  };
  return {
    holds: path => packOf.has(path),
    read: async path => {
      const file = packOf.get(path);
      if (file === undefined) return fetchFile(path);
      const blob = (await load(file)).get(path);
      if (!blob) throw new Error(`${path}: not in ${file}`);
      return blob.arrayBuffer();
    },
  };
}
