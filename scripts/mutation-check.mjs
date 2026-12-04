#!/usr/bin/env node
/**
 * Mutation check: a green test suite is not evidence — see docs/testing.md.
 *
 * For each fixed mutation, apply it to a source file, run the suite that should
 * catch it, and assert the suite now FAILS. A mutation that leaves the suite
 * green "survived" — a real coverage gap. The baseline (no mutation) must be
 * green first. Mutations are applied to a throwaway copy of the tree, never to
 * the working tree, so no exit path — SIGKILL included — can leave mutated
 * source behind; a checksum manifest verifies that at exit and names any file
 * that moved. A run narrowed by the MUTATION_CHECK_TEST seam is not this gate:
 * it is banner-marked as a subset and exits 2, never 0.
 * See docs/testing.md (the harness runs in a sandbox).
 */

import {
  copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(scriptDir, '..');

/** Each mutation names the file it edits and the Vitest suite under test/unit/ that must kill it. The file is source (src/, standalone/) or a non-source rule a suite pins (test/ helpers and config, .github/workflows/). */
const mutations = [
  // ── Tuple matching: the Vitest suite imports the real fileService.ts ──
  {
    name: 'tuple: crop-deprioritization removed',
    file: 'src/fileService.ts',
    suite: 'test/unit/tupleMatching.test.ts',
    find: 'const isBetter = (!isCrop && bestIsCrop) ||',
    replace: 'const isBetter = (false && bestIsCrop) ||',
    killedBy: 'crop-rule tests (non-crop ref must win over a closer-length crop ref)'
  },
  {
    name: 'tuple: length tie-break comparator inverted',
    file: 'src/fileService.ts',
    suite: 'test/unit/tupleMatching.test.ts',
    find: '(isCrop === bestIsCrop && lenDiff < bestLenDiff) ||',
    replace: '(isCrop === bestIsCrop && lenDiff > bestLenDiff) ||',
    killedBy: 'length tie-break test (closer-length ref must win)'
  },
  {
    name: 'tuple: LCS tie-break disabled',
    file: 'src/fileService.ts',
    suite: 'test/unit/tupleMatching.test.ts',
    find: '(isCrop === bestIsCrop && lenDiff === bestLenDiff && lcs > bestLcs);',
    replace: '(isCrop === bestIsCrop && lenDiff === bestLenDiff && false);',
    killedBy: 'LCS tie-break test (higher-LCS ref must win)'
  },
  {
    name: 'tuple: final name-sort removed (display order falls back to key order)',
    file: 'src/fileService.ts',
    suite: 'test/unit/tupleMatching.test.ts',
    find: '  tuples.sort((a, b) => naturalSort(a.name, b.name));',
    replace: '  /* mutated: no final name sort */',
    killedBy: 'pipeline name-order test (parent row precedes its crop despite reversed key order)'
  },
  {
    name: 'tuple: row sort reversed',
    file: 'src/fileService.ts',
    suite: 'test/unit/tupleMatching.test.ts',
    find: 'result.sort((a, b) => naturalSort(a.key, b.key));',
    replace: 'result.sort((a, b) => naturalSort(b.key, a.key));',
    killedBy: 'matcher key-order test (rows sorted by ref basename, asserted by index)'
  },

  // ── Symlinks: FileType is a bitmask (docs/tuple-matching.md: entry-type-is-a-bitmask) ──
  {
    name: 'symlink: classifyUris back to strict equality',
    file: 'src/fileService.ts',
    suite: 'test/unit/symlinkScan.test.ts',
    find: '    if (((types[i] ?? 0) & vscode.FileType.Directory) !== 0) {\n      directories.push(uri);\n    } else if (((types[i] ?? 0) & vscode.FileType.File) !== 0) {',
    replace: '    if (types[i] === vscode.FileType.Directory) {\n      directories.push(uri);\n    } else if (types[i] === vscode.FileType.File) {',
    killedBy: 'mode 2 / mode 3 symlink tests (a symlinked dir or file passed to scanForImages is classified)'
  },
  {
    name: 'symlink: scanDirectory subdir test back to strict equality',
    file: 'src/fileService.ts',
    suite: 'test/unit/symlinkScan.test.ts',
    find: '    if ((type & vscode.FileType.Directory) !== 0) {',
    replace: '    if (type === vscode.FileType.Directory) {',
    killedBy: 'mode 1 symlink test (a symlinked subdirectory of the root is a modality)'
  },
  {
    name: 'symlink: modality file listing back to strict equality',
    file: 'src/fileService.ts',
    suite: 'test/unit/symlinkScan.test.ts',
    find: '    if ((type & vscode.FileType.File) !== 0 && isImageFile(name)) {',
    replace: '    if (type === vscode.FileType.File && isImageFile(name)) {',
    killedBy: 'symlinked-image test (a linked image inside a modality dir yields a tuple)'
  },
  {
    name: 'symlink: broken link accepted (SymbolicLink bit treated as a file)',
    file: 'src/fileService.ts',
    suite: 'test/unit/symlinkScan.test.ts',
    find: '    if ((type & vscode.FileType.File) !== 0 && isImageFile(name)) {',
    replace: '    if ((type & (vscode.FileType.File | vscode.FileType.SymbolicLink)) !== 0 && isImageFile(name)) {',
    killedBy: 'broken-symlink test (a dangling link, type 64, must be skipped silently)'
  },
  {
    name: 'symlink: thumbnail cache-age sweep back to strict equality',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbCacheExpiry.test.ts',
    find: '        if ((type & vscode.FileType.File) !== 0) {',
    replace: '        if (type === vscode.FileType.File) {',
    killedBy: 'symlinked-cache-entry test (an entry listing as 65 must still expire by age)'
  },

  // ── Scan IO: the directory listings overlap in input order (docs/tuple-matching.md: dir-listings-overlap) ──
  {
    name: 'scan: directory listings serialized again (one worker)',
    file: 'src/fileService.ts',
    suite: 'test/unit/parallelScan.test.ts',
    find: '    Array.from({ length: Math.min(DIR_LISTING_CONCURRENCY, dirs.length) }, () => worker())',
    replace: '    Array.from({ length: 1 }, () => worker())',
    killedBy: 'concurrency test (11 dirs must be listed in one wave, not one after another)'
  },
  {
    name: 'scan: fan-out cap removed (unbounded listings)',
    file: 'src/fileService.ts',
    suite: 'test/unit/parallelScan.test.ts',
    find: 'Math.min(DIR_LISTING_CONCURRENCY, dirs.length)',
    replace: 'dirs.length',
    killedBy: 'cap test (a 40-directory session must not list all 40 at once)'
  },
  {
    name: 'scan: fan-out cap quietly halved (16 -> 11, the field case exactly)',
    file: 'src/fileService.ts',
    suite: 'test/unit/parallelScan.test.ts',
    find: 'const DIR_LISTING_CONCURRENCY = 16;',
    replace: 'const DIR_LISTING_CONCURRENCY = 11;',
    killedBy: 'cap test (40 dirs must list exactly 16 at a time, not merely at most 16)'
  },
  {
    name: 'scan: listings assembled in completion order, not input order',
    file: 'src/fileService.ts',
    suite: 'test/unit/parallelScan.test.ts',
    find: '        listings[i] = { dir: dirs[i], images: await listImagesIn(dirs[i]) };',
    replace: '        const done = { dir: dirs[i], images: await listImagesIn(dirs[i]) }; listings[listings.reduce((n) => n + 1, 0)] = done;',
    killedBy: 'order test (slowest-first directories must still yield the caller\'s modality order)'
  },
  {
    name: 'scan: a listing failure skips the directory instead of rejecting',
    file: 'src/fileService.ts',
    suite: 'test/unit/parallelScan.test.ts',
    find: '  if (failed?.failure) {\n    throw failed.failure.error;\n  }',
    replace: '  if (false) {\n    throw new Error("mutated");\n  }',
    killedBy: 'listing-failure test (an unreadable modality dir must still reject the scan)'
  },
  {
    name: 'scan: the rethrown failure is the last one, not the earliest in input order',
    file: 'src/fileService.ts',
    suite: 'test/unit/parallelScan.test.ts',
    find: '  const failed = listings.find(listing => listing.failure);',
    replace: '  const failed = [...listings].reverse().find(listing => listing.failure);',
    killedBy: 'earliest-failure test (the slow first failure, not the fast later one, reaches the user)'
  },
  {
    name: 'scan: per-directory natural sort removed',
    file: 'src/fileService.ts',
    suite: 'test/unit/parallelScan.test.ts',
    find: '  images.sort((a, b) => naturalSort(a.name, b.name));',
    replace: '  /* mutated: no per-directory sort */',
    killedBy: 'per-directory sort test (a tied tie-break must land on the naturally-first reference)'
  },
  {
    name: 'scan: an image-less directory becomes a modality',
    file: 'src/fileService.ts',
    suite: 'test/unit/parallelScan.test.ts',
    find: '    if (listing.images && listing.images.length > 0) {',
    replace: '    if (listing.images) {',
    killedBy: 'empty-directory test (a dir with no images is omitted from the modality list)'
  },

  // ── PPMX parser: the suite imports the real source ──
  {
    name: 'ppmx: size-based flags guard weakened (empty line accepted)',
    file: 'src/ppmxParser.ts',
    suite: 'test/unit/ppmxParser.test.ts',
    find: 'const looksLikeFlags = flags.length > 0 && /^[\\x20-\\x7e]+$/.test(flags);',
    replace: 'const looksLikeFlags = /^[\\x20-\\x7e]*$/.test(flags);',
    killedBy: 'Test 11 (a 0x0A first pixel must not be eaten as an empty flags line)'
  },
  {
    name: 'ppmx: header magic check removed',
    file: 'src/ppmxParser.ts',
    suite: 'test/unit/ppmxParser.test.ts',
    find: "if (header !== 'PPMX' && header !== 'P7') {",
    replace: 'if (false) {',
    killedBy: 'Test 8 (an unknown magic must be rejected)'
  },

  // ── PNG tEXt: the Vitest suite imports the real source ──
  {
    name: 'pngText: one CRC table entry corrupted',
    file: 'src/pngText.ts',
    suite: 'test/unit/pngTextChunk.test.ts',
    find: '  return table;\n})();',
    replace: '  table[42] ^= 1; return table;\n})();',
    killedBy: 'full-table CRC probe (touches all 256 entries)'
  },
  {
    name: 'pngText: off-by-one in the tEXt chunk length',
    file: 'src/pngText.ts',
    suite: 'test/unit/pngTextChunk.test.ts',
    find: 'chunk.writeUInt32BE(data.length, 0);',
    replace: 'chunk.writeUInt32BE(data.length + 1, 0);',
    killedBy: 'inject+read round-trip'
  },

  {
    name: 'modalityNames: fallback stops de-duplicating collided names',
    file: 'src/modalityNames.ts',
    suite: 'test/unit/tupleMatching.test.ts',
    find: "  while (taken.has(`${name} (${n})`)) n++;",
    replace: "  while (false) n++;",
    killedBy: 'disambiguateDirectoryNames/uniquify tests (unique modality names)'
  },
  {
    name: 'modalityNames: uniquify stops registering the name it hands out',
    file: 'src/modalityNames.ts',
    suite: 'test/unit/tupleMatching.test.ts',
    find: "  taken.add(unique);",
    replace: "  /* mutated */",
    killedBy: 'disambiguateDirectoryNames/uniquify tests (unique modality names)'
  },
  {
    name: 'sessionFile: duplicate paths accepted',
    file: 'src/sessionFile.ts',
    suite: 'test/unit/sessionFile.test.ts',
    find: "  if (new Set(compared).size !== compared.length) {",
    replace: "  if (false) {",
    killedBy: 'Test 12 (duplicate paths rejected)'
  },

  // ── Work pool: the suite imports the real source ──
  {
    name: 'workPool: priority ordering broken (class scan reversed)',
    file: 'src/workPool.ts',
    suite: 'test/unit/workPool.test.ts',
    find: 'for (let p = Priority.VISIBLE; p < Priority.PREFETCH; p++) {',
    replace: 'for (let p = Priority.PREFETCH - 1; p >= Priority.VISIBLE; p--) {',
    killedBy: 'Full priority ladder test (strict priority ordering)'
  },
  {
    name: 'workPool: EXPORT demoted below speculation',
    file: 'src/workPool.ts',
    suite: 'test/unit/workPool.test.ts',
    find: '  EXPORT = 2, // user-initiated crop and PPTX: asked for explicitly, so ahead of speculation',
    replace: '  EXPORT = 3, // user-initiated crop and PPTX: asked for explicitly, so ahead of speculation',
    killedBy: 'Full priority ladder test'
  },
  {
    name: 'workPool: concurrency cap ignored',
    file: 'src/workPool.ts',
    suite: 'test/unit/workPool.test.ts',
    find: 'if (this.active >= this.concurrency) return false;',
    replace: 'if (false) return false;',
    killedBy: 'Test 1 (concurrency is never exceeded)'
  },
  {
    name: 'workPool: speculative slot reservation removed',
    file: 'src/workPool.ts',
    suite: 'test/unit/workPool.test.ts',
    find: 'return spec < this.concurrency - 1;',
    replace: 'return true;',
    killedBy: 'Test 11 (speculation leaves one slot free)'
  },
  {
    name: 'workPool: foreground courtesy to queued background removed',
    file: 'src/workPool.ts',
    suite: 'test/unit/workPool.test.ts',
    find: 'return atOrAbove < this.concurrency - (this.anyQueuedBelow(p) ? 1 : 0);',
    replace: 'return atOrAbove < this.concurrency;',
    killedBy: 'Test 13 (freed slot goes to the queued sweep item)'
  },
  {
    name: 'workPool: speculative fair-share removed (class can hog every spec slot)',
    file: 'src/workPool.ts',
    suite: 'test/unit/workPool.test.ts',
    find: 'if (best === -1 || this.activeByPrio[q] < this.activeByPrio[best]) best = q;',
    replace: 'if (best === -1) best = q;',
    killedBy: 'Test 15 (freed spec slot goes to the waiting class)'
  },
  {
    name: 'workPool: libuv width cap dropped (width tracks the core count again)',
    file: 'src/workPool.ts',
    suite: 'test/unit/workPool.test.ts',
    find: 'const saturating = Math.max(1, Math.min(LIBUV_WIDTH, parallelism - 1));',
    replace: 'const saturating = Math.max(1, parallelism - 1);',
    killedBy: 'poolWidth clamp test (poolWidth(64) must be 6, not core-derived)'
  },
  {
    name: 'workPool: width floor removed (a 1-core count yields width 0)',
    file: 'src/workPool.ts',
    suite: 'test/unit/workPool.test.ts',
    find: 'const saturating = Math.max(1, Math.min(LIBUV_WIDTH, parallelism - 1));',
    replace: 'const saturating = Math.min(LIBUV_WIDTH, parallelism - 1);',
    killedBy: 'poolWidth clamp test (poolWidth(1) and poolWidth(0) must be 1)'
  },
  {
    name: 'workPool: parallelism source flipped back to the logical-core count',
    file: 'src/workPool.ts',
    suite: 'test/unit/workPool.test.ts',
    find: '  if (available !== undefined && available > 0) return available;',
    replace: '  if (logical !== undefined && logical > 0) return logical;',
    killedBy: 'usable-parallelism test (a 256-core/4-usable host must size from 4)'
  },
  {
    name: 'workPool: configured width override ignored',
    file: 'src/workPool.ts',
    suite: 'test/unit/workPool.test.ts',
    find: '  if (override !== undefined && override > 0) return Math.max(1, Math.floor(override));',
    replace: '  if (false) return Math.max(1, Math.floor(override ?? 1));',
    killedBy: 'override test (imageCompare.maxConcurrentReads=12 must win over the auto rule)'
  },

  // ── Watcher logic: the suite imports the real source ──
  {
    name: 'watcher: ambiguous-multi-delete guard flipped to guess',
    file: 'src/watcherLogic.ts',
    suite: 'test/unit/watcherLogic.test.ts',
    find: 'if (sameDir.length > 1) return -1;',
    replace: 'if (sameDir.length > 1) return sameDir[0].i;',
    killedBy: 'Test 2 (two same-dir deletes are ambiguous -> no match)'
  },
  {
    name: 'watcher: caller-ordered modality insertion comparator flipped',
    file: 'src/watcherLogic.ts',
    suite: 'test/unit/watcherLogic.test.ts',
    find: 'if (r === -1 || r > rank) return i;',
    replace: 'if (r === -1 || r < rank) return i;',
    killedBy: 'Test 12/13 (mode-2 re-add lands at the caller-ordered position)'
  },
  {
    name: 'thumbPack: uuid pairing check removed (torn pack/idx combo served)',
    file: 'src/thumbPack.ts',
    suite: 'test/unit/thumbPack.test.ts',
    find: 'if (pack.length < header.length || !pack.subarray(0, header.length).equals(header)) return null;',
    replace: 'if (pack.length < header.length) return null;',
    killedBy: 'Test 3 (uuid mismatch, same-size packs)'
  },
  {
    name: 'thumbPack: offset bounds check weakened',
    file: 'src/thumbPack.ts',
    suite: 'test/unit/thumbPack.test.ts',
    find: 'if (o < header.length || l < 0 || o + l > pack.length || out.has(e.k)) return null;',
    replace: 'if (l < 0 || out.has(e.k)) return null;',
    killedBy: 'Test 5/6 (overflowing and header-pointing entries rejected)'
  },
  {
    name: 'thumbPack: dispose() drops the pending snapshot again (the pre-fix bug)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbPackFlush.test.ts',
    find: '    void this.flush();',
    replace: '    if (this.packTimer) clearTimeout(this.packTimer);',
    killedBy: 'dispose() test (a close inside the 30s debounce must still publish the pack)'
  },
  {
    name: 'thumbPack: flush() no longer awaits the queued write (shutdown returns too early)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbPackFlush.test.ts',
    find: '    await snapshot;',
    replace: '    void snapshot;',
    killedBy: 'flush() test (files must be on disk when flush resolves)'
  },
  {
    name: 'bed teardown: settleServices stops flushing (a bed removes its temp root under a live cache write)',
    file: 'test/helpers/providerQuiesce.ts',
    suite: 'test/unit/thumbPackFlush.test.ts',
    find: '  for (const svc of services) await svc.flush();',
    replace: '  /* mutated: services no longer settled before the bed goes */',
    killedBy: 'shared-teardown test (it must not return while a cache write is in flight — the Windows ENOTEMPTY shape)'
  },
  {
    name: 'thumbPack: flush() stops settling the per-entry writes (a shutdown outlives its own cache writes)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbPackFlush.test.ts',
    find: '    await this.settleDiskWrites();',
    replace: '    /* mutated: per-entry writes left in flight */',
    killedBy: 'per-entry write test (a slow .jpg write must be on disk when flush resolves, not after it)'
  },
  {
    name: 'thumbPack: snapshot entries read inside the write instead of at queue time',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbPackFlush.test.ts',
    find: '    this.packWrite = this.packWrite.then(() => this.writePackSnapshot(entries));',
    replace: '    this.packWrite = this.packWrite.then(() => this.writePackSnapshot([...this.memoryCache].map(([key, bytes]) => ({ key, bytes }))));',
    killedBy: 'clearMemoryCache race test (an empty pack must never overwrite a good one)'
  },
  {
    name: 'thumbCache: ctime dropped from the key (an mtime-preserving overwrite serves stale pixels)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbCacheKeying.test.ts',
    find: '    hash.update(ctime.toString());',
    replace: '    /* mutated: ctime no longer part of the key */',
    killedBy: 'in-place overwrite test (same mtime, same size, different pixels)'
  },
  {
    name: "thumbCache: ctime taken from vscode's stat, which is birth time (the fix that fixes nothing)",
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbCacheKeying.test.ts',
    find: "    if (uri.scheme === 'file') {\n      const s = await fs.promises.stat(uri.fsPath);",
    replace: "    if (false) {\n      const s = await fs.promises.stat(uri.fsPath);",
    killedBy: 'in-place overwrite test (birthtime does not move when a file is rewritten in place)'
  },
  {
    name: 'thumbCache: superseded entries no longer evicted (dead key per rewrite)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbCacheKeying.test.ts',
    find: '      this.evictSuperseded(uri, cacheKey);',
    replace: '      /* mutated: superseded entries left to accumulate */',
    killedBy: 'eviction test (one per-entry file and one pack slot after a rewrite)'
  },
  {
    name: 'thumbCache: pack no longer stamped on use (an in-use pack expires at cacheMaxAgeDays)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbCacheExpiry.test.ts',
    find: '          if (parsed) { this.packLoadedFromDisk = true; await this.touchPack(); }',
    replace: '          if (parsed) { this.packLoadedFromDisk = true; }',
    killedBy: 'in-use pack test (a backdated pack serving the session survives the sweep)'
  },
  {
    name: 'thumbCache: a pack deleted under a live session is never noticed (warm session republishes nothing)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbCacheExpiry.test.ts',
    find: '    if (!this.packDirty && this.memoryCache.size > 0 && await this.packGone()) this.packDirty = true;',
    replace: '    /* mutated: a swept pack is never detected */',
    killedBy: 'republish test (the close must put back a pack deleted mid-session)'
  },
  {
    name: 'thumbCache: republish check keyed on nothing (a session that never loaded a pack still republishes)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbCacheExpiry.test.ts',
    find: '    if (!this.packLoadedFromDisk) return false;',
    replace: '    if (this.packLoadedFromDisk) return false;',
    killedBy: 'republish test (the vanish check must fire exactly for the session holding the pack)'
  },
  {
    name: 'columnWindow: pool no longer capped by the columns that exist',
    file: 'src/webview/columnWindow.ts',
    suite: 'test/unit/columnWindow.test.ts',
    find: 'return Math.min(columnCount, forNarrowest);',
    replace: 'return forNarrowest;',
    killedBy: 'pool test (a 3-column grid pools 3 slots, not a viewport-full)'
  },
  {
    name: 'columnWindow: pool loses its overscan (a column pops in at the edge of a scroll)',
    file: 'src/webview/columnWindow.ts',
    suite: 'test/unit/columnWindow.test.ts',
    find: 'const forNarrowest = Math.ceil(Math.max(0, viewportWidth) / MIN_TILE_PITCH) + 2 * COLUMN_OVERSCAN + 2;',
    replace: 'const forNarrowest = Math.ceil(Math.max(0, viewportWidth) / MIN_TILE_PITCH) + 2;',
    killedBy: 'pool test (the slot count includes the overscan either side)'
  },
  {
    name: 'columnWindow: window loses its trailing overscan (a column pops in at the right edge)',
    file: 'src/webview/columnWindow.ts',
    suite: 'test/unit/columnWindow.test.ts',
    find: 'const to = Math.floor((scrollLeft + Math.max(0, viewportWidth) - pad) / pitch) + COLUMN_OVERSCAN;',
    replace: 'const to = Math.floor((scrollLeft + Math.max(0, viewportWidth) - pad) / pitch);',
    killedBy: 'left-edge test (last = floor((220-6)/26) + 2 = 10)'
  },
  {
    name: 'columnWindow: right clamp removed (the ring binds slots past the last column)',
    file: 'src/webview/columnWindow.ts',
    suite: 'test/unit/columnWindow.test.ts',
    find: '    last: Math.max(0, Math.min(to, columnCount - 1)),',
    replace: '    last: Math.max(0, to),',
    killedBy: 'right-edge test (the window stops at the last column that exists)'
  },
  {
    name: 'columnWindow: column placement ignores the row padding',
    file: 'src/webview/columnWindow.ts',
    suite: 'test/unit/columnWindow.test.ts',
    find: 'return pad + index * pitch;',
    replace: 'return index * pitch;',
    killedBy: 'placement test (column 0 starts at the row pad, not 0)'
  },
  {
    name: 'axisScroll: centring drops the snap (an arrow step lands the grid mid-item)',
    file: 'src/webview/axisScroll.ts',
    suite: 'test/unit/axisScroll.test.ts',
    find: 'const snapped = snapTo > 0 ? Math.round(centred / snapTo) * snapTo : centred;',
    replace: 'const snapped = centred;',
    killedBy: 'snap test (consecutive items differ by exactly one pitch)'
  },
  {
    name: 'axisScroll: centring becomes top-alignment (the selection sits at the edge, not the middle)',
    file: 'src/webview/axisScroll.ts',
    suite: 'test/unit/axisScroll.test.ts',
    find: 'const centred = start - (viewport - size) / 2;',
    replace: 'const centred = start;',
    killedBy: 'centring test (item 5 of pitch 20 in a 200px viewport lands at 10)'
  },
  {
    name: 'axisScroll: clamp lets an axis scroll past its content',
    file: 'src/webview/axisScroll.ts',
    suite: 'test/unit/axisScroll.test.ts',
    find: 'return Math.max(0, Math.min(snapped, Math.max(0, content - viewport)));',
    replace: 'return Math.max(0, snapped);',
    killedBy: 'clamp test (the last item can only reach content - viewport)'
  },
  {
    name: 'axisScroll: Alt scales the zoom step instead of compounding it',
    file: 'src/webview/axisScroll.ts',
    suite: 'test/unit/axisScroll.test.ts',
    find: 'return alt ? Math.pow(step, ALT_SPEED) : step;',
    replace: 'return alt ? 1 + (step - 1) * ALT_SPEED : step;',
    killedBy: 'compounding test (Alt is ALT_SPEED notches, not a scaled step)'
  },
  {
    name: 'axisScroll: a line-mode wheel read as pixels (a gentle swipe moves 3px, not 3 rows)',
    file: 'src/webview/axisScroll.ts',
    suite: 'test/unit/axisScroll.test.ts',
    find: '  if (deltaMode === 1) return delta * lineSize;',
    replace: '  if (deltaMode === 1) return delta;',
    killedBy: 'line-mode test (3 lines at a 14px row is 42px)'
  },
  {
    name: 'axisScroll: a page-mode wheel read as pixels',
    file: 'src/webview/axisScroll.ts',
    suite: 'test/unit/axisScroll.test.ts',
    find: '  if (deltaMode === 2) return delta * pageSize;',
    replace: '  if (deltaMode === 2) return delta;',
    killedBy: 'page-mode test (one page is the viewport)'
  },
  {
    name: 'axisScroll: Alt stops accelerating a linear scroll',
    file: 'src/webview/axisScroll.ts',
    suite: 'test/unit/axisScroll.test.ts',
    find: 'return delta * (alt ? ALT_SPEED : 1);',
    replace: 'return delta;',
    killedBy: 'linear-speed test (an Alt notch travels ALT_SPEED times as far)'
  },
  {
    name: 'pillReorder: a move becomes a swap (the pills between stop closing up; votes re-attributed)',
    file: 'src/webview/pillReorder.ts',
    suite: 'test/unit/pillReorder.test.ts',
    find: '  if (from < k && k <= to) return k - 1;\n  if (to <= k && k < from) return k + 1;',
    replace: '  if (k === to) return from;',
    killedBy: 'movedIndex 0 -> 2 test ([A, B, C, D] -> [B, C, A, D], not [C, B, A, D])'
  },
  {
    name: 'pillReorder: a rightward move shifts the pills between the wrong way',
    file: 'src/webview/pillReorder.ts',
    suite: 'test/unit/pillReorder.test.ts',
    find: '  if (from < k && k <= to) return k - 1;',
    replace: '  if (from < k && k <= to) return k + 1;',
    killedBy: 'movedIndex 0 -> 2 test (B and C land at 0 and 1)'
  },
  {
    name: 'pillReorder: a leftward move shifts the pills between the wrong way',
    file: 'src/webview/pillReorder.ts',
    suite: 'test/unit/pillReorder.test.ts',
    find: '  if (to <= k && k < from) return k + 1;',
    replace: '  if (to <= k && k < from) return k - 1;',
    killedBy: 'movedIndex 3 -> 1 test (B and C land at 2 and 3)'
  },
  {
    name: 'pillReorder: reaching a right neighbour\'s midpoint already passes it',
    file: 'src/webview/pillReorder.ts',
    suite: 'test/unit/pillReorder.test.ts',
    find: '(m) => m >= centre)',
    replace: '(m) => m > centre)',
    killedBy: 'dropSlot boundary test (centre exactly at the right neighbour midpoint stays in its slot)'
  },
  {
    name: 'pillReorder: reaching a left neighbour\'s midpoint already passes it',
    file: 'src/webview/pillReorder.ts',
    suite: 'test/unit/pillReorder.test.ts',
    find: '(m) => m > centre)',
    replace: '(m) => m >= centre)',
    killedBy: 'dropSlot boundary test (centre exactly at the left neighbour midpoint stays in its slot)'
  },
  {
    name: 'pillReorder: the drop slot counts from the lifted pill itself (off by one to the right)',
    file: 'src/webview/pillReorder.ts',
    suite: 'test/unit/pillReorder.test.ts',
    find: '- (from + 1);',
    replace: '- from;',
    killedBy: 'dropSlot unmoved test (a centre that has not moved stays in its own slot)'
  },
  {
    name: 'pillReorder: the pills a rightward drag passes slide right instead of left',
    file: 'src/webview/pillReorder.ts',
    suite: 'test/unit/pillReorder.test.ts',
    find: '  if (j > from && j <= to) return -shift;',
    replace: '  if (j > from && j <= to) return shift;',
    killedBy: 'slotShift moving-right test (passed pills shift by -24)'
  },
  {
    name: 'pillReorder: a leftward drag leaves the pill at the target slot unshifted',
    file: 'src/webview/pillReorder.ts',
    suite: 'test/unit/pillReorder.test.ts',
    find: '  if (j < from && j >= to) return shift;',
    replace: '  if (j < from && j > to) return shift;',
    killedBy: 'slotShift moving-left test (pill 1 shifts by +24 when 3 hovers over slot 1)'
  },

  // ── The touch layout's row pinch, label limit and copy button (docs/pointer-input.md) ──
  {
    name: 'pillDrag: a second finger before the lift starts a press, not a pinch (row-pinch-never-reorders)',
    file: 'src/webview/pillDrag.ts',
    suite: 'test/unit/pillDragPinch.test.ts',
    find: '    if (touch && press?.touch && actions.onPinch) {',
    replace: '    if (false && touch && press?.touch && actions.onPinch) {',
    killedBy: 'second-finger test (the second finger\'s hold lifts a pill and no pinch starts)'
  },
  {
    name: 'pillDrag: a lifted pill takes a second finger as a new press (row-pinch-never-reorders)',
    file: 'src/webview/pillDrag.ts',
    suite: 'test/unit/pillDragPinch.test.ts',
    find: '    if (drag || pinch || e.button !== 0) return;',
    replace: '    if (pinch || e.button !== 0) return;',
    killedBy: 'lifted-pill test (the still second finger lifts a second pill)'
  },
  {
    name: 'pillDrag: one finger lifting leaves the pinch running (row-pinch-never-reorders)',
    file: 'src/webview/pillDrag.ts',
    suite: 'test/unit/pillDragPinch.test.ts',
    find: '    if (pinch && (e.pointerId === pinch.a || e.pointerId === pinch.b)) pinch = null;',
    replace: '    /* mutated: a lift never ends the pinch */',
    killedBy: 'row-free-again test (the stale pinch swallows the next tap, so no pill is clicked)'
  },
  {
    name: 'pillLabel: a session label is cut like a derived name (session-labels-shown-in-full)',
    file: 'src/webview/pillLabel.ts',
    suite: 'test/unit/pillLabel.test.ts',
    find: '  if (labelsExplicit || name.length <= shown) return name;',
    replace: '  if (name.length <= shown) return name;',
    killedBy: 'session-label test (a 33-character label shows in full at limits 20 and 6)'
  },
  {
    name: 'pillLabel: Ctrl+wheel up shows less (the step direction inverted)',
    file: 'src/webview/pillLabel.ts',
    suite: 'test/unit/pillLabel.test.ts',
    find: '  return pinchedLimit(limit, Math.pow(WHEEL_STEP, -deltaPx / 100), longest);',
    replace: '  return pinchedLimit(limit, Math.pow(WHEEL_STEP, deltaPx / 100), longest);',
    killedBy: 'Ctrl+wheel step test (-100 px from 20 gives 17.39, not 23)'
  },
  {
    name: 'pillLabel: the limit is rounded at every step, so small steps never leave a bound',
    file: 'src/webview/pillLabel.ts',
    suite: 'test/unit/pillLabel.test.ts',
    find: '  return Math.max(MIN_LABEL_LIMIT, Math.min(longest, startLimit * scale));',
    replace: '  return Math.max(MIN_LABEL_LIMIT, Math.min(longest, Math.round(startLimit * scale)));',
    killedBy: 'small-steps test (thirty 4 px steps up from 6 stay at 6, not 7.0956)'
  },
  {
    name: 'imageClipboard: the write waits for the PNG encode (copy-writes-inside-the-tap)',
    file: 'src/webview/imageClipboard.ts',
    suite: 'test/unit/imageClipboard.test.ts',
    find: "  return clipboard.write([new Item({ 'image/png': png })]);",
    replace: "  return png.then((b) => clipboard.write([new Item({ 'image/png': b })]));",
    killedBy: 'write-before-returning test (no write has started when copyCanvasNow returns)'
  },
  {
    name: 'imageClipboard: every copy treated as the latest (latest-copy-wins)',
    file: 'src/webview/imageClipboard.ts',
    suite: 'test/unit/imageClipboard.test.ts',
    find: '    return () => id === latest;',
    replace: '    return () => true;',
    killedBy: 'current-until-the-next test (an earlier copy stays current after a newer one starts)'
  },
  {
    name: 'imageClipboard: a superseded copy still resolves its PNG (latest-copy-wins)',
    file: 'src/webview/imageClipboard.ts',
    suite: 'test/unit/imageClipboard.test.ts',
    find: "(!isCurrent() ? reject(new Error('Superseded by a newer copy')) : b ?",
    replace: '(b ?',
    killedBy: 'superseded-while-it-encodes test (the earlier PNG resolves to its blob)'
  },
  {
    name: 'contextMenu: capability gate ignored (a host is offered an item it cannot serve)',
    file: 'src/webview/contextMenuModel.ts',
    suite: 'test/unit/contextMenuModel.test.ts',
    find: '  if (caps.revealInExplorer) {',
    replace: '  if (true) {',
    killedBy: 'standalone-menu test (the two menus differ only by what the host disclaims)'
  },
  {
    name: 'contextMenu: pill toggle offered on the image too',
    file: 'src/webview/contextMenuModel.ts',
    suite: 'test/unit/contextMenuModel.test.ts',
    find: "  if (ctx.section === 'pill') {\n    // The label is the only thing hiding changes here; the pill stays clickable (docs/session-files.md: hidden-is-presentation-only).",
    replace: '  if (true) {\n    //',
    killedBy: 'item-set tests (the image menu has no Hide/Show Modality)'
  },
  {
    name: 'contextMenu: toggle label no longer follows the hidden state',
    file: 'src/webview/contextMenuModel.ts',
    suite: 'test/unit/contextMenuModel.test.ts',
    find: "label: ctx.hidden ? 'Show Modality' : 'Hide Modality'",
    replace: "label: 'Hide Modality'",
    killedBy: 'toggle-label test (a hidden pill offers Show, not Hide)'
  },
  {
    name: 'contextMenu: a host item marked local, so it would never reach the host',
    file: 'src/webview/contextMenuModel.ts',
    suite: 'test/unit/contextMenuModel.test.ts',
    find: "{ id: 'copyPath', label: 'Copy Path', group: 1, local: false }",
    replace: "{ id: 'copyPath', label: 'Copy Path', group: 1, local: true }",
    killedBy: 'local-items test (only copyImage and toggleHidden are local)'
  },
  {
    name: 'contextMenu: help text stops following capabilities (promises a missing item again)',
    file: 'src/webview/contextMenuModel.ts',
    suite: 'test/unit/contextMenuModel.test.ts',
    find: '    ...buildContextMenu({ ...probe, section: \'pill\' }, caps),',
    replace: '    ...buildContextMenu({ ...probe, section: \'pill\' }, { revealInExplorer: true, copyTextToClipboard: true, saveSessionAs: true }),',
    killedBy: 'help-text test (a host with no reveal must not see Reveal in Explorer)'
  },
  {
    name: 'notice: reveal action offered to a host that cannot reveal',
    file: 'src/webview/noticeChannel.ts',
    suite: 'test/unit/noticeChannel.test.ts',
    find: 'caps.revealInExplorer ? { label: REVEAL_LABEL, path } : undefined',
    replace: '{ label: REVEAL_LABEL, path }',
    killedBy: 'reveal-gate test (the standalone notice carries no action)'
  },
  {
    name: 'notice: a failed export toned as a success',
    file: 'src/webview/noticeChannel.ts',
    suite: 'test/unit/noticeChannel.test.ts',
    find: "return { text: `PPTX export failed: ${event.error}`, tone: 'error' };",
    replace: "return { text: `PPTX export failed: ${event.error}`, tone: 'info' };",
    killedBy: 'failure-tone test (every failure kind is toned error)'
  },
  {
    name: 'notice: a failure toned as info',
    file: 'src/webview/noticeChannel.ts',
    suite: 'test/unit/noticeChannel.test.ts',
    find: "return { text: `Could not save the session: ${event.error}`, tone: 'error' };",
    replace: "return { text: `Could not save the session: ${event.error}`, tone: 'info' };",
    killedBy: 'failure-tone test (a failure is toned error and offers nothing)'
  },
  {
    name: 'comparisonModel: a removal carries display indices as if they were original (the previous order ignored)',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '      const o = m.order[d];',
    replace: '      const o = asOriginal(d);',
    killedBy: 'removal arrangement test (shown C A D B, A removed: display 0 -> 0, 2 -> 1, 3 -> 2)'
  },
  {
    name: 'comparisonModel: a removal resets the arrangement to identity (docs/tuple-matching.md: rearrangement-survives-removal)',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '  return changed(m, { tuples, modalities: records, order }, {',
    replace: '  return changed(m, { tuples, modalities: records, order: records.map((_, i) => asOriginal(i)) }, {',
    killedBy: 'removal arrangement test (C A D B, A removed -> C D B, order [1, 2, 0])'
  },
  {
    name: 'comparisonModel: a removal lands each display index as if the new order were identity (docs/tuple-matching.md: rearrangement-survives-removal)',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '      return carried === null ? null : toDisplay(carried, order);',
    replace: '      return carried === null ? null : asDisplay(carried);',
    killedBy: 'removal arrangement test (display remap [0, null, 1, 2, null], not [1, null, 2, 0, null])'
  },
  {
    name: 'comparisonModel: an insert resets the arrangement to identity',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '    order: inserted.order.map(asOriginal),',
    replace: '    order: inserted.order.map((_, i) => asOriginal(i)),',
    killedBy: 'insert arrangement test (C A D B + E at original 1 -> C A E D B)'
  },
  {
    name: 'comparisonModel: an insert leaves the display index at the insertion point unshifted',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '    display: d => asDisplay(d >= displayPos ? d + 1 : d),',
    replace: '    display: d => asDisplay(d > displayPos ? d + 1 : d),',
    killedBy: 'insert display-shift test (D at display 2 moves to 3)'
  },
  {
    name: 'comparisonModel: a move remaps original-indexed votes as if they were display indices',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '    modality: same,\n    display: d => asDisplay(movedIndex(d, from, to)),',
    replace: '    modality: o => asOriginal(movedIndex(o, from, to)),\n    display: d => asDisplay(movedIndex(d, from, to)),',
    killedBy: 'move test (votes stay [[0, 3], [2, 1], [1, 0]] in original space)'
  },
  {
    name: 'comparisonModel: a move leaves the selection behind its column',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '    display: d => asDisplay(movedIndex(d, from, to)),',
    replace: '    display: same,',
    killedBy: 'move selection test (0 -> 2 maps displays to [2, 0, 1, 3])'
  },
  {
    name: 'comparisonModel: a tuple insert leaves the row at the insertion point (and its vote) unshifted',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '  const tupleMap = (t: TupleIndex) => asTuple(t >= at ? t + 1 : t);',
    replace: '  const tupleMap = (t: TupleIndex) => asTuple(t > at ? t + 1 : t);',
    killedBy: 'tuple-added test (the vote on t1 moves to row 2)'
  },
  {
    name: 'comparisonModel: a tuple removal leaves later rows (and their votes) unshifted',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '  const tupleMap = (t: TupleIndex) => (t === at ? null : asTuple(t > at ? t - 1 : t));',
    replace: '  const tupleMap = (t: TupleIndex) => (t === at ? null : asTuple(t));',
    killedBy: 'tuple-removed test (the vote on t2 moves to row 1)'
  },
  {
    name: 'comparisonModel: an insert leaves original indices at the wire index unshifted (docs/file-watching.md: reindex-in-lockstep)',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '    modality: o => asOriginal(o >= w ? o + 1 : o),',
    replace: '    modality: o => asOriginal(o > w ? o + 1 : o),',
    killedBy: 'insert remap test (original 1 moves to 2; hidden [3, 0] -> [4, 0])'
  },
  {
    name: 'comparisonModel: the hidden set is not carried through the remap (docs/file-watching.md: reindex-in-lockstep)',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '    if (o2 !== null) hidden.add(o2);',
    replace: '    if (o2 !== null) hidden.add(o);',
    killedBy: 'insert and removal tests (hidden [3, 0] -> [4, 0] on insert, -> [2] on removal)'
  },
  {
    name: 'comparisonModel: a removal drops the column but shifts no later index (docs/file-watching.md: reindex-in-lockstep)',
    file: 'src/webview/comparisonModel.ts',
    suite: 'test/unit/comparisonModel.test.ts',
    find: '    const shifted = shiftIndexAfterRemoval(o, removed);',
    replace: '    const shifted = o === removed ? null : o;',
    killedBy: 'removal tests (originals [null, 0, 1, 2]; votes [[0, 2], [2, 0]])'
  },
  {
    name: 'modalityVisibility: insert anchor broken (new modality always lands first)',
    file: 'src/webview/modalityVisibility.ts',
    suite: 'test/unit/modalityVisibility.test.ts',
    find: 'const anchor = w > 0 ? shifted.indexOf(w - 1) + 1 : Math.max(0, shifted.indexOf(w + 1));',
    replace: 'const anchor = 0;',
    killedBy: 'rearrangement test (new column lands beside its original predecessor)'
  },
  {
    name: 'modalityVisibility: tiny-tile vote guard inverted (tiles below the vote threshold vote again)',
    file: 'src/webview/modalityVisibility.ts',
    suite: 'test/unit/modalityVisibility.test.ts',
    find: 'return tileSize >= 3 * WINNER_CIRCLE_PX;',
    replace: 'return true;',
    killedBy: 'mouse-vote guard test (below 3x must not be votable)'
  },
  {
    name: 'modalityVisibility: hidden pills no longer skipped by cycling',
    file: 'src/webview/modalityVisibility.ts',
    suite: 'test/unit/modalityVisibility.test.ts',
    find: 'if (!hidden[i]) return i;',
    replace: 'return i;',
    killedBy: 'Test 2/3 (hidden neighbours are skipped)'
  },
  {
    name: 'watcher: sorted row insertion degraded to append',
    file: 'src/watcherLogic.ts',
    suite: 'test/unit/watcherLogic.test.ts',
    find: 'if (naturalCompare(name, existingNames[i]) < 0) return i;',
    replace: 'if (false) return i;',
    killedBy: 'Test 18/19 (crop row lands after its parent, natural-ordered)'
  },

  // ── Session files: the suite imports the real source ──
  {
    name: 'sessionFile: duplicate-label rejection removed',
    file: 'src/sessionFile.ts',
    suite: 'test/unit/sessionFile.test.ts',
    find: 'if (new Set(labels).size !== labels.length) {',
    replace: 'if (false) {',
    killedBy: 'Test 6 (duplicate labels must throw "unique" — a modality name is the downstream join key)'
  },
  {
    name: 'sessionFile: relative paths resolved against cwd instead of the session dir',
    file: 'src/sessionFile.ts',
    suite: 'test/unit/sessionFile.test.ts',
    find: 'const paths = rawPaths.map((p) => path.resolve(baseDir, p));',
    replace: 'const paths = rawPaths.map((p) => path.resolve(p));',
    killedBy: 'Test 2 (relative paths resolve against the session file dir, not cwd)'
  },
  {
    name: 'sessionFile: future-version gate removed (v2 file half-opened)',
    file: 'src/sessionFile.ts',
    suite: 'test/unit/sessionFile.test.ts',
    find: 'if ((version as number) > CURRENT_SESSION_VERSION) {',
    replace: 'if (false) {',
    killedBy: 'version-gate test (a future version must be rejected, not half-opened)'
  },
  {
    name: 'wireFormat: payload normalization removed (Buffer reaches the wire)',
    file: 'src/wireFormat.ts',
    suite: 'test/unit/wireFormat.test.ts',
    find: '  return new Uint8Array(bytes);',
    replace: '  return bytes;',
    killedBy: 'Tests 1-2 (Buffer converted; view copied tight)'
  },
  {
    name: 'sessionFile: save-as escape check removed (".." paths written)',
    file: 'src/sessionFile.ts',
    suite: 'test/unit/sessionFile.test.ts',
    find: "const escapes = rels.some((r) => r.startsWith('..') || path.isAbsolute(r));",
    replace: 'const escapes = false;',
    killedBy: 'serializeSessionFile test (an escaping path must force all-absolute)'
  },

  // ── Shared pure modules (extension + standalone): the suites import the real source ──
  {
    name: 'resultsFile: header line changed (on-disk results.txt format drift)',
    file: 'src/resultsFile.ts',
    suite: 'test/unit/resultsFile.test.ts',
    find: "'# ImageCompare Results',",
    replace: "'## ImageCompare Results',",
    killedBy: 'byte-pinned header test (the expected serialized bytes are committed literals)'
  },
  {
    name: 'cropPlan: max-across-modality-dirs numbering degraded to min',
    file: 'src/cropPlan.ts',
    suite: 'test/unit/cropPlan.test.ts',
    find: 'const cropNum = Math.max(...cropNums);',
    replace: 'const cropNum = Math.min(...cropNums);',
    killedBy: 'partial-crop test (a dir already at _crop03 must force _crop04 everywhere, or the lower number overwrites)'
  },
  {
    name: 'pptxDeck: voted crop no longer paired with its parent',
    file: 'src/pptxDeck.ts',
    suite: 'test/unit/pptxDeck.test.ts',
    find: 'const parentIdx = findParentTuple(tuple.name);',
    replace: 'const parentIdx = -1;',
    killedBy: 'pairing test (a voted crop slide must carry the parent callout image)'
  },
  {
    name: 'initPayload: missing-slot placeholder corrupted (dense tuples must use empty name)',
    file: 'src/initPayload.ts',
    suite: 'test/unit/initPayload.test.ts',
    find: "name: img?.name || '',",
    replace: "name: img?.name || 'placeholder',",
    killedBy: 'dense-tuple placeholder test (a missing slot is an empty name, which the webview renders as absent)'
  },
  {
    name: 'initPayload: version dropped from the init message',
    file: 'src/initPayload.ts',
    suite: 'test/unit/initPayload.test.ts',
    find: 'version: args.version,',
    replace: "version: '',",
    killedBy: 'version pass-through test (the help modal footer shows exactly what the product supplied)'
  },
  {
    name: 'thumbnailPlan: scanline order reversed (items prepended instead of appended)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/thumbnailPlan.test.ts',
    find: 'if (image) items.push({ tupleIndex, modalityIndex, image });',
    replace: 'if (image) items.unshift({ tupleIndex, modalityIndex, image });',
    killedBy: 'scanline-order test (items must run tuple-major, modality-minor, top-to-bottom)'
  },

  // ── Thumbnail sweep: centre-out dispatch, coverage under re-centring, the chunk bound ──
  {
    name: 'sweep: a moved centre never re-aims the cursor (the sweep finishes the old order first)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepCentre.test.ts',
    find: '    if (this.walk === undefined || !sameAim(aim, this.aim)) {',
    replace: '    if (this.walk === undefined) {',
    killedBy: 're-aim tests (a jump mid-walk must serve the new row next, not the old walk\'s next step)'
  },
  {
    name: 'sweep: the centre is used unnormalized (a NaN or fractional centre aims at no row at all)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepCentre.test.ts',
    find: '    const wanted = Number.isFinite(aim.tuple) ? Math.trunc(aim.tuple) : 0;',
    replace: '    const wanted = aim.tuple;',
    killedBy: 'seeded fuzz (NaN, +-Infinity and fractional centres must still hand out every slot)'
  },
  {
    name: 'sweep: the column arm\'s forward-first tie inverted (the row above the centre is swept before the row below)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepCentre.test.ts',
    find: '        for (const tuple of [t0 + k, t0 - k]) if (tuple >= 0 && tuple < rows) yield { tuple, modality: focus };',
    replace: '        for (const tuple of [t0 - k, t0 + k]) if (tuple >= 0 && tuple < rows) yield { tuple, modality: focus };',
    killedBy: 'centre-out order test (the row below the centre precedes the row above it at equal distance)'
  },
  {
    name: 'sweep: slot peeked instead of consumed (a slot can be dispatched twice, and the tail never)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepCentre.test.ts',
    find: '      this.grid[step.value.tuple][step.value.modality] = undefined;',
    replace: '      /* mutated: the cell keeps its slot */',
    killedBy: 'exactly-once tests (every planned slot handed out and delivered exactly one time)'
  },
  {
    name: 'sweep: the cross\'s column arm only goes forward (the row above the centre waits for the remainder)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepCentre.test.ts',
    find: '        for (const tuple of [t0 + k, t0 - k]) if (tuple >= 0 && tuple < rows) yield { tuple, modality: focus };',
    replace: '        for (const tuple of [t0 + k]) if (tuple >= 0 && tuple < rows) yield { tuple, modality: focus };',
    killedBy: 'centre-out order test (the cross reaches the row above the centre before the row two below it)'
  },
  {
    name: 'sweep: dispatch bound removed (the whole grid is handed to the pool again)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepCentre.test.ts',
    find: '    while (outstanding < chunk) {',
    replace: '    while (cursor.remaining > 0) {',
    killedBy: 'bounded-dispatch tests (at most `chunk` slots outstanding, refilled per settle)'
  },
  {
    name: 'sweep: a re-aim leaves the queued dispatches alone (the 28-deep old-centre lag is back)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepCentre.test.ts',
    find: '      if (outstanding > 0) io.dropQueued?.();',
    replace: '        /* mutated: the queue is never dropped on re-aim */',
    killedBy: 'cancel-on-re-aim test (the new centre must be served after one running batch, not 28 tiles later)'
  },
  {
    name: 'sweep: the early stop removed (a closed panel is swept to completion again)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepAbandon.test.ts',
    find: '    if (abandoned()) return;',
    replace: '    /* mutated: a dead host keeps being read for */',
    killedBy: 'abandon tests (no thumbnail read may START after the host is gone)'
  },
  {
    name: 'sweep: an abandoned sweep has no exit (the promise hangs and the wire claim with it)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepAbandon.test.ts',
    find: '    if (outstanding === 0 && (cursor.remaining === 0 || abandoned())) resolveSweep();',
    replace: '    if (outstanding === 0 && cursor.remaining === 0) resolveSweep();',
    killedBy: 'abandon tests (the sweep promise must resolve with slots still in the cursor)'
  },
  {
    name: 'sweep: the centre re-read per dispatch (one pass no longer aims at one centre)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepAim.test.ts',
    find: '      const item = cursor.next(aim);',
    replace: '      aim = readAim(centre);\n      if (!sameAim(aim, aimed)) { aimed = aim; if (outstanding > 0) io.dropQueued?.(); }\n      const item = cursor.next(aim);',
    killedBy: 'first-chunk band test (a chunk dispatched as one centre-out band, on one centre read)'
  },
  {
    name: 'sweep: a requeue takes a fresh centre reading (the drop\'s own fallout re-triggers the drop)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepAim.test.ts',
    find: '      pump(requeued && aimed !== undefined ? aimed : readAim(centre));',
    replace: '      pump(readAim(centre));',
    killedBy: 'livelock test (a centre that moves on every read must not stall the pump in a microtask cascade)'
  },
  {
    name: 'workPool: the group rotation removed (the first tab drains its chunk before the second reads)',
    file: 'src/workPool.ts',
    suite: 'test/unit/poolFairness.test.ts',
    find: '    const group = groups[(at + 1) % groups.length];',
    replace: '    const group = groups[0];',
    killedBy: 'two-tab tests (the second sweep must get a bulk slot in the first batch, not after 28 reads)'
  },
  {
    name: 'workPool: LIFO inside a group (the sweep\'s centre-out submit order is undone)',
    file: 'src/workPool.ts',
    suite: 'test/unit/poolFairness.test.ts',
    find: '    const item = fifo.shift()!;',
    replace: '    const item = fifo.pop()!;',
    killedBy: 'FIFO-within-a-group test (submit order is untouched inside a bucket, grouped or not)'
  },
  {
    name: 'sweep: the hidden-panel pause removed (a tab nobody is watching keeps half of every batch)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepHiddenPanel.test.ts',
    find: '    if (paused()) {',
    replace: '    if (false) {',
    killedBy: 'pause tests (a hidden panel dispatches nothing and the tab in focus gets every bulk slot)'
  },
  {
    name: 'sweep: a pause keeps its queued dispatches (the hidden tab drains its whole chunk first)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepHiddenPanel.test.ts',
    find: '      if (outstanding > 0 && !pauseDropped) {',
    replace: '      if (false) {',
    killedBy: 'pause tests (the queued dispatches go back to the cursor within one running batch)'
  },
  {
    name: 'sweep: the start exit fires for a paused host (a panel opened hidden ends with a blank grid)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepHiddenPanel.test.ts',
    find: '  if (outstanding === 0 && (abandoned() || !paused())) resolveSweep();',
    replace: '  if (outstanding === 0) resolveSweep();',
    killedBy: 'paused-at-start test (the sweep waits for the repump instead of resolving the grid away)'
  },
  {
    name: 'sweep: the host\'s repump does nothing (a paused sweep never ends, claim and plan with it)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepHiddenPanel.test.ts',
    find: '  options.onRepump?.(() => {\n    pump(readAim(centre));\n    if (outstanding === 0 && (abandoned() || cursor.remaining === 0)) resolveSweep();\n  });',
    replace: '  options.onRepump?.(() => { /* mutated: the host cannot re-enter the pump */ });',
    killedBy: 'resume tests (a paused sweep resumes on re-show and ends on dispose, both inside the deadline)'
  },
  {
    name: 'sweep: the repump\'s abandoned exit dropped (disposing a hidden panel hangs its sweep)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepHiddenPanel.test.ts',
    find: '    if (outstanding === 0 && (abandoned() || cursor.remaining === 0)) resolveSweep();',
    replace: '    if (outstanding === 0 && cursor.remaining === 0) resolveSweep();',
    killedBy: 'dispose-while-paused test (the wire claim is given back, so the sweep resolved)'
  },
  {
    name: 'provider: the sweep is never told its panel is hidden (switching away changes nothing)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/sweepHiddenPanel.test.ts',
    find: '          paused: () => !state.visible,',
    replace: '          paused: () => false,',
    killedBy: 'provider pause test (a hidden panel reads no further thumbnails)'
  },
  {
    name: 'provider: hiding never reaches the pump (the pause waits for a settle that may never come)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/sweepHiddenPanel.test.ts',
    find: '    state.sweepRepump?.();\n  }',
    replace: '    if (visible) state.sweepRepump?.();\n  }',
    killedBy: 'hide test (the queued chunk leaves the pool when the panel is hidden, not one batch later)'
  },
  {
    name: 'provider: showing a panel never resumes its sweep (the grid stays half-filled)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/sweepHiddenPanel.test.ts',
    find: '    state.sweepRepump?.();\n  }',
    replace: '    if (!visible) state.sweepRepump?.();\n  }',
    killedBy: 'resume test (every slot is delivered exactly once after the panel comes back)'
  },
  {
    name: 'provider: dispose leaves a paused sweep hanging (the wire claim outlives the panel)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/sweepHiddenPanel.test.ts',
    find: '    state.sweepRepump?.(); // a sweep paused with nothing outstanding has no settle left to end it',
    replace: '    /* mutated: a paused sweep is never told its panel is gone */',
    killedBy: 'dispose-while-hidden test (the sweep resolves and endSweep gives the wire back)'
  },
  {
    name: 'provider: the sweep drops its fair-share group (two tabs share one FIFO again)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/sweepHiddenPanel.test.ts',
    find: '                group: state.poolKey',
    replace: '                group: undefined',
    killedBy: 'two-panel test (the second comparison gets a bulk slot in the first batch)'
  },
  {
    name: 'provider: the sweep is never told its panel is gone (the dead-panel read storm is back)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/sweepReaimCancel.test.ts',
    find: '          abandoned: () => state.disposed,',
    replace: '          abandoned: () => false,',
    killedBy: 'dispose test (a disposed panel reads not one more thumbnail)'
  },
  {
    name: 'sweep: a dropped slot is never returned to the cursor (permanently blank tiles)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepCentre.test.ts',
    find: '            cursor.putBack(item);',
    replace: '            /* mutated: the dropped slot is lost */',
    killedBy: 'exactly-once tests (every planned slot is still delivered after repeated re-aims)'
  },
  {
    name: 'sweep: a requeued slot counted as delivered (the bar overruns and the tail hangs)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepCentre.test.ts',
    find: '    if (!requeued) {',
    replace: '    if (true) {',
    killedBy: 'progress test (exactly one tick per planned item, ending at total)'
  },
  {
    name: 'sweep: putBack leaves the walk where it was (a returned slot is never revisited)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepCentre.test.ts',
    find: '    this.walk = undefined;\n  }',
    replace: '    /* mutated: no rewind */\n  }',
    killedBy: 'cursor return test (a slot returned behind the walk, on either axis, must still be handed out)'
  },
  {
    name: 'sweep: putBack rewinds only for slots outside the cross (a boundary return waits for the sweep\'s tail)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '    this.walk = undefined;\n  }',
    replace: '    if (this.aim === undefined || item.tupleIndex === Math.trunc(this.aim.tuple) || Math.abs(item.tupleIndex - Math.trunc(this.aim.tuple)) > (this.aim.radius ?? SWEEP_CROSS_RADIUS)) this.walk = undefined;\n  }',
    killedBy: 'radius-boundary return test (a slot returned at the cross\'s own boundary comes back through the cross, not at the tail) — same-row returns still rewind, so only that test discriminates'
  },
  {
    name: 'sweep: putBack rewinds the row axis only (a slot returned across the columns waits for the end of the sweep)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '    this.walk = undefined;\n  }',
    replace: '    if (this.aim !== undefined && item.tupleIndex !== Math.trunc(this.aim.tuple)) this.walk = undefined;\n  }',
    killedBy: '2-D return test (a slot returned from the aimed row, behind the walk, comes back at the head of what is left)'
  },
  {
    name: 'sweep: the cross drains its row arm before the column arm (row-major order again)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '      rowTurn = !rowTurn;',
    replace: '      rowTurn = true;',
    killedBy: 'interleave test (the two arms advance one slot each; the adjacent row must not wait for the whole strip)'
  },
  {
    name: 'sweep: the cross starts with the column arm (the tile beside the one on screen waits a turn)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '    let rowTurn = true;',
    replace: '    let rowTurn = false;',
    killedBy: 'cross-order tests (the focused row\'s next column leads the neighbouring row)'
  },
  {
    name: 'sweep: the cross\'s column arm is unbounded again (it walks the whole grid before the rest of the viewport)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '      for (let k = 1; k <= reach; k++) {',
    replace: '      for (let k = 1; k < rows; k++) {',
    killedBy: 'radius test (the column arm stops one screenful out and the row-major remainder takes over)'
  },
  {
    name: 'sweep: a reported radius of 0 turns the cross off entirely (no column arm at all)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '    const reach = Math.max(1, Number.isFinite(aim.radius) ? Math.trunc(aim.radius as number) : SWEEP_CROSS_RADIUS);',
    replace: '    const reach = Number.isFinite(aim.radius) ? Math.trunc(aim.radius as number) : SWEEP_CROSS_RADIUS;',
    killedBy: 'zero-radius test (a collapsed carousel still gets one row of cross, never none)'
  },
  {
    name: 'sweep: the remainder is scanline, not centre-out (the row above the centre waits for the whole grid)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '      for (const tuple of k === 0 ? [t0] : [t0 + k, t0 - k]) {',
    replace: '      for (const tuple of k === 0 ? [t0] : [t0 - k, t0 + k]) {',
    killedBy: 'radius test (after the cross, the row BELOW the centre is filled before the row above it)'
  },
  {
    name: 'sweep: the remainder ignores the column ranking (hidden and rearranged columns lead their rows)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '        for (const modality of columns) yield { tuple, modality };',
    replace: '        for (let modality = 0; modality < columns.length; modality++) yield { tuple, modality };',
    killedBy: 'cross-then-row-major order test (each remaining row is filled in the same column rank order the cross used)'
  },
  {
    name: 'policy: the reported screenful is dropped (the sweep\'s cross falls back to the constant)',
    file: 'src/sweepAimPolicy.ts',
    suite: 'test/unit/sweepProviderCentre.test.ts',
    find: 'hidden: report.hiddenModalities, radius: report.visibleRows };',
    replace: 'hidden: report.hiddenModalities, radius: undefined };',
    killedBy: 'reported-screenful test (a one-row carousel bounds the cross at one row)'
  },
  {
    name: 'sweep: column ranks ignore the display order (a rearranged strip sweeps the wrong neighbour)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '    const order = aim.modalityOrder !== undefined && aim.modalityOrder.length > 0 ? [...aim.modalityOrder] : [];',
    replace: '    const order: number[] = [];',
    killedBy: 'display-distance test (column distance is measured over the strip as shown, not over original indices)'
  },
  {
    name: 'sweep: hidden columns rank like visible ones (a hidden pill takes the front of the sweep)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '      .sort((a, b) => (steps.has(a.d) ? 0 : 1) - (steps.has(b.d) ? 0 : 1) || distance(a.d) - distance(b.d) || b.d - a.d)',
    replace: '      .sort((a, b) => distance(a.d) - distance(b.d) || b.d - a.d)',
    killedBy: 'hidden-column test (hidden columns are swept after every visible one, and still swept)'
  },
  {
    name: 'sweep: a hidden focused column is ranked last (the column the user is on is swept last)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '    for (let d = 0; d < order.length; d++) if (d === here || !hidden.has(order[d])) steps.set(d, steps.size);',
    replace: '    for (let d = 0; d < order.length; d++) if (!hidden.has(order[d])) steps.set(d, steps.size);',
    killedBy: 'hidden-focus test (a click or digit jump lands on a hidden column, so it keeps the head of the order)'
  },
  {
    name: 'sweep: the radius is left unnormalized (a NaN report re-aims on every read)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '  const radius = raw.radius !== undefined && Number.isFinite(raw.radius) ? Math.trunc(raw.radius) : undefined;',
    replace: '  const radius = raw.radius;',
    killedBy: 'non-finite radius test (an aim carrying NaN must still equal itself, so nothing is dropped)'
  },
  {
    name: 'sweep: aims compare by identity (a host that rebuilds its aim object drops the queue every pass)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/sweepGrid.test.ts',
    find: '  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((v, i) => v === b[i]));',
    replace: '  a === b;',
    killedBy: 'fresh-object test (an equal aim built per read is not a re-aim, so nothing is dropped)'
  },
  {
    name: 'sweep aim: the strip is dropped from the aim (both products go back to a row aim)',
    file: 'src/sweepAimPolicy.ts',
    suite: 'test/unit/sweepProviderCentre.test.ts',
    find: '    return { tuple: this.settled, ...this.strip };',
    replace: '    return { tuple: this.settled };',
    killedBy: 'provider column test (the sweep starts at the modality the webview reported, not at the first one)'
  },
  {
    name: 'sweep aim: the reported display position is passed on as an original modality index',
    file: 'src/sweepAimPolicy.ts',
    suite: 'test/unit/sweepProviderCentre.test.ts',
    find: '    const modality = report.modalityOrder[report.currentDisplayIndex];',
    replace: '    const modality = report.currentDisplayIndex;',
    killedBy: 'provider column test (a rearranged strip must be un-permuted before the sweep sees it)'
  },
  {
    name: 'provider: the re-aim drop takes the whole panel key (export and poll work cancelled with it)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/sweepReaimCancel.test.ts',
    find: '          dropQueued: () => this.pool.cancel(sweepPoolKey(state))',
    replace: '          dropQueued: () => this.pool.cancel(state.poolKey)',
    killedBy: 'key-scope test (a queued poll task on poolKey survives a re-aim)'
  },
  {
    name: 'provider: the disposed/live cancellation discriminator inverted (a live panel loses every dropped slot)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/sweepReaimCancel.test.ts',
    find: '                if (error instanceof TaskCancelled) return state.disposed ? null : SWEEP_REQUEUE;',
    replace: '                if (error instanceof TaskCancelled) return state.disposed ? SWEEP_REQUEUE : null;',
    killedBy: 're-aim test (every one of the 60 slots is still delivered after the jump dropped 28)'
  },
  {
    name: 'provider: sweep given no centre (thumbnails fill top-to-bottom wherever the user is)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/sweepProviderCentre.test.ts',
    find: '          centre: () => state.sweepAim.aim(),',
    replace: '          centre: () => ({ tuple: 0 }),',
    killedBy: 'provider order test (the sweep starts at the row the panel opened on)'
  },
  {
    name: 'provider: centre snapshotted at sweep start (a mid-sweep navigation never re-aims)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/sweepCentreDwell.test.ts',
    find: '          centre: () => state.sweepAim.aim(),',
    replace: '          centre: (pinned => () => pinned)(state.sweepAim.aim()),',
    killedBy: 'dwell test (the sweep re-aims at the settled row)'
  },
  {
    name: 'sweep aim: the centre follows the raw keystroke (a held key re-aims on every completed thumbnail)',
    file: 'src/sweepAimPolicy.ts',
    suite: 'test/unit/sweepCentreDwell.test.ts',
    find: `    this.dwell = this.timers.setTimer(() => {
      this.dwell = undefined;
      this.settled = this.tuple;
    }, AIM_DWELL_MS);`,
    replace: '    this.settled = this.tuple;',
    killedBy: 'dwell test (a burst of setCurrentTuple must re-aim the sweep once, after the burst ends)'
  },
  {
    name: 'sweep aim: the dwell is leading-edge (the first keystroke of a held key re-aims)',
    file: 'src/sweepAimPolicy.ts',
    suite: 'test/unit/sweepCentreDwell.test.ts',
    find: '    if (this.dwell !== undefined) this.timers.clearTimer(this.dwell);\n    this.dwell = this.timers.setTimer(',
    replace: '    if (this.dwell !== undefined) return;\n    this.dwell = this.timers.setTimer(',
    killedBy: 'dwell test (the burst must reset the dwell, not ride the first keystroke\'s timer)'
  },
  {
    name: 'sweep aim: an unreadable strip report is taken as an aim (a column nobody is on takes the sweep)',
    file: 'src/sweepAimPolicy.ts',
    suite: 'test/unit/sweepAimPolicy.test.ts',
    find: '    if (modality === undefined) return;\n',
    replace: '',
    killedBy: 'policy strip test (a display position naming no column must leave the aim as it was)'
  },
  {
    name: 'sweep aim: the sweep opens at row 0 whatever its host reports (the prime is dropped)',
    file: 'src/sweepAimPolicy.ts',
    suite: 'test/unit/sweepProviderCentre.test.ts',
    find: `  noteSweepStart(tupleIndex: number): void {
    this.tuple = tupleIndex;
    this.settled = tupleIndex;
  }`,
    replace: '  noteSweepStart(_tupleIndex: number): void {}',
    killedBy: 'provider order test (a panel opened on row 20 sweeps outward from row 20, not from row 0)'
  },
  {
    name: 'sweep aim: dispose leaves the dwell armed (it fires against a dead panel and holds the host awake)',
    file: 'src/sweepAimPolicy.ts',
    suite: 'test/unit/sweepCentreDwell.test.ts',
    find: `  dispose(): void {
    if (this.dwell !== undefined) this.timers.clearTimer(this.dwell);
    this.dwell = undefined;
  }`,
    replace: '  dispose(): void {}',
    killedBy: 'dwell test (a panel disposed mid-burst leaves no timer behind)'
  },
  {
    name: 'standalone: the sweep aims at the raw tuple again (the dwell stays the extension\'s alone)',
    file: 'standalone/adapter.ts',
    suite: 'test/unit/sweepHostEquivalence.test.ts',
    find: '    centre: () => s.sweepAim.aim(),',
    replace: '    centre: () => ({ tuple: s.currentTupleIndex }),',
    killedBy: 'host-equivalence test (the same held key must produce the same trace in both products)'
  },
  {
    name: 'sweep aim: the provider drops the clicked column (its sweep keeps filling the old one)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/sweepHostEquivalence.test.ts',
    find: `      case 'setCurrentModality':
        // A picked column aims the sweep at once; \`tupleFullyLoaded\` can be a whole cold tuple away (docs/loading-architecture.md: picked-column-reports-itself).
        state.sweepAim.noteStrip(message);
        break;
`,
    replace: '',
    killedBy: 'clicked-column test (a tile clicked in another column must move the aim before the tuple loads)'
  },
  {
    name: 'sweep aim: the standalone drops the clicked column (only the extension re-aims)',
    file: 'standalone/adapter.ts',
    suite: 'test/unit/sweepHostEquivalence.test.ts',
    find: `    case 'setCurrentModality':
      // Same report, same aim: neither product may learn the picked column later than the other (docs/loading-architecture.md: picked-column-reports-itself).
      s.sweepAim.noteStrip(message);
      break;
`,
    replace: '',
    killedBy: 'clicked-column test (both hosts must answer the same click with the same column)'
  },
  {
    name: 'standalone: setCurrentTuple never reaches the aim policy (its sweep stops re-aiming at all)',
    file: 'standalone/adapter.ts',
    suite: 'test/unit/sweepHostEquivalence.test.ts',
    find: '      s.sweepAim.noteTuple(message.tupleIndex);\n',
    replace: '',
    killedBy: 'host-equivalence test (a host that stops feeding the policy diverges from the other one)'
  },
  {
    name: 'sweep aim: only the first reported strip ever counts (a later pick never re-aims)',
    file: 'src/sweepAimPolicy.ts',
    suite: 'test/unit/sweepHostEquivalence.test.ts',
    find: '    if (modality === undefined) return;',
    replace: '    if (modality === undefined || this.strip !== undefined) return;',
    killedBy: 'every-report-re-aims phase (the aim follows the LATEST report, so a key move after a click wins)'
  },
  {
    name: 'column report: a keyed column move posts at once (a held key re-aims per repeat)',
    file: 'src/webview/tupleLoadPlan.ts',
    suite: 'test/unit/tupleLoadPlan.test.ts',
    find: `    this.pending = this.timers.setTimer(() => {
      this.pending = undefined;
      this.report(displayIndex);
    }, LOAD_DEBOUNCE_MS);`,
    replace: '    this.report(displayIndex);',
    killedBy: 'held-key gate test (ten repeats inside the dwell must put nothing on the wire)'
  },
  {
    name: 'column report: the key dwell is never reset (each repeat arms its own report)',
    file: 'src/webview/tupleLoadPlan.ts',
    suite: 'test/unit/tupleLoadPlan.test.ts',
    find: `  keyed(displayIndex: number): void {
    this.cancel();`,
    replace: `  keyed(displayIndex: number): void {`,
    killedBy: 'held-key gate test (a burst is one report, at the column it ended on)'
  },
  {
    name: 'column report: a pick leaves the pending burst armed (it lands after the click)',
    file: 'src/webview/tupleLoadPlan.ts',
    suite: 'test/unit/tupleLoadPlan.test.ts',
    find: `  picked(displayIndex: number): void {
    this.cancel();`,
    replace: `  picked(displayIndex: number): void {`,
    killedBy: 'pick-cancels test (a dwell armed before a click must not aim back at the column left)'
  },
  {
    name: 'pptxDeck: nextPptxName increment dropped (suggests the max, not max+1)',
    file: 'src/pptxDeck.ts',
    suite: 'test/unit/pptxName.test.ts',
    find: 'if (match) pptxNum = Math.max(pptxNum, parseInt(match[1], 10) + 1);',
    replace: 'if (match) pptxNum = Math.max(pptxNum, parseInt(match[1], 10));',
    killedBy: 'max-existing test (comparison_05 present must suggest comparison_06, never 05 again)'
  },

  // ── Arrival planner (extension watcher arrivals + standalone crop writes) ──
  {
    name: 'arrival: taken-slot fallback removed (a looser match reuses the slot)',
    file: 'src/arrivalPlan.ts',
    suite: 'test/unit/arrivalPlan.test.ts',
    find: '  if (!bestSlotFree) {',
    replace: '  if (false) {',
    killedBy: 'Test 4 (a taken slot must produce a new tuple, never a looser match)'
  },
  {
    name: 'arrival: exact-basename boost removed (de-duplicated tuples stop re-grouping)',
    file: 'src/arrivalPlan.ts',
    suite: 'test/unit/arrivalPlan.test.ts',
    find: '        matchLen = baseFilename.length;',
    replace: '        matchLen = matchLen;',
    killedBy: 'Test 2 (an exact basename must reach the "name (2)" tuple whose name is no substring)'
  },
  {
    name: 'arrival: free-slot tie-break removed',
    file: 'src/arrivalPlan.ts',
    suite: 'test/unit/arrivalPlan.test.ts',
    find: '    } else if (matchLen === bestMatchLen && slotFree && !bestSlotFree) {',
    replace: '    } else if (false) {',
    killedBy: 'Test 3 (equal scores must prefer the tuple with the free slot)'
  },
  {
    name: 'arrival: name uniquification removed (two rows share a results key)',
    file: 'src/arrivalPlan.ts',
    suite: 'test/unit/arrivalPlan.test.ts',
    find: '  for (let n = 2; existingNames.has(uniqueName); n++) {',
    replace: '  for (let n = 2; false; n++) {',
    killedBy: 'Test 5 (a colliding name must become "name (2)")'
  },
  {
    name: 'arrival: winner keys not shifted by the insertion',
    file: 'src/arrivalPlan.ts',
    suite: 'test/unit/arrivalPlan.test.ts',
    find: '    winners.set(t >= plan.insertIndex ? t + 1 : t, m);',
    replace: '    winners.set(t, m);',
    killedBy: 'Test 9 (the winner on the row after the insert must move up)'
  },
  {
    name: 'arrival: current-tuple shift dropped (view strands on the wrong row)',
    file: 'src/arrivalPlan.ts',
    suite: 'test/unit/arrivalPlan.test.ts',
    find: '  const shiftedCurrent = currentTupleIndex >= plan.insertIndex ? currentTupleIndex + 1 : currentTupleIndex;',
    replace: '  const shiftedCurrent = currentTupleIndex;',
    killedBy: 'Test 9 (the current index at/after the insert must shift with the splice)'
  },

  // ── Removal planner (the delete-message-order canon) ──
  {
    name: 'removal: emptied-modality indices not pre-shifted for earlier splices',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/removalPlan.test.ts',
    find: '    working.splice(idx, 1);',
    replace: '    /* mutated: no working splice */',
    killedBy: 'Test 2 (after "a" is spliced, "c" must be reported at index 1, not 2)'
  },
  {
    name: 'removal: emptiness check inverted (a surviving modality gets removed)',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/removalPlan.test.ts',
    find: '    if (modalityHasFiles(remaining, modality)) continue;',
    replace: '    if (!modalityHasFiles(remaining, modality)) continue;',
    killedBy: 'Test 2 ("b" survives in t1 and must not appear among the steps)'
  },
  {
    name: 'removal: tupleDeleted posted after the refresh (canon order flipped)',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/removalPlan.test.ts',
    find: '  io.post({ type: \'tupleDeleted\', tupleIndex: asTuple(tupleIndex) });\n  io.refreshCurrentTuple(current);',
    replace: '  io.refreshCurrentTuple(current);\n  io.post({ type: \'tupleDeleted\', tupleIndex: asTuple(tupleIndex) });',
    killedBy: 'Test 4 (transcript must read tupleDeleted, then refresh)'
  },
  {
    name: 'removal: re-save after the tuple step dropped',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/removalPlan.test.ts',
    find: '  io.refreshCurrentTuple(current);\n  io.saveResults();',
    replace: '  io.refreshCurrentTuple(current);',
    killedBy: 'Test 4 (a save must follow the tuple step, not only the end of the plan)'
  },
  {
    name: 'removal: re-save after a modality step dropped',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/removalPlan.test.ts',
    find: '  io.post({ type: \'modalityRemoved\', modalityIndex: asOriginal(modalityIndex) });\n  io.saveResults();',
    replace: '  io.post({ type: \'modalityRemoved\', modalityIndex: asOriginal(modalityIndex) });',
    killedBy: 'Test 6 (each modality removal must be followed by its own save)'
  },
  {
    name: 'removal: current-index clamp dropped when the last row goes',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/removalPlan.test.ts',
    find: '  if (current >= scan.tuples.length) {\n    current = Math.max(0, scan.tuples.length - 1);\n  } else if (current > tupleIndex) {\n    current--;\n  }',
    replace: '  /* mutated: no clamp */',
    killedBy: 'Test 5 (removing the last, current row must clamp the refresh to the new last row)'
  },
  {
    name: 'removal: winner values not shifted past the removed modality',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/removalPlan.test.ts',
    find: '    if (shifted !== null) winners.set(t, shifted);',
    replace: '    if (shifted !== null) winners.set(t, m);',
    killedBy: 'Test 6 (the winner at column 2 must shift to 1 when column 1 goes)'
  },
  {
    name: 'cropPlan: relative rect divides y by the width (axes swapped)',
    file: 'src/cropPlan.ts',
    suite: 'test/unit/cropRelRect.test.ts',
    find: '    y: rect.y / srcHeight,',
    replace: '    y: rect.y / srcWidth,',
    killedBy: 'Test 1 (non-square source pins each axis to its own denominator)'
  },
  {
    name: 'resultsFile: unresolvable winner no longer dropped before writing',
    file: 'src/resultsFile.ts',
    suite: 'test/unit/winnersToNames.test.ts',
    find: '    if (modality) named.set(tupleIndex, modality);',
    replace: '    named.set(tupleIndex, modality);',
    killedBy: 'Test 2 (an out-of-range winner index must be dropped, not written as undefined)'
  },

  // ── Shared session-host orchestrators (extension + standalone glue flows) ──
  {
    name: 'thumbnailSweep: progress tick stops counting the missing slots',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/thumbnailSweep.test.ts',
    find: "    post({ type: 'thumbnailProgress', current: done + plan.missing.length, total: plan.total });",
    replace: "    post({ type: 'thumbnailProgress', current: done, total: plan.total });",
    killedBy: 'fan-out transcript test (first settle with one missing slot must tick progress:2/4, not 1/4)'
  },
  {
    name: 'thumbnailSweep: zero-item terminal tick dropped (bar hangs forever)',
    file: 'src/thumbnailPlan.ts',
    suite: 'test/unit/thumbnailSweep.test.ts',
    find: "  if (plan.items.length === 0) {\n    post({ type: 'thumbnailProgress', current: plan.total, total: plan.total });\n    return Promise.resolve();\n  }",
    replace: '  if (plan.items.length === 0) {\n    return Promise.resolve();\n  }',
    killedBy: 'zero-items test (all-missing plan must still end with the terminal progress tick)'
  },
  {
    name: 'resultsFile: empty-winner delete branch removed (empty stub written instead)',
    file: 'src/resultsFile.ts',
    suite: 'test/unit/persistResults.test.ts',
    find: '  if (winners.size === 0) {\n    try {\n      await io.deleteFile();',
    replace: '  if (false) {\n    try {\n      await io.deleteFile();',
    killedBy: 'empty-winners test (no votes must delete the file, never write a stub)'
  },
  {
    name: 'removalPlan: per-file deletion loop dropped from the delete flow',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/deleteFlow.test.ts',
    find: '  for (const img of tuple.images) {\n    try {\n      await io.deleteFile(img);',
    replace: '  for (const img of []) {\n    try {\n      await io.deleteFile(img);',
    killedBy: 'flow transcript test (every rm:<file> entry must precede the removal steps)'
  },
  {
    name: 'removalPlan: delete flow plans from the stale caller index, not the live one',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/deleteFlow.test.ts',
    find: '  const liveIndex = scan.tuples.indexOf(tuple);',
    replace: '  const liveIndex = tupleIndex;',
    killedBy: 'live-index test (a row removed during the deletion awaits must shift the planned index)'
  },
  {
    name: 'cropFlow: per-file arrivals dropped before cropComplete',
    file: 'src/cropFlow.ts',
    suite: 'test/unit/cropFlow.test.ts',
    find: '  for (const s of saved) await io.arriveFile(s);',
    replace: '  /* mutated: no arrivals */',
    killedBy: 'canon transcript test (every arrive:<path> must precede the cropComplete post)'
  },
  {
    name: 'cropFlow: cancelled batch still answers (silence gate weakened)',
    file: 'src/cropFlow.ts',
    suite: 'test/unit/cropFlow.test.ts',
    find: '  if (io.isAborted?.() || cancelled > 0) return;',
    replace: '  if (io.isAborted?.()) return;',
    killedBy: 'cancellation test (a cancelled work unit must silence arrivals and both terminal posts)'
  },
  {
    name: 'cropFlow: shared tEXt injection dropped (crop ships without its metadata)',
    file: 'src/cropFlow.ts',
    suite: 'test/unit/cropFlow.test.ts',
    find: '          const withMeta = pngInjectText(Buffer.isBuffer(png) ? png : Buffer.from(png), CROP_RECT_KEYWORD, cropMeta);',
    replace: '          const withMeta = Buffer.isBuffer(png) ? png : Buffer.from(png);',
    killedBy: 'tEXt round-trip test (written bytes must read back the six-integer crop meta)'
  },
  {
    name: 'shim: browser Buffer loses isBuffer (the standalone crop regression)',
    file: 'standalone/shims/buffer.ts',
    suite: 'test/unit/shimParity.test.ts',
    find: 'BufferShim.isBuffer = ((v: unknown) => v instanceof MiniBuffer) as unknown as typeof BufferShim.isBuffer;',
    replace: '/* mutated: no isBuffer */',
    killedBy: 'shim-parity suite (the shared crop flow, run on the real shim, must not answer cropError)'
  },
  {
    name: 'shim: isBuffer answers true for plain Uint8Array (raw canvas bytes reach pngText unwrapped)',
    file: 'standalone/shims/buffer.ts',
    suite: 'test/unit/shimParity.test.ts',
    find: '((v: unknown) => v instanceof MiniBuffer)',
    replace: '((v: unknown) => v instanceof Uint8Array)',
    killedBy: 'shim-parity suite (plain bytes must be wrapped, or pngInjectText has no readUInt32BE to call)'
  },
  {
    name: 'exportDeck: comparison_NN numbering stage bypassed (fixed name saved)',
    file: 'src/pptxDeck.ts',
    suite: 'test/unit/exportDeck.test.ts',
    find: '    const name = nextPptxName(await io.listExistingNames());',
    replace: "    const name = (await io.listExistingNames(), 'comparison_01.pptx');",
    killedBy: 'canon sequence test (comparison_05 present must save comparison_06)'
  },
  {
    name: 'exportDeck: error answer dropped (a throw bricks the busy button)',
    file: 'src/pptxDeck.ts',
    suite: 'test/unit/exportDeck.test.ts',
    find: "    io.post({ type: 'pptxError', error: errorMsg });",
    replace: '    /* mutated: no error answer */',
    killedBy: 'throw-at-each-stage test (exactly one pptxError per failing request)'
  },
  {
    name: 'exportDeck: cancellation gate removed (a gone panel still answers)',
    file: 'src/pptxDeck.ts',
    suite: 'test/unit/exportDeck.test.ts',
    find: '    if (io.isCancelled?.(err)) return;',
    replace: '    if (false) return;',
    killedBy: 'cancellation test (a cancelled save must post neither answer)'
  },
  {
    name: 'imageServe: passthrough branch removed (original bytes never served)',
    file: 'src/imageServe.ts',
    suite: 'test/unit/imageServe.test.ts',
    find: '      if (mime) {\n        const dims = await io.probePassthrough(raw.bytes, raw.ext);',
    replace: '      if (false) {\n        const dims = await io.probePassthrough(raw.bytes, raw.ext);',
    killedBy: 'passthrough test (.png must probe dims and never call convert)'
  },
  {
    name: 'imageServe: payload normalization dropped (Buffer reaches the reply)',
    file: 'src/imageServe.ts',
    suite: 'test/unit/imageServe.test.ts',
    find: "        reply = { kind: 'image', bytes: normalizeImageBytes(raw.bytes), mime, width: dims.width, height: dims.height };",
    replace: "        reply = { kind: 'image', bytes: raw.bytes, mime, width: dims.width, height: dims.height };",
    killedBy: 'passthrough test (a Buffer input must come back as a plain tight Uint8Array)'
  },

  // ── Poll planning: the suite imports the real pollPlan.ts ──
  {
    name: 'pollPlan: barren sweep budget dropped (a pinned mtime skips forever)',
    file: 'src/pollPlan.ts',
    suite: 'test/unit/pollPlan.test.ts',
    find: '    if (memo && memo.mtime === mtime && memo.sweeps < recheckSweeps) {',
    replace: '    if (memo && memo.mtime === mtime) {',
    killedBy: 'never-advancing-mtime test (after the budget is spent the dir must be re-listed)'
  },
  {
    name: 'pollPlan: barren-memo mtime comparison dropped (an advanced mtime no longer re-lists)',
    file: 'src/pollPlan.ts',
    suite: 'test/unit/pollPlan.test.ts',
    find: '    if (memo && memo.mtime === mtime && memo.sweeps < recheckSweeps) {',
    replace: '    if (memo && memo.sweeps < recheckSweeps) {',
    killedBy: 'advanced-mtime test (a changed directory mtime must force a re-listing)'
  },
  {
    name: 'pollPlan: missing fingerprint misread as a change',
    file: 'src/pollPlan.ts',
    suite: 'test/unit/pollPlan.test.ts',
    find: '    const mtimeChanged = before.mtime !== undefined && entry.mtime !== undefined && before.mtime !== entry.mtime;',
    replace: '    const mtimeChanged = before.mtime !== entry.mtime;',
    killedBy: 'lazy-fingerprint test (a side missing its fingerprint must never report changed)'
  },
  {
    name: 'pollPlan: name-set removal diff dropped (deletions vanish from the poll)',
    file: 'src/pollPlan.ts',
    suite: 'test/unit/pollPlan.test.ts',
    find: '  const removed = prev.filter(e => !nextNames.has(e.name)).map(e => e.name);',
    replace: '  const removed = [];',
    killedBy: 'name-set diff test (a name in prev but not next must be reported removed)'
  },
  {
    name: 'pollPlan: an unlistable dir yields no candidates (a vanished column stops being noticed)',
    file: 'src/pollPlan.ts',
    suite: 'test/unit/pollPlan.test.ts',
    find: '  if (!listed) return { added: [], candidates: [...known] };',
    replace: '  if (!listed) return { added: [], candidates: [] };',
    killedBy: 'unlistable-dir test (every tracked name must fall back to its own check)'
  },
  {
    name: 'pollPlan: an unlistable dir yields no candidates — through the real sweep',
    file: 'src/pollPlan.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '  if (!listed) return { added: [], candidates: [...known] };',
    replace: '  if (!listed) return { added: [], candidates: [] };',
    killedBy: 'deleted-modality-dir test (a directory that cannot be listed must still report its files gone)'
  },
  {
    name: 'pollPlan: not-a-file listing entries treated as present (a dangling symlink stops being a deletion)',
    file: 'src/pollPlan.ts',
    suite: 'test/unit/pollPlan.test.ts',
    find: '  const files = listed.filter(e => e.isFile).map(e => ({ name: e.name }));',
    replace: '  const files = listed.map(e => ({ name: e.name }));',
    killedBy: 'not-a-file test (a listed non-file name must stay a deletion candidate)'
  },
  {
    name: 'pollPlan: not-a-file listing entries treated as present — through the real sweep',
    file: 'src/pollPlan.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '  const files = listed.filter(e => e.isFile).map(e => ({ name: e.name }));',
    replace: '  const files = listed.map(e => ({ name: e.name }));',
    killedBy: 'dangling-symlink test (a link whose target went must still be reported gone)'
  },
  {
    name: 'provider: sweep checks every tracked file again (the 7407-task-per-cycle flood)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '      const checks = [...candidates, ...strays].map(uri =>',
    replace: '      const checks = [...[...knownByDir.values()].flatMap(k => [...k.values()]), ...strays].map(uri =>',
    killedBy: 'cycle-cost test (a quiet cycle must submit one pooled task per directory, not per file)'
  },
  {
    name: 'provider: listing-derived candidates dropped (deletions never reach the re-verify)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '      const candidates = (await Promise.all(dirChecks)).flat();',
    replace: '      const candidates: vscode.Uri[] = (await Promise.all(dirChecks)) && [];',
    killedBy: 'real-deletion test (a file that went must still be reported by the sweep)'
  },
  {
    name: 'provider: files under no listed dir lose their own check',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '      const checks = [...candidates, ...strays].map(uri =>',
    replace: '      const checks = [...candidates].map(uri =>',
    killedBy: 'unwatched-dir test (a tracked file no listing covers must keep its per-file check)'
  },
  {
    name: "provider: sweep's existence check stops at the link (a dangling symlink reads present on Windows)",
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '              await fs.promises.stat(uri.fsPath);\n              return;',
    replace: '              await fs.promises.access(uri.fsPath);\n              return;',
    killedBy: 'dangling-symlink-with-a-lying-probe test (the check must resolve the target, not the name)'
  },
  {
    name: "provider: sweep's RE-verification stops at the link (the deletion is dropped at the second probe)",
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '              await fs.promises.stat(uri.fsPath); // the same probe, for the same reason',
    replace: '              await fs.promises.access(uri.fsPath); // the same probe, for the same reason',
    killedBy: 'dangling-symlink-with-a-lying-probe test (both probes must resolve the target)'
  },
  {
    name: 'provider: fs.watch delete backup stops at the link (a vanished file is routed to the arrival path)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/crossPlatform.test.ts',
    find: '            fs.promises.stat(filePath).then(',
    replace: '            fs.promises.access(filePath).then(',
    killedBy: 'dangling-link backup test (the appeared-or-vanished probe must resolve the target)'
  },
  {
    name: 'provider: fs.watch handed the URI path (the delete backup never armed on Windows)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/crossPlatform.test.ts',
    find: '      const fsWatcher = fs.watch(fsDir, (eventType, filename) => {',
    replace: '      const fsWatcher = fs.watch(dir, (eventType, filename) => {',
    killedBy: 'Windows-watched-dir test (node must be handed a drive-rooted path, not /C:/...)'
  },
  {
    name: 'provider: fs.watch delete rebuilds its URI from the filesystem path (drive-letter case flips)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/crossPlatform.test.ts',
    find: '                const fileUri = vscode.Uri.file(`${dir}/${filename}`);',
    replace: '                const fileUri = vscode.Uri.file(filePath);',
    killedBy: 'reported-delete test (the URI must equal the tracked one, drive-letter case included)'
  },
  {
    name: 'provider: sweep groups tracked files by filesystem path (every file becomes a stray on Windows)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/crossPlatform.test.ts',
    find: '          const cut = img.uri.path.lastIndexOf(\'/\');',
    replace: '          const cut = img.uri.fsPath.lastIndexOf(\'/\');',
    killedBy: 'Windows sweep-grouping test (one pooled task per watched dir, not per file)'
  },
  {
    name: 'pollPlan: rename pairing guesses instead of using matchDeletedFile',
    file: 'src/pollPlan.ts',
    suite: 'test/unit/pollPlan.test.ts',
    find: '    const idx = matchDeletedFile(entries, add.dir, add.name, isMultiTuple);',
    replace: '    const idx = entries.length > 0 ? 0 : -1;',
    killedBy: 'ambiguity test (two same-dir removals must never pair with an add)'
  },
  {
    name: 'pollPlan: idle pool snapshot logged unconditionally (an idle window logs forever)',
    file: 'src/pollPlan.ts',
    suite: 'test/unit/pollNoise.test.ts',
    find: '  return busy || snapshot !== lastLogged;',
    replace: '  return true;',
    killedBy: 'idle-cycles test (three quiet cycles must leave exactly one pool line)'
  },
  {
    name: 'pollPlan: busy pool silenced when its snapshot repeats (real load stops being visible)',
    file: 'src/pollPlan.ts',
    suite: 'test/unit/pollNoise.test.ts',
    find: '  return busy || snapshot !== lastLogged;',
    replace: '  return snapshot !== lastLogged;',
    killedBy: 'busy-pool test (an occupied pool must print every cycle even unchanged)'
  },
  {
    name: 'provider: poll never records what it logged (the idle gate can never latch)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollNoise.test.ts',
    find: '        state.lastPoolSnapshot = snapshot;',
    replace: '        /* mutated: last snapshot not recorded */',
    killedBy: 'idle-cycles test (an unchanged idle snapshot must not be printed twice)'
  },

  // ── Slot-removal commit: the suite imports the real removalPlan.ts ──
  {
    name: 'commitSlotRemoval: empty-tuple branch inverted (an emptied tuple lingers as fileDeleted)',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/removalPlan.test.ts',
    find: '  if (tuple.images.length === 0) {\n    io.removeTuple(asTuple(tupleIndex));\n  } else {',
    replace: '  if (false) {\n    io.removeTuple(asTuple(tupleIndex));\n  } else {',
    killedBy: 'commit transcript test (a tuple losing its last image must removeTuple, never fileDeleted)'
  },
  {
    name: 'commitSlotRemoval: column-empty follow-up dropped (a dead column survives)',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/removalPlan.test.ts',
    find: '  if (stillIndex >= 0 && !modalityHasFiles(scan.tuples, modality)) {\n    io.removeModality(asOriginal(stillIndex));\n  }',
    replace: '  /* mutated: no column-empty follow-up */',
    killedBy: 'commit transcript test (the last file of a modality leaving must drop the column)'
  },

  // ── Delete-slot flow: the other unit Del can take (docs/session-files.md: mode-behaviour-is-a-table) ──
  {
    name: 'deleteSlotFlow: commits at the passed indices, not the live ones (a shifted column deletes the wrong slot)',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/deleteFlow.test.ts',
    find: '  const liveTuple = scan.tuples.indexOf(tuple);\n  const liveModality = scan.modalities.indexOf(modality);',
    replace: '  const liveTuple = tupleIndex;\n  const liveModality = modalityIndex;',
    killedBy: 'slot live-index test (a column spliced during the await must not shift the commit onto a neighbour)'
  },
  {
    name: 'deleteSlotFlow: deletes the whole row instead of the one slot',
    file: 'src/removalPlan.ts',
    suite: 'test/unit/deleteFlow.test.ts',
    find: '  const image = tuple.images.find(img => img.modality === modality);\n  if (!image) return;',
    replace: '  const image = tuple.images[0];\n  if (!image) return;',
    killedBy: 'slot transcript test (the named column\'s file is the one removed, and the sibling survives)'
  },

  // ── Selection shape decides voting and the delete unit (docs/session-files.md: mode-behaviour-is-a-table) ──
  {
    name: 'modes: voting offered in a file list (one row of unrelated files gets a ranking)',
    file: 'src/modePolicy.ts',
    suite: 'test/unit/modePolicy.test.ts',
    find: '    grows: false,\n    voting: false,',
    replace: '    grows: false,\n    voting: true,',
    killedBy: 'mode-table test (a file list has nothing to rank)'
  },
  {
    name: 'modes: Del takes the row in a file list (deletes every file the user opened)',
    file: 'src/modePolicy.ts',
    suite: 'test/unit/modePolicy.test.ts',
    find: "    voting: false,\n    deleteUnit: 'image',",
    replace: "    voting: false,\n    deleteUnit: 'tuple',",
    killedBy: 'mode-table test (a file list deletes the one image on screen)'
  },
  {
    name: 'modes: a file list grows (a fixed enumeration starts accepting new neighbours)',
    file: 'src/modePolicy.ts',
    suite: 'test/unit/modePolicy.test.ts',
    find: '    labelsApply: false,\n    grows: false,',
    replace: '    labelsApply: false,\n    grows: true,',
    killedBy: 'mode-table test (a file list is enumerated once)'
  },
  {
    name: 'modes: a file list column is a directory (a pill names a folder that is not there)',
    file: 'src/modePolicy.ts',
    suite: 'test/unit/modePolicy.test.ts',
    find: "    roots: 'files',\n    columnIsFile: true,",
    replace: "    roots: 'files',\n    columnIsFile: false,",
    killedBy: 'mode-table test (a file list column IS a file)'
  },
  {
    name: 'modes: mode 1 back to a two-column floor (one subdir is an error again)',
    file: 'src/modePolicy.ts',
    suite: 'test/unit/modePolicy.test.ts',
    find: '    rootSubdirsAreColumns: true,\n    // Discovered, not named: finding one is an answer, and a comparison runs at one column.\n    minColumns: 1,',
    replace: '    rootSubdirsAreColumns: true,\n    minColumns: 2,',
    killedBy: 'mode-table test (mode 1 discovers its columns, so one is an answer)'
  },

  // ── What a directory resolves to (docs/session-files.md: subdir-structure-wins, folder-of-images-is-a-file-list) ──
  {
    name: 'scanDirectory: a directory of loose images is rejected again instead of opening as a file list',
    file: 'src/fileService.ts',
    suite: 'test/unit/folderScan.test.ts',
    find: '    return scanEnumeratedFiles(files);',
    replace: "    throw new Error('This directory contains only image files without subdirectory structure.');",
    killedBy: 'folder-of-images tests (a directory of loose images opens as mode 3)'
  },
  {
    name: 'scanDirectory: loose images win over the subdirectory structure beside them',
    file: 'src/fileService.ts',
    suite: 'test/unit/folderScan.test.ts',
    find: '  if (subdirs.length >= 1) {',
    replace: '  if (files.length === 0 && subdirs.length >= 1) {',
    killedBy: 'structure-wins test (one imageful subdir beats the loose images next to it)'
  },
  {
    name: 'scanDirectoriesAsModalities: mode 1 keeps the two-column floor (a single subdir is an error again)',
    file: 'src/fileService.ts',
    suite: 'test/unit/folderScan.test.ts',
    find: '  if (modalityFiles.size < MODES[mode].minColumns) {',
    replace: '  if (modalityFiles.size < 2) {',
    killedBy: 'one-subdir test (a directory holding a single image subdir opens as mode 1)'
  },
  {
    name: 'scanDirectoriesAsModalities: mode 2 loses its floor (a selected imageless dir passes silently)',
    file: 'src/fileService.ts',
    suite: 'test/unit/folderScan.test.ts',
    find: '  if (modalityFiles.size < MODES[mode].minColumns) {',
    replace: '  if (modalityFiles.size < 1) {',
    killedBy: 'mode-2 floor test (two selected dirs, one imageless, is still an error)'
  },
  {
    name: 'scanEnumeratedFiles: _cropNN outputs join the comparison they were cut from',
    file: 'src/cropPlan.ts',
    suite: 'test/unit/folderScan.test.ts',
    find: '  const withoutCrops = files.filter(file => !CROP_SUFFIX_RE.test(stemOf(file.name)));',
    replace: '  const withoutCrops = files;',
    killedBy: 'crop-exclusion test (a folder of parents plus their crops opens on the parents)'
  },
  {
    name: 'scanEnumeratedFiles: the all-crops fall-back removed (a folder of crops becomes a dead end)',
    file: 'src/cropPlan.ts',
    suite: 'test/unit/folderScan.test.ts',
    find: '  return withoutCrops.length >= MODES[3].minColumns ? withoutCrops : files;',
    replace: '  return withoutCrops;',
    killedBy: 'all-crops test (excluding crops must not leave a real folder unopenable)'
  },

  {
    name: 'initPayload: deleteUnit dropped from the init message (the webview falls back to the row everywhere)',
    file: 'src/initPayload.ts',
    suite: 'test/unit/initPayload.test.ts',
    find: '    deleteUnit: args.deleteUnit,',
    replace: '    /* mutated: deleteUnit never sent */',
    killedBy: 'delete-unit payload test (the host\'s declared unit reaches the webview verbatim)'
  },

  // ── Where an export lands (docs/session-files.md: exports-land-beside-the-images) ──
  {
    name: 'exportTarget: the file-list branch removed (mode 3 exports throw "Cannot determine output directory" again)',
    file: 'src/exportTarget.ts',
    suite: 'test/unit/exportTarget.test.ts',
    find: '  return roots.firstImagePath ? path.dirname(roots.firstImagePath) : undefined;',
    replace: '  return undefined;',
    killedBy: 'file-list branch test (a mode-3 deck lands in the first image\'s own directory)'
  },
  {
    name: 'exportTarget: a modality dir taken whole (the deck lands INSIDE a modality column)',
    file: 'src/exportTarget.ts',
    suite: 'test/unit/exportTarget.test.ts',
    find: '  if (roots.modalityDirs.length > 0) return path.dirname(roots.modalityDirs[0]);',
    replace: '  if (roots.modalityDirs.length > 0) return roots.modalityDirs[0];',
    killedBy: 'mode-2 test (the deck goes to the modality dirs\' parent, not into one of them)'
  },
  {
    name: 'exportTarget: base dir loses its precedence (a labelled mode-1 root is ignored)',
    file: 'src/exportTarget.ts',
    suite: 'test/unit/exportTarget.test.ts',
    find: '  if (roots.baseDir) return roots.baseDir;',
    replace: '  if (false) return roots.baseDir;',
    killedBy: 'precedence test (the base directory wins over every other root)'
  },

  // ── Crop naming where the columns share a directory (docs/crop-and-pptx.md: shared-crop-filename) ──
  {
    name: 'performCrop: one tuple-wide crop name in a file list too (N columns, one path, one surviving file)',
    file: 'src/cropFlow.ts',
    suite: 'test/unit/cropFlow.test.ts',
    find: "  const outputNames = behaviour.cropNaming === 'per-image'",
    replace: '  const outputNames = false',
    killedBy: 'file-list naming test (each crop is named after its own image, so two columns in one directory write two files)'
  },
  {
    name: 'performCrop: a file list grows its own crops (the standalone divergence, restored)',
    file: 'src/cropFlow.ts',
    suite: 'test/unit/cropFlow.test.ts',
    find: '  if (behaviour.cropsJoin) {\n    for (const s of saved) await io.arriveFile(s);\n  }',
    replace: '  for (const s of saved) await io.arriveFile(s);',
    killedBy: 'file-list arrival test (a mode-3 crop lands on disk and joins no row)'
  },
  {
    name: 'performCrop: the thumbnail hook runs for a file list (thumbnails for a tuple never added)',
    file: 'src/cropFlow.ts',
    suite: 'test/unit/cropFlow.test.ts',
    find: '  if (behaviour.cropsJoin) await io.postCropThumbnails?.(saved);',
    replace: '  await io.postCropThumbnails?.(saved);',
    killedBy: 'file-list arrival test (no arrivals means no thumbnail hook either)'
  },
  {
    name: 'cropNamesPerImage: the name is not claimed as it is handed out (colliding stems get one path)',
    file: 'src/cropPlan.ts',
    suite: 'test/unit/cropPlan.test.ts',
    find: '    for (const listing of listings) listing.push(name);',
    replace: '    /* mutated: name never claimed */',
    killedBy: 'colliding-stems test (a.png beside a.jpg must number past each other)'
  },
  {
    name: 'cropNamesPerImage: numbers against every listing instead of the image\'s own',
    file: 'src/cropPlan.ts',
    suite: 'test/unit/cropPlan.test.ts',
    find: '    const name = nextCropName([listings[i] ?? []], stemOf(imageName));',
    replace: '    const name = nextCropName(listings, stemOf(imageName));',
    killedBy: 'own-listing test (an unrelated column\'s _crop07 must not inflate a neighbour\'s number)'
  },

  // ── Modality adoption: the suite imports the real adoptionPlan.ts ──
  {
    name: 'adoptionPlan: dot-dir guard dropped (.git becomes an adoptable column)',
    file: 'src/adoptionPlan.ts',
    suite: 'test/unit/adoptionPlan.test.ts',
    find: ".filter(e => e.isDirectory && !e.name.startsWith('.') && !modalities.includes(e.name))",
    replace: '.filter(e => e.isDirectory && !modalities.includes(e.name))',
    killedBy: 'candidate test (a dot dir must never qualify for adoption)'
  },
  {
    name: 'adoptionPlan: already-a-column guard dropped (every cycle re-adopts every column)',
    file: 'src/adoptionPlan.ts',
    suite: 'test/unit/adoptionPlan.test.ts',
    find: ".filter(e => e.isDirectory && !e.name.startsWith('.') && !modalities.includes(e.name))",
    replace: ".filter(e => e.isDirectory && !e.name.startsWith('.'))",
    killedBy: 'candidate tests (an existing modality dir must never re-qualify)'
  },
  {
    name: 'adoptionPlan: imageful gate dropped (a text file makes a dir adoptable)',
    file: 'src/adoptionPlan.ts',
    suite: 'test/unit/adoptionPlan.test.ts',
    find: '  return entries.filter(e => e.isFile && isImageFile(e.name)).map(e => e.name);',
    replace: '  return entries.filter(e => e.isFile).map(e => e.name);',
    killedBy: 'adoptableImages test (only image files count toward adoption)'
  },
  {
    name: 'adoptionPlan: winner column shift dropped (votes silently move to the wrong column)',
    file: 'src/adoptionPlan.ts',
    suite: 'test/unit/adoptionPlan.test.ts',
    find: '    winners.set(t, m >= insertIndex ? m + 1 : m);',
    replace: '    winners.set(t, m);',
    killedBy: 'winner-shift test (a winner at/after the insertion point must shift up)'
  },
  {
    name: 'adoptionPlan: post-insert tuple re-sort dropped (sparse images stay in stale order)',
    file: 'src/adoptionPlan.ts',
    suite: 'test/unit/adoptionPlan.test.ts',
    find: '    tuple.images.sort((a, b) => scan.modalities.indexOf(a.modality) - scan.modalities.indexOf(b.modality));',
    replace: '    /* mutated: no post-insert re-sort */',
    killedBy: 're-sort test (each tuple\'s images must follow the post-insert modality order)'
  },
  {
    name: 'adoptionPlan: wire index pinned to 0 (the webview splices the column at the wrong slot)',
    file: 'src/adoptionPlan.ts',
    suite: 'test/unit/adoptionPlan.test.ts',
    find: '      modalityIndex: asOriginal(insertIndex),',
    replace: '      modalityIndex: asOriginal(0),',
    killedBy: 'alphabetical-insert test (the message must carry the real global insert index)'
  },

  // ── Panel dispose: the OS handles an open created die with the panel (docs/file-watching.md: watched-dirs-have-watchers) ──
  {
    name: 'provider: the fs.watch handles are left open when the panel closes',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: '    state.nodeWatchers.forEach(w => w.close());',
    replace: '    /* mutated: node watchers outlive the panel */',
    killedBy: 'handle census (node reports no watcher handle left after the close)'
  },
  {
    name: 'provider: the delete-poll interval keeps running after the panel closes',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: '    if (state.deleteCheckTimer) clearInterval(state.deleteCheckTimer);',
    replace: '    /* mutated: the existence poll outlives the panel */',
    killedBy: 'timer census (every 10s interval the open started is cleared by the close)'
  },

  // ── Debug sink: diagnostics that must stay free when off (docs/loading-architecture.md: debug-off-costs-nothing) ──
  {
    name: 'debugLog: disabled short-circuit removed (the off path starts building messages)',
    file: 'src/debugLog.ts',
    suite: 'test/unit/debugLog.test.ts',
    find: '  if (!enabled) return;\n  write(tag, build());',
    replace: '  write(tag, build());',
    killedBy: 'debug-off test (the message thunk must never be invoked while debug is off)'
  },
  {
    name: 'debugLog: verbose gate removed (per-item firehose logs at plain debug level)',
    file: 'src/debugLog.ts',
    suite: 'test/unit/debugLog.test.ts',
    find: '  if (!verbose) return;',
    replace: '  if (false) return;',
    killedBy: 'verbose-off test (a per-item thunk must not run without imageCompare.debugVerbose)'
  },
  {
    name: 'debugLog: elapsed prefix dropped (a channel dump stops being a timeline)',
    file: 'src/debugLog.ts',
    suite: 'test/unit/debugLog.test.ts',
    find: '  sink?.(`${formatElapsed(Date.now() - originMs)} ${tag} ${text}`);',
    replace: '  sink?.(`${tag} ${text}`);',
    killedBy: 'line-format test (every line starts with +<ms>ms since activation)'
  },
  {
    name: 'debugLog: the open rollup swallows unattributed time (`other` always reads 0)',
    file: 'src/debugLog.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: '  const otherMs = totalMs - (scanMs + watchersMs + bootMs + initMs + toSweepMs);',
    replace: '  const otherMs = 0;',
    killedBy: 'other-span test (time no marked span claims must still be reported)'
  },
  {
    name: 'debugLog: webview boot measured from the open, not from the html assignment',
    file: 'src/debugLog.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: '  const bootMs = m.readyAt - m.htmlAt;',
    replace: '  const bootMs = m.readyAt - m.startedAt;',
    killedBy: 'rollup-line test (each span is the difference between its own two marks)'
  },
  {
    name: 'debugLog: the init payload size is dropped from the rollup',
    file: 'src/debugLog.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: '/${formatBytes(m.initBytes)}`',
    replace: '/${formatBytes(0)}`',
    killedBy: 'payload-size test (the rollup reports the bytes the init message actually serialized to)'
  },
  {
    name: 'provider: the open trace is allocated with debug off (instrumentation stops being free)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: 'const marks = debugEnabled() ? beginOpenMarks(Date.now()) : undefined;',
    replace: 'const marks = beginOpenMarks(Date.now());',
    killedBy: 'source-shape gate (the trace exists only behind debugEnabled())'
  },
  {
    name: 'provider: the open trace is never consumed (every later sweep re-emits the open rollup)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: '      state.openMarks = undefined;\n      debug(\'[IC-OPEN]\'',
    replace: '      debug(\'[IC-OPEN]\'',
    killedBy: 'one-rollup-per-open test (a second sweep on the same panel must stay silent)'
  },
  {
    name: 'provider: the html mark taken at the scan-end site (boot swallows the watchers and the panel construction)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: '      if (marks) marks.htmlAt = Date.now();',
    replace: '      if (marks) marks.htmlAt = marks.scanDoneAt;',
    killedBy: 'html-mark placement test (unmarked panel construction must surface in `other`, not in boot)'
  },
  {
    name: 'provider: the ready mark taken after the pending-debug flush (the flush migrates from `other` into boot)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: "        if (state.openMarks) state.openMarks.readyAt = Date.now();\n        state.webviewReady = true;\n        for (const msg of state.pendingDebugMessages) {\n          this.postToPanel(state, { type: '_debug', msg });\n        }\n        state.pendingDebugMessages = [];",
    replace: "        state.webviewReady = true;\n        for (const msg of state.pendingDebugMessages) {\n          this.postToPanel(state, { type: '_debug', msg });\n        }\n        state.pendingDebugMessages = [];\n        if (state.openMarks) state.openMarks.readyAt = Date.now();",
    killedBy: 'ready-mark placement test (the flush belongs to `other`; boot ends where the handler begins)'
  },
  {
    name: 'provider: the sweep mark taken at the posted payload (the hand-off reads ~0 and the plan falls between the two rollups)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: '      openMarks.sweepAt = timed ? sweepStart : Date.now();',
    replace: '      openMarks.sweepAt = openMarks.initPostedAt;',
    killedBy: 'sweep-mark placement test (the hand-off ends on the sweep own clock, config read and plan included)'
  },
  {
    name: 'fileService: the scan reports stats with debug off (a payload nobody asked for)',
    file: 'src/fileService.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: '    stats: timed ? { files: scannedFiles, matchMs } : undefined',
    replace: '    stats: { files: scannedFiles, matchMs }',
    killedBy: 'debug-off scan test (a scan with debug off carries no stats at all)'
  },
  {
    name: 'fileService: the rollup counts modality dirs instead of the files handed to the matcher',
    file: 'src/fileService.ts',
    suite: 'test/unit/openRollup.test.ts',
    find: '.reduce((n, files) => n + files.length, 0)',
    replace: '.reduce((n) => n + 1, 0)',
    killedBy: 'file-count test (6 images across 2 modality dirs, the .txt excluded)'
  },
  {
    name: 'debugChannel: config-change refresh ignored (the cached flag never updates)',
    file: 'src/debugChannel.ts',
    suite: 'test/unit/debugLog.test.ts',
    find: "    if (e.affectsConfiguration('imageCompare')) applySettings();",
    replace: '    if (false) applySettings();',
    killedBy: 'runtime-toggle test (turning debug on mid-session must start logging)'
  },
  {
    name: 'debugChannel: channel never disposed (the output channel outlives the extension)',
    file: 'src/debugChannel.ts',
    suite: 'test/unit/debugLog.test.ts',
    find: '  channel?.dispose();',
    replace: '  /* mutated: channel left open */',
    killedBy: 'dispose test (disposing the subscription closes the ImageCompare channel)'
  },
  {
    name: 'debugLog: formatBytes unit threshold moved (byte counts misreport by 2x)',
    file: 'src/debugLog.ts',
    suite: 'test/unit/debugLog.test.ts',
    find: '  if (n < 1024) return `${Math.round(n)}B`;',
    replace: '  if (n < 2048) return `${Math.round(n)}B`;',
    killedBy: 'formatBytes test (1024 bytes reads as 1.0KB)'
  },
  {
    name: 'debugLog: tier diff inverted (a sweep reports negative work)',
    file: 'src/debugLog.ts',
    suite: 'test/unit/debugLog.test.ts',
    find: '      count: after[tier].count - before[tier].count,',
    replace: '      count: before[tier].count - after[tier].count,',
    killedBy: 'diffTierStats test (the delta is after minus before)'
  },
  {
    name: 'thumbnailService: pack hits attributed to memory (the tier histogram lies)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbTierStats.test.ts',
    find: "        if (timed) this.noteTier('pack', startedAt, waitedMs, packed.length, uri);",
    replace: "        if (timed) this.noteTier('memory', startedAt, waitedMs, packed.length, uri);",
    killedBy: 'pack-tier test (a pack-served thumbnail must count as pack)'
  },
  {
    name: 'thumbnailService: shared pack wait booked as per-item work (one read printed N times)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbSharedWait.test.ts',
    find: '    const ms = Math.max(0, Date.now() - startedAt - waitedMs);',
    replace: '    const ms = Date.now() - startedAt;',
    killedBy: 'concurrent-pack-hit tests (six items may not each report the one shared load)'
  },
  {
    name: 'thumbnailService: the shared read is never reported (the wait vanishes instead of moving)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbSharedWait.test.ts',
    find: '          this.packLoadStat.count++;',
    replace: '          /* mutated: shared read unreported */',
    killedBy: 'packLoad test (the one-off read must be counted once, with its bytes and ms)'
  },
  {
    name: 'thumbnailService: verbose thumb line hides the shared wait (per-item ms reads as the whole cost)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbSharedWait.test.ts',
    find: "${ms}ms${waitedMs > 0 ? ` +${waitedMs}ms packLoad wait` : ''}",
    replace: '${ms}ms',
    killedBy: 'verbose-line test (a thumb that queued behind the pack read must say so)'
  },
  {
    name: 'provider: sweep rollup drops the packLoad term (the reader loses the shared read)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/thumbSharedWait.test.ts',
    find: '${formatTierStats(tiers)} ${formatPackLoad(packLoad)} pool ',
    replace: '${formatTierStats(tiers)} pool ',
    killedBy: 'sweep-rollup test (the done line must carry packLoad=<n>x<ms> blocked=<callers>)'
  },
  {
    name: 'fileService: a matcher log site un-gated (debug-off builds strings it throws away)',
    file: 'src/fileService.ts',
    suite: 'test/unit/debugLog.test.ts',
    find: '          if (debugEnabled()) debugLog(`    candidate ref[${idx}]',
    replace: '          debugLog(`    candidate ref[${idx}]',
    killedBy: 'call-site gate test (every debugLog in fileService.ts sits behind debugEnabled())'
  },
  {
    name: 'provider: prefetch wave can roll up mid-issue (a sparse tuple erases both wave lines)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/prefetchWave.test.ts',
    find: '    if (!wave || wave.open || wave.done < wave.issued) return;',
    replace: '    if (!wave || wave.done < wave.issued) return;',
    killedBy: 'sparse-wave tests (a slot with no image settles synchronously, before issuing ends)'
  },
  {
    name: 'provider: prefetch wave never closes issuing (the rollup never fires)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/prefetchWave.test.ts',
    find: '      wave.open = false;',
    replace: '      /* mutated: wave left open */',
    killedBy: 'dense-wave test (the done rollup must land once every issued slot settles)'
  },
  {
    name: 'transport: byte budget removed (speculation floods the wire again)',
    file: 'src/transportBudget.ts',
    suite: 'test/unit/transportFairness.test.ts',
    find: '    return this.inFlight + bytes <= this.limitBytes;',
    replace: '    return true;',
    killedBy: 'in-flight bound test (peak speculative bytes must stay near one image, not the whole wave)'
  },
  {
    name: 'transport: sweep-active check dropped (a wave head-of-line blocks the carousel)',
    file: 'src/transportBudget.ts',
    suite: 'test/unit/transportFairness.test.ts',
    find: '    if (this.sweeping) return false;',
    replace: '    /* mutated: sweep gate dropped */',
    killedBy: 'sweep tests ([IC-SWEEP] done must report images=1, and thumbnails must land in <1.5 virtual s)'
  },
  {
    name: 'transport: user-facing bypass lost in the decision (canSend can now refuse a user push)',
    file: 'src/transportBudget.ts',
    suite: 'test/unit/transportBudget.test.ts',
    find: '    if (!speculative || this.limitBytes === Infinity) return true;',
    replace: '    if (this.limitBytes === Infinity) return true;',
    killedBy: 'never-withheld decision test (a user-facing push is allowed while sweeping and over budget)'
  },
  {
    name: 'provider: user-facing pushes routed through the budget (the bypass stops being structural)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportFairness.test.ts',
    find: '    if (speculative) {',
    replace: '    if (true) {',
    killedBy: 'never-withheld test (a mid-sweep user-facing image must reach the wire in the same turn)'
  },
  {
    name: 'transport: over-budget push never sent alone (a 16MB image is stranded forever)',
    file: 'src/transportBudget.ts',
    suite: 'test/unit/transportBudget.test.ts',
    find: '    if (this.inFlight === 0) return true;',
    replace: '    /* mutated: no single-push escape */',
    killedBy: 'whale test (a push larger than the budget must go when nothing is in flight)'
  },
  {
    name: 'transport: budget applied locally too (a same-process wire gets throttled)',
    file: 'src/transportBudget.ts',
    suite: 'test/unit/transportBudget.test.ts',
    find: '  if (remoteName === undefined) return Infinity;',
    replace: '  /* mutated: local sessions bounded too */',
    killedBy: 'local-session test (no remoteName means no bound, whatever the setting says)'
  },
  {
    name: 'transport: parked pushes released newest-first (the wave delivers out of order)',
    file: 'src/transportBudget.ts',
    suite: 'test/unit/transportBudget.test.ts',
    find: '    const first = this.parked.values().next();',
    replace: '    const first = { done: this.parked.size === 0, value: [...this.parked.values()].pop() };',
    killedBy: 'oldest-first parking test (A must be released before B)'
  },
  {
    name: 'provider: prefetch pushes posted as user-facing (the policy never sees them)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportFairness.test.ts',
    find: 'width, height }, true);',
    replace: 'width, height }, false);',
    killedBy: 'sweep + budget tests (an unclassified wave crosses the wire during the sweep)'
  },
  {
    name: 'provider: sweep never claims the wire (speculation ignores the sweep)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportFairness.test.ts',
    find: '    state.transport.setSweepActive(true);',
    replace: '    /* mutated: sweep never claims the wire */',
    killedBy: 'sweep tests (the wave crosses the channel while thumbnails wait)'
  },
  {
    name: 'provider: parked pushes never released (deferred speculation is lost)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportFairness.test.ts',
    find: '      this.postImage(state, next.item, true);',
    replace: '      /* mutated: parked push dropped on release */',
    killedBy: 'delivery test (all 21 deferred pushes must land once the sweep ends)'
  },
  {
    name: 'provider: budget never released on ack (prefetch stops after one budget)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportFairness.test.ts',
    find: '      state.transport.noteDelivered(bytes);',
    replace: '      /* mutated: ack releases nothing */',
    killedBy: 'delivery test (with no credit returned the wave never finishes crossing)'
  },
  {
    name: 'transport: sweep claim leaks when the prologue throws (speculation parks for the panel life)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '      endSweep();\n      throw error;',
    replace: '      throw error;',
    killedBy: 'synchronous-throw test (the wire claim is released even when generateAllThumbnails throws)'
  },
  {
    name: 'transport: sweep stall watchdog removed (one hung read parks speculation forever)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '      state.sweepIdleTimer = setTimeout(endSweep, TRANSPORT_SWEEP_IDLE_TIMEOUT_MS);',
    replace: '      /* mutated: no stall watchdog */',
    killedBy: 'stalled-sweep test (the wire is released and the park delivered after the idle timeout)'
  },
  {
    name: 'transport: stall watchdog not re-armed by progress (it becomes a total-time cutoff)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '          armStallWatchdog();',
    replace: '          /* mutated: watchdog never re-armed */',
    killedBy: 'long-sweep test (a sweep still settling slots keeps the wire past the timeout)'
  },
  {
    name: 'transport: park/hold not re-keyed when a row is inserted (a payload lands in another file\'s slot)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '    this.reindexPendingImagePosts(state, t => (t >= insertIndex ? t + 1 : t));',
    replace: '    /* mutated: wire posts left at stale indices */',
    killedBy: 'tuple-insert test (parked and held posts shift up with loadedImages)'
  },
  {
    name: 'transport: park/hold not re-keyed when a row is removed (stale slots survive the splice)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '        this.reindexPendingImagePosts(state, t => shiftIndexAfterRemoval(t, removed));',
    replace: '        /* mutated: wire posts left at stale indices */',
    killedBy: 'tuple-removal test (the removed row\'s posts are dropped, the ones behind it shift down)'
  },
  {
    name: 'transport: park/hold survive a modality insert (every slot key now names another column)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '    state.loadedImages.clear();\n    this.dropPendingImagePosts(state);',
    replace: '    state.loadedImages.clear();\n    /* mutated: stale wire posts kept across a column splice */',
    killedBy: 'modality-splice test (parked and held posts go the way loadedImages does)'
  },
  {
    name: 'transport: park/hold survive a modality removal (same stale-column trap on the way out)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '        this.dropPendingImagePosts(state);',
    replace: '        /* mutated: stale wire posts kept across a column splice */',
    killedBy: 'modality-splice test (the removal half clears them too)'
  },
  {
    name: 'transport: re-key moves the slot key but not the payload (the message keeps the old tuple)',
    file: 'src/transportBudget.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '    out.push([`${next}-${column}`, next === post.tupleIndex ? post : { ...post, tupleIndex: next } as T]);',
    replace: '    out.push([`${next}-${column}`, post]);',
    killedBy: 'tuple-insert test (the posted tupleIndex shifts with its key)'
  },
  {
    name: 'transport: re-keying the park reverses it (oldest-first release order is lost)',
    file: 'src/transportBudget.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '    const entries = [...this.parked.values()];',
    replace: '    const entries = [...this.parked.values()].reverse();',
    killedBy: 'tuple-insert test (the park keeps its oldest-first order across a splice)'
  },
  {
    name: 'transport: burst hold stops re-arming (only one held payload ever reaches the wire)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '      if (state.heldImagePosts.size > 0) this.scheduleBurstFlush(state, 32);',
    replace: '      /* mutated: held payloads after the first are stranded */',
    killedBy: 'hold-trickle test (a park released mid-scrub leaves one payload per ~32ms tick until it is empty)'
  },
  {
    name: 'transport: ack watchdogs outlive the panel (a closed panel is retained for 30s)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '    for (const timer of state.ackWatchdogs ?? []) clearTimeout(timer);',
    replace: '    /* mutated: ack watchdogs left armed */',
    killedBy: 'dispose test (no transport timer is left armed after the panel closes)'
  },
  // ── Slot invalidation clears the wire copies too (docs/loading-architecture.md: slot-invalidation-clears-the-wire) ──
  {
    name: 'transport: slot invalidation leaves the parked payload (it posts later as a ghost)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '    state.transport.drop(slotKey);\n    state.heldImagePosts.delete(slotKey);',
    replace: '    state.heldImagePosts.delete(slotKey);',
    killedBy: 'slot-invalidation tests (a payload parked for a deleted, restored, renamed, rewritten or force-reloaded slot never posts)'
  },
  {
    name: 'transport: slot invalidation leaves the burst hold (the held payload paints the gone file)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '    state.heldImagePosts.delete(slotKey);\n  }',
    replace: '  }',
    killedBy: 'held-burst test (a held payload for a deleted slot never reaches the wire)'
  },
  {
    name: 'transport: slot invalidation clears the whole park (live neighbours lose payloads they were about to be shown)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '    state.loadedImages.delete(slotKey);\n    state.transport.drop(slotKey);',
    replace: '    state.loadedImages.delete(slotKey);\n    state.transport.clearParked();',
    killedBy: 'slot-invalidation tests (the neighbouring slot\'s parked payload still delivers)'
  },
  {
    name: 'transport: cache eviction treated as invalidation (a distant slot\'s parked payload is thrown away)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '    for (const key of keysToDelete) {\n      state.loadedImages.delete(key);\n    }',
    replace: '    for (const key of keysToDelete) {\n      const [t, m] = key.split(\'-\').map(Number);\n      this.invalidateSlot(state, t, m);\n    }',
    killedBy: 'distant-eviction test (evicting bytes for live slots leaves the park alone)'
  },
  {
    name: 'transport: a forceReload retry clears only the cache (the undecodable bytes stay parked)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '    if (forceReload) {\n      this.invalidateSlot(state, tupleIndex, modalityIndex);\n    }',
    replace: '    if (forceReload) {\n      state.loadedImages.delete(cacheKey);\n    }',
    killedBy: 'forceReload test (the retry drops the parked copy of the bytes it is asking past)'
  },
  {
    name: 'transport: a seen delete clears only the cache (the parked payload survives the file)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '          this.invalidateSlot(state, tupleIndex, globalModIdx);',
    replace: '          state.loadedImages.delete(`${tupleIndex}-${globalModIdx}`);',
    killedBy: 'delete-seen test (the park is dropped the moment the delete is reported)'
  },
  {
    name: 'transport: the delete commit clears only the cache (a payload parked inside the rename window posts)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '                onSlotRemoved: (t, m) => this.invalidateSlot(state, t, m),',
    replace: '                onSlotRemoved: (t, m) => state.loadedImages.delete(`${t}-${m}`),',
    killedBy: 'rename-window test (the commit drops what was parked while the window was open)'
  },
  {
    name: 'transport: a restore clears only the cache (the pre-delete payload still paints)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: 'd.uri.toString() !== uri.toString());\n\n      this.invalidateSlot(state, tupleIndex, modalityIndex);',
    replace: 'd.uri.toString() !== uri.toString());\n\n      state.loadedImages.delete(`${tupleIndex}-${modalityIndex}`);',
    killedBy: 'restore test (the stale parked payload goes when the file comes back)'
  },
  {
    name: 'transport: a rename onto the slot clears only the cache (the old name\'s payload still paints)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '      );\n\n      this.invalidateSlot(state, tupleIndex, modalityIndex);',
    replace: '      );\n\n      state.loadedImages.delete(`${tupleIndex}-${modalityIndex}`);',
    killedBy: 'rename test (the stale parked payload goes when a rename lands on the slot)'
  },
  {
    name: 'transport: an in-place rewrite clears only the cache (the previous contents still paint)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/transportLifetime.test.ts',
    find: '        this.invalidateSlot(state, tupleIndex, modalityIndex);\n        this.regenerateThumbnail(state, tupleIndex, modalityIndex);',
    replace: '        state.loadedImages.delete(`${tupleIndex}-${modalityIndex}`);\n        this.regenerateThumbnail(state, tupleIndex, modalityIndex);',
    killedBy: 'rewrite test (the stale parked payload goes when the file is rewritten in place)'
  },
  // ── Thumbnails on the binary wire (docs/loading-architecture.md: image-payload-normalized, thumb-url-owned-by-cache) ──
  {
    name: 'thumbnail wire: the post path skips normalizeImageBytes (a pack slice ships the whole packfile)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/thumbnailWire.test.ts',
    find: '    const tight = normalizeImageBytes(bytes);',
    replace: '    const tight = bytes;',
    killedBy: 'pack-slice test (posted bytes must be a plain, offset-0, exactly-sized Uint8Array)'
  },
  {
    name: 'thumbUrlCache: the incoming url is revoked instead of the superseded one',
    file: 'src/webview/thumbUrlCache.ts',
    suite: 'test/unit/thumbUrlCache.test.ts',
    find: '    if (prev !== url) this.release(prev);',
    replace: '    if (prev !== url) this.release(url);',
    killedBy: 'supersede test (the url the tile just adopted must survive)'
  },
  {
    name: 'thumbUrlCache: the superseded url is revoked before the successor is adopted',
    file: 'src/webview/thumbUrlCache.ts',
    find: '    if (adopt) adopt();\n    if (prev !== url) this.release(prev);',
    suite: 'test/unit/thumbUrlCache.test.ts',
    replace: '    if (prev !== url) this.release(prev);\n    if (adopt) adopt();',
    killedBy: 'adopt-order test (revoking first kills a tile that is still loading the url)'
  },
  {
    name: 'thumbUrlCache: clear() drops every url without revoking (one leaked blob per tile per re-init)',
    file: 'src/webview/thumbUrlCache.ts',
    suite: 'test/unit/thumbUrlCache.test.ts',
    find: '    for (const url of this.urls.values()) this.release(url);',
    replace: '    /* mutated: cleared without revoking */',
    killedBy: 'delete/clear test (clear revokes exactly the object urls it drops)'
  },
  {
    name: 'thumbUrlCache: a re-key that drops an entry leaks its url',
    file: 'src/webview/thumbUrlCache.ts',
    suite: 'test/unit/thumbUrlCache.test.ts',
    find: '      if (moved === null) this.release(url);',
    replace: '      if (moved === null) { /* mutated: dropped without revoking */ }',
    killedBy: 'row-removal re-key test (the removed row\'s urls are revoked)'
  },
  {
    name: 'thumbUrlCache: the shared placeholder data url is revoked like an object url',
    file: 'src/webview/thumbUrlCache.ts',
    suite: 'test/unit/thumbUrlCache.test.ts',
    find: '    if (url === undefined || !isObjectUrl(url)) return;',
    replace: '    if (url === undefined) return;',
    killedBy: 'placeholder test (a data url is stored but never revoked)'
  },
  {
    name: 'thumbUrlCache: the empty-slot tile src is empty (a recycled tile keeps the broken-image glyph)',
    file: 'src/webview/thumbUrlCache.ts',
    suite: 'test/unit/thumbUrlCache.test.ts',
    find: "  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4AWMAAQAABQABNtCI3QAAAABJRU5ErkJggg==';",
    replace: "  '';",
    killedBy: 'blank-tile test (an empty slot\'s tile must hold a decodable 1x1 transparent png)'
  },
  {
    name: 'thumbUrlCache: the blank tile png is opaque black (every not-yet-loaded tile is tinted)',
    file: 'src/webview/thumbUrlCache.ts',
    suite: 'test/unit/thumbUrlCache.test.ts',
    find: "  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4AWMAAQAABQABNtCI3QAAAABJRU5ErkJggg==';",
    replace: "  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWMAgv8AAQQBAP8H9UQAAAAASUVORK5CYII=';",
    killedBy: 'blank-tile test (the one pixel must be fully transparent)'
  },
  {
    name: 'thumbnailService: tier accounting runs with debug off (diagnostics stop being free)',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/thumbTierStats.test.ts',
    find: '    const timed = debugEnabled();',
    replace: '    const timed = true;',
    killedBy: 'debug-off test (no counter moves while imageCompare.debug is off)'
  },

  // ── Tuple load scheduling: the arrival policy, its ordering, and who cancels what ──
  {
    name: 'tupleLoad: dwell gate removed (arrival asks for the whole tuple again)',
    file: 'src/webview/tupleLoadPlan.ts',
    suite: 'test/unit/tupleLoadPlan.test.ts',
    find: '  return { now, afterDwell: siblingLoadPlan(input) };',
    replace: '  return { now: [...now, ...siblingLoadPlan(input)], afterDwell: [] };',
    killedBy: 'arrival test (a navigation requests exactly the on-screen modality)'
  },
  {
    name: 'tupleLoad: sibling distance ordering reversed (farthest modality first)',
    file: 'src/webview/tupleLoadPlan.ts',
    suite: 'test/unit/tupleLoadPlan.test.ts',
    find: '.sort((a, b) => Math.abs(a.step - here) - Math.abs(b.step - here) || b.step - a.step);',
    replace: '.sort((a, b) => Math.abs(b.step - here) - Math.abs(a.step - here) || b.step - a.step);',
    killedBy: 'nearest-first test (the modality `->` reaches must arrive first)'
  },
  {
    name: 'tupleLoad: siblings ordered by raw modality id, not display distance',
    file: 'src/webview/tupleLoadPlan.ts',
    suite: 'test/unit/tupleLoadPlan.test.ts',
    find: '.sort((a, b) => Math.abs(a.step - here) - Math.abs(b.step - here) || b.step - a.step);',
    replace: '.sort((a, b) => modalityOrder[a.display] - modalityOrder[b.display]);',
    killedBy: 'display-order test (a rearranged column set must not fall back to id order)'
  },
  {
    name: 'tupleLoad: hidden modalities speculated on like any other',
    file: 'src/webview/tupleLoadPlan.ts',
    suite: 'test/unit/tupleLoadPlan.test.ts',
    find: '    if (d === currentDisplayIndex || !isHidden(modalityOrder[d])) reachable.push(d);',
    replace: '    reachable.push(d);',
    killedBy: 'hidden-skip test (a hidden pill is neither a target nor a step)'
  },
  {
    name: 'tupleLoad: nearest-two split removed (every sibling rides SIBLING)',
    file: 'src/webview/tupleLoadPlan.ts',
    suite: 'test/unit/tupleLoadPlan.test.ts',
    find: '    rank: i < NEAREST_SIBLINGS ? \'sibling\' : \'tail\'',
    replace: '    rank: \'sibling\' as const',
    killedBy: 'split test (only the nearest two rank above the tail, however wide the tuple)'
  },
  {
    name: 'tupleLoad: an outstanding request suppresses every re-ask (no rank upgrade)',
    file: 'src/webview/tupleLoadPlan.ts',
    suite: 'test/unit/tupleLoadPlan.test.ts',
    find: '  return posted !== undefined && RANK_ORDER[posted] >= RANK_ORDER[wanted];',
    replace: '  return posted !== undefined;',
    killedBy: 'rank-upgrade test (a slot queued at tail must be re-asked when it goes on screen)'
  },
  {
    name: 'tupleLoad: the rank ladder is flat (tail counts as high as visible)',
    file: 'src/webview/tupleLoadPlan.ts',
    suite: 'test/unit/tupleLoadPlan.test.ts',
    find: "const RANK_ORDER: Record<SlotRank, number> = { visible: 2, sibling: 1, tail: 0 };",
    replace: "const RANK_ORDER: Record<SlotRank, number> = { visible: 0, sibling: 0, tail: 0 };",
    killedBy: 'rank-upgrade test (visible outranks sibling outranks tail)'
  },
  // ── Prefetch scope: which columns a wave speculates on, and in what order ──
  {
    name: 'prefetchPlan: the wave widens back to every modality of every neighbour',
    file: 'src/prefetchPlan.ts',
    suite: 'test/unit/prefetchPlan.test.ts',
    find: '  for (const modalityIndex of prefetchColumns(input.scope)) {',
    replace: '  for (const modalityIndex of input.scope.modalityOrder) {',
    killedBy: 'field-shape test (7 tuples x 3 columns, never 7 x 10)'
  },
  {
    name: 'prefetchPlan: the on-screen column is dropped from the wave',
    file: 'src/prefetchPlan.ts',
    suite: 'test/unit/prefetchPlan.test.ts',
    find: '  return shown === undefined ? nearest : [shown, ...nearest];',
    replace: '  return nearest;',
    killedBy: 'column test (the wave leads with the column on screen)'
  },
  {
    name: 'prefetchPlan: the nearest-two filter is dropped (every sibling column speculated on)',
    file: 'src/prefetchPlan.ts',
    suite: 'test/unit/prefetchPlan.test.ts',
    find: "    .filter(s => s.rank === 'sibling')",
    replace: '    .filter(() => true)',
    killedBy: 'width test (never more than three columns, however wide the tuple)'
  },
  {
    name: 'prefetchPlan: hidden columns speculated on like any other',
    file: 'src/prefetchPlan.ts',
    suite: 'test/unit/prefetchPlan.test.ts',
    find: '  const nearest = siblingLoadPlan({ ...scope, isCached: () => false })',
    replace: '  const nearest = siblingLoadPlan({ ...scope, isHidden: () => false, isCached: () => false })',
    killedBy: 'hidden-column test (no key can reach a hidden pill)'
  },
  {
    name: 'prefetchPlan: wave issued tuple-major (the neighbour visible column queues behind the centre siblings)',
    file: 'src/prefetchPlan.ts',
    suite: 'test/unit/prefetchPlan.test.ts',
    find: '  for (const modalityIndex of prefetchColumns(input.scope)) {\n    for (const tupleIndex of tuples) {',
    replace: '  for (const tupleIndex of tuples) {\n    for (const modalityIndex of prefetchColumns(input.scope)) {',
    killedBy: 'column-major test (every neighbour on-screen column before any sibling column)'
  },
  {
    name: 'prefetchPlan: the band walks forward only (behind the user is never prefetched)',
    file: 'src/prefetchPlan.ts',
    suite: 'test/unit/prefetchPlan.test.ts',
    find: '    for (const t of offset === 0 ? [centerIndex] : [centerIndex + offset, centerIndex - offset]) {',
    replace: '    for (const t of offset === 0 ? [centerIndex] : [centerIndex + offset]) {',
    killedBy: 'band test (prefetchCount still means ahead AND behind)'
  },
  {
    name: 'provider: the reported strip is ignored (the wave re-reads the modality list itself)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/prefetchWave.test.ts',
    find: '      scope,\n      isCached: (t, m) => state.loadedImages.has(`${t}-${m}`)',
    replace: '      scope: { modalityOrder: state.scanResult.modalities.map((_, i) => i), currentDisplayIndex: 0, isHidden: () => false },\n      isCached: (t, m) => state.loadedImages.has(`${t}-${m}`)',
    killedBy: 'wide-wave test (the wave follows the display order the webview reported)'
  },
  {
    name: 'workPool: the sibling tail competes with the sweep (fair share instead of strictly last)',
    file: 'src/workPool.ts',
    suite: 'test/unit/workPool.test.ts',
    find: '    if (p === Priority.SIBLING_TAIL && this.anyQueuedElsewhere(p)) return false;',
    replace: '    /* mutated: the tail takes its fair share of speculative slots */',
    killedBy: 'Test 18 (the sweep keeps every speculative slot while it has queue)'
  },
  {
    name: 'provider: the tail flag is ignored (tail loads queue at SIBLING)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/tupleLoadScheduling.test.ts',
    find: '          message.tail ? Priority.SIBLING_TAIL : message.sibling ? Priority.SIBLING : Priority.VISIBLE,',
    replace: '          message.sibling ? Priority.SIBLING : Priority.VISIBLE,',
    killedBy: 'tail-class test (tail requests queue in their own class, never as siblings)'
  },
  {
    name: 'provider: image loads keyed by panel again (nothing to cancel per tuple)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/tupleLoadScheduling.test.ts',
    find: '      await this.pool.submit(() => serveImage(imageFile, io, deliver), { priority, key: loadKey });',
    replace: '      await this.pool.submit(() => serveImage(imageFile, io, deliver), { priority, key: state.poolKey });',
    killedBy: 'browse test (only the current tuple stays queued after six navigations)'
  },
  {
    name: 'provider: navigating away cancels nothing',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/tupleLoadScheduling.test.ts',
    find: '        this.cancelImageLoads(state, message.tupleIndex);',
    replace: '        /* mutated: the tuple left behind keeps its queued loads */',
    killedBy: 'browse test (the tuple you left must not keep nine queued reads)'
  },
  {
    name: 'provider: dispose leaves per-tuple loads queued',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/tupleLoadScheduling.test.ts',
    find: '    this.cancelImageLoads(state); // per-tuple keys outlive poolKey',
    replace: '    /* mutated: only poolKey is cancelled */ // per-tuple keys outlive poolKey',
    killedBy: 'dispose test (a closed panel leaves nothing queued)'
  },

  // ── Standalone artifact freshness: a non-src file, because "built once by globalSetup" is only safe while "already built" stays an honest question (docs/testing.md) ──
  {
    name: 'standalone artifact: freshness downgraded to an existence check (any artifact counts as current)',
    file: 'test/webview/standaloneArtifact.ts',
    suite: 'test/unit/standaloneArtifact.test.ts',
    find: '  if (newest && newest.mtimeMs >= artifact.mtimeMs) {',
    replace: '  if (newest && false) {',
    killedBy: 'stale tests (a newer build input must not read as fresh)'
  },
  {
    name: 'standalone artifact: an input sharing the artifact mtime reads as fresh',
    file: 'test/webview/standaloneArtifact.ts',
    suite: 'test/unit/standaloneArtifact.test.ts',
    find: '  if (newest && newest.mtimeMs >= artifact.mtimeMs) {',
    replace: '  if (newest && newest.mtimeMs > artifact.mtimeMs) {',
    killedBy: 'shared-mtime test (a build reads its inputs before it writes, so a tie is an edit after)'
  },
  {
    name: 'standalone artifact: src/ dropped from the input set',
    file: 'test/webview/standaloneArtifact.ts',
    suite: 'test/unit/standaloneArtifact.test.ts',
    find: "  { dir: 'src', exts: ['.ts'] },\n",
    replace: '',
    killedBy: 'input-set and src-stale tests (a changed src file must make the page stale)'
  },
  {
    name: 'standalone artifact: standalone/ dropped from the input set',
    file: 'test/webview/standaloneArtifact.ts',
    suite: 'test/unit/standaloneArtifact.test.ts',
    find: "  { dir: 'standalone', exts: ['.ts', '.mjs'] },\n",
    replace: '',
    killedBy: 'input-set and adapter-stale tests (a changed adapter must make the page stale)'
  },
  {
    name: 'standalone artifact: a missing artifact reported as fresh',
    file: 'test/webview/standaloneArtifact.ts',
    suite: 'test/unit/standaloneArtifact.test.ts',
    find: "    return { state: 'missing' };",
    replace: "    return { state: 'fresh' };",
    killedBy: 'missing test (no page on disk is not a current page)'
  },
  {
    name: 'standalone artifact: completeness check dropped (a zero-byte page written now reads as fresh)',
    file: 'test/webview/standaloneArtifact.ts',
    suite: 'test/unit/standaloneArtifact.test.ts',
    find: "  if (damage) return { state: 'corrupt', detail: damage };",
    replace: '  /* mutated: whatever the write left behind is served */',
    killedBy: 'corrupt tests (a truncated or empty artifact with the newest mtime must not read as fresh)'
  },
  {
    name: 'standalone artifact: an unlistable input tree no longer blocks a fresh verdict',
    file: 'test/webview/standaloneArtifact.ts',
    suite: 'test/unit/standaloneArtifact.test.ts',
    find: "  if (unreadable) return { state: 'unverifiable', detail: `${unreadable} could not be listed` };",
    replace: '  /* mutated: an input set that cannot be enumerated counts as evidence */',
    killedBy: 'unlistable-tree test (a src/ that cannot be read is not proof the page is current)'
  },
  {
    name: 'standalone artifact: an empty input set reads as fresh',
    file: 'test/webview/standaloneArtifact.ts',
    suite: 'test/unit/standaloneArtifact.test.ts',
    find: "  if (!newest) return { state: 'unverifiable', detail: 'no build input was found' };",
    replace: '  /* mutated: no inputs found means nothing is newer */',
    killedBy: 'no-inputs test (finding no build input at all is not evidence of freshness)'
  },

  // ── Webview suite sizing/report layout: CI structurally cannot pin these — on a runner cpus() and availableParallelism() agree, so the wrong call stays green (docs/testing.md) ──
  {
    name: 'playwright config: worker count sized from the reported core count again',
    file: 'test/webview/playwright.config.ts',
    suite: 'test/unit/playwrightConfig.test.ts',
    find: 'os.availableParallelism() / 2',
    replace: 'os.cpus().length / 2',
    killedBy: 'worker-sizing test (256 cores reported, 4 usable must size 2 workers, not 128)'
  },
  {
    name: 'playwright config: outputDir dropped back to the default that parents the HTML report',
    file: 'test/webview/playwright.config.ts',
    suite: 'test/unit/playwrightConfig.test.ts',
    find: "  outputDir: './test-results',\n",
    replace: '',
    killedBy: 'report-layout test (the html report must not sit inside the test output folder)'
  },

  // ── The fallback tiers: nothing tested them, and the universal target now rests on both (docs/image-backends.md) ──
  {
    name: 'sharpLoader: the wasm32 exemption dropped, so the retry blocks the tier it exists to reach',
    file: 'src/sharpLoader.ts',
    suite: 'test/unit/sharpLoaderTiers.test.ts',
    find: "        !request.includes('wasm32')",
    replace: "        !request.includes('wasm32-never-matches')",
    killedBy: 'WASM-retry test (wasm32 must stay resolvable while native @img is blocked)'
  },
  {
    name: 'sharpLoader: the process-global resolver left patched',
    file: 'src/sharpLoader.ts',
    suite: 'test/unit/sharpLoaderTiers.test.ts',
    find: '      Module._resolveFilename = origResolve;',
    replace: '      Module._resolveFilename = Module._resolveFilename;',
    killedBy: 'resolver-restored tests (docs/image-backends.md: resolver-always-restored)'
  },
  {
    name: 'sharpLoader: every load error retried as an old CPU',
    file: 'src/sharpLoader.ts',
    suite: 'test/unit/sharpLoaderTiers.test.ts',
    find: '    if (!isUnsupportedCpu) {',
    replace: '    if (false && !isUnsupportedCpu) {',
    killedBy: 'no-retry test (an unexpected error must report itself, not be reported as a WASM failure)'
  },
  {
    name: 'thumbnailService: the Jimp tier stops resizing, so which backend ran becomes visible',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/jimpFallback.test.ts',
    find: '    image.scaleToFit({ w: size, h: size });',
    replace: '    void size;',
    killedBy: 'Jimp thumbnail test (docs/image-backends.md: backends-agree-output — same box as the Sharp branch)'
  },
  {
    name: 'thumbnailService: the Jimp tier emits PNG where Sharp emits JPEG',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/jimpFallback.test.ts',
    find: "    return image.getBuffer('image/jpeg', { quality: 70 });",
    replace: "    return image.getBuffer('image/png');",
    killedBy: 'Jimp thumbnail test (docs/image-backends.md: backends-agree-output — both tiers store JPEG)'
  },
  {
    name: 'thumbnailService: the Jimp full-image tier reports the encoded format wrong',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/jimpFallback.test.ts',
    find: "    const pngBuffer: Buffer = await image.getBuffer('image/png');",
    replace: "    const pngBuffer: Buffer = await image.getBuffer('image/jpeg');",
    killedBy: 'Jimp full-image test (the bytes must be the PNG the reply announces)'
  },

  // ── Platform targets: a missing target is a user who cannot install, reported as an engines mismatch (docs/testing.md findings) ──
  {
    name: 'publish workflow: the alpine-x64 target dropped from the build matrix',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '            target: alpine-x64\n',
    replace: '',
    killedBy: 'target-set test (all nine VS Code platform targets plus universal must be built)'
  },
  {
    name: 'publish workflow: the alpine matrix entry loses its musl libc',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '            npm_libc: musl\n',
    replace: '',
    killedBy: 'npm-flags test (an alpine target without --libc=musl packages glibc under a musl name)'
  },
  {
    name: 'publish workflow: the libc flag never reaches npm',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: 'LIBC_FLAG="--libc=${{ matrix.npm_libc }}"',
    replace: 'LIBC_FLAG=""',
    killedBy: 'libc-passthrough test (the matrix field is inert unless the install step passes it)'
  },
  {
    name: 'publish workflow: the native prune dropped, so npm\'s restored glibc tier ships in the musl VSIX',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '          for dir in node_modules/@img/sharp-*; do\n',
    replace: '          for dir in /nonexistent/@img/sharp-*; do\n',
    killedBy: 'prune test (the flags cannot filter what the lockfile does not record; only the prune can)'
  },
  {
    name: 'publish workflow: the artifact scan stops noticing strays, so a four-tier VSIX passes again',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '            const stray = [...packed].filter(p => !expected.has(p)).sort();',
    replace: '            const stray = [];',
    killedBy: 'packed-VSIX scan tests (a per-target deny-list would leave six of the ten legs unchecked exactly this way)'
  },
  {
    name: 'publish workflow: the artifact scan stops noticing a tier that is missing',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '            const absent = [...expected].filter(p => !packed.has(p)).sort();',
    replace: '            const absent = [];',
    killedBy: 'packed-VSIX scan tests (an over-eager prune leaves a platform package with no libvips)'
  },
  {
    name: 'publish workflow: the win32 carve-out dropped, so both Windows legs expect a package that does not exist',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '              if (!pkg.startsWith("sharp-win32-")) { expected.add(pkg.replace("sharp-", "sharp-libvips-")); }',
    replace: '              expected.add(pkg.replace("sharp-", "sharp-libvips-"));',
    killedBy: 'packed-VSIX scan tests (win32 libvips ships inside the platform package)'
  },
  {
    name: 'publish workflow: an apostrophe in the scan body ends the shell string it lives in',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '// Exactly one native pair, the one this target names:',
    replace: "// Exactly one native pair, this target's own:",
    killedBy: 'scan-quote test (the step would die with a bash syntax error, checking nothing)'
  },
  {
    name: 'publish workflow: an unquoted apostrophe lands in the verify step before the node -e window',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: "        run: |\n          node -e '\n",
    replace: "        run: |\n          echo scanning for this target's own pair\n          node -e '\n",
    killedBy: 'shell-execution + scan-quote tests (bash exits 2 before the scan runs, and a quote count that starts at the node -e window never sees it)'
  },
  {
    name: 'publish workflow: the verify step swallows its own failure, so a stray-carrying VSIX still publishes',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: "\n          '\n\n      - name: Upload artifact",
    replace: "\n          ' || true\n\n      - name: Upload artifact",
    killedBy: 'shell-execution test (the scan still exits 1; only running the whole step under bash sees the job go green regardless)'
  },

  // ── A pull request builds every VSIX and publishes nothing: the ten-leg recipe used to run first at tag time ──
  {
    name: 'publish on a PR: the pull_request trigger dropped, so nothing is packaged until the tag',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '\n  pull_request:\n',
    replace: '\n',
    killedBy: 'PR-builds test (with no pull_request trigger not one of the ten legs runs before the irreversible step)'
  },
  {
    name: 'publish on a PR: the publish job loses its event gate, so a pull request could reach a marketplace',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: "    if: ${{ github.event_name != 'pull_request' }}\n    runs-on: ubuntu-latest\n\n    steps:",
    replace: '    runs-on: ubuntu-latest\n\n    steps:',
    killedBy: 'PR-publishes-nothing test (the step-level conditions let a push-triggered PR run straight through)'
  },
  {
    name: 'publish on a PR: the build job stops depending on the full three-OS matrix',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '    needs: [test-full]\n',
    replace: '',
    killedBy: 'tag-gating test (a tag could then publish a build that fails on Windows)'
  },
  {
    name: 'publish on a PR: the build gate stops requiring test-full to have succeeded',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: "needs['test-full'].result == 'success'",
    replace: 'true',
    killedBy: 'tag-gating test (an if: replaces the implicit success(), so a failed gate no longer stops the build)'
  },
  {
    name: 'publish on a PR: the build condition uses always(), so a cancelled run still builds',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: "    if: ${{ !cancelled() && (github.event_name == 'pull_request'",
    replace: "    if: ${{ always() && (github.event_name == 'pull_request'",
    killedBy: 'tag-gating test (always() is the documented trap: it runs past a cancellation !cancelled() refuses)'
  },
  {
    name: 'publish on a PR: test-full calls test.yml on a pull request, doubling the three-OS matrix',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: "    # This IS test.yml, which triggers on pull_request itself — calling it again would double the matrix.\n    if: ${{ github.event_name != 'pull_request' }}\n",
    replace: '',
    killedBy: 'no-duplicate-work test (test-full IS the workflow already running on the PR)'
  },
  {
    name: 'publish on a PR: superseded-run cancellation applied to tag runs too',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
    replace: '  cancel-in-progress: true',
    killedBy: 'concurrency test (a publish cut mid-flight leaves the two marketplaces half-updated)'
  },
  {
    name: 'publish on a PR: the package step opts out on a pull request, so the PR build proves nothing',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '      - name: Package extension\n        shell: bash\n',
    replace: "      - name: Package extension\n        if: ${{ github.event_name != 'pull_request' }}\n        shell: bash\n",
    killedBy: 'same-steps test (a green PR build that packaged nothing is worse than no PR build)'
  },
  {
    name: 'publish on a PR: a job renamed out from under the model, so the reachability cases cover nothing',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '  codium-smoke:\n    needs: build',
    replace: '  smoke:\n    needs: build',
    killedBy: 'job-set test (a model that silently stops naming a job stops proving anything about it)'
  },
  {
    name: 'publish on a PR: the ten-leg recipe copied into test.yml',
    file: '.github/workflows/test.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: '      - run: npm run compile\n      - run: npx tsc --noEmit -p tsconfig.json',
    replace: '      - run: npm run compile\n      - run: npx vsce package --target linux-x64\n      - run: npx tsc --noEmit -p tsconfig.json',
    killedBy: 'one-recipe test (a second copy of the packaging steps is exactly what drifts from the first)'
  },
  {
    name: 'publish on a PR: the implicit success() rule dropped from the workflow model',
    file: 'test/unit/publishTargets.test.ts',
    suite: 'test/unit/publishTargets.test.ts',
    find: '  return namesStatusFunction(expr) ? value : ctx.status.success && value;',
    replace: '  return value;',
    killedBy: 'Actions-semantics test (a model that ignores the implicit success() would call a doomed build green)'
  },
  {
    name: 'publish on a PR: codium-smoke left to the implicit success(), so the gates a PR skips skip it too',
    file: '.github/workflows/publish.yml',
    suite: 'test/unit/publishTargets.test.ts',
    find: "    if: ${{ !cancelled() && needs.build.result == 'success' }}\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/download-artifact@v7",
    replace: '    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/download-artifact@v7',
    killedBy: 'PR build test (every real PR run skipped the install check while the model called it green)'
  },
  {
    name: 'publish on a PR: the workflow model reads a skip one hop deep instead of down the whole chain',
    file: 'test/unit/publishTargets.test.ts',
    suite: 'test/unit/publishTargets.test.ts',
    find: '  const ancestors = ancestorsOf(id);',
    replace: '  const ancestors = needsOf(id);',
    killedBy: 'Actions-semantics test (the one-hop model is how codium-smoke read green on a PR it never ran on)'
  },

  // ── The emptied comparison's terminal notice, and the sweep's root-existence edge ──
  {
    name: 'emptyNotice: a comparison with rows but no columns counted as drawable',
    file: 'src/webview/emptyNotice.ts',
    suite: 'test/unit/emptyNotice.test.ts',
    find: '  if (input.tupleCount > 0 && input.modalityCount > 0) return null;',
    replace: '  if (input.tupleCount > 0 || input.modalityCount > 0) return null;',
    killedBy: 'zero-columns test (removeModalityStep leaves the emptied rows behind, and that shape must still speak)'
  },
  {
    name: 'emptyNotice: zero rows no longer ends the drawing (the last frame survives again)',
    file: 'src/webview/emptyNotice.ts',
    suite: 'test/unit/emptyNotice.test.ts',
    find: '  if (input.tupleCount > 0 && input.modalityCount > 0) return null;',
    replace: '  if (input.modalityCount > 0) return null;',
    killedBy: 'zero-rows test (the per-file sweep path empties the rows first, whatever the columns still say)'
  },
  {
    name: 'emptyNotice: a missing root outranks content (the notice survives the folder returning)',
    file: 'src/webview/emptyNotice.ts',
    suite: 'test/unit/emptyNotice.test.ts',
    find: '  if (input.tupleCount > 0 && input.modalityCount > 0) return null;',
    replace: '  if (input.missingRootPath === null && input.tupleCount > 0 && input.modalityCount > 0) return null;',
    killedBy: 'recovery test (a dead end that outlives the folder is worse than the spinner it replaced)'
  },
  {
    name: 'emptyNotice: the two facts collapsed into one (a deleted folder reads as deleted files)',
    file: 'src/webview/emptyNotice.ts',
    suite: 'test/unit/emptyNotice.test.ts',
    find: '  if (input.missingRootPath !== null) {',
    replace: '  if (false) {',
    killedBy: 'named-folder test (the path is the whole point of the message the host can establish)'
  },
  {
    name: 'emptyNotice: the generic case stops saying what happened',
    file: 'src/webview/emptyNotice.ts',
    suite: 'test/unit/emptyNotice.test.ts',
    find: "  return { title: 'Nothing left to compare', detail: 'Every image in this comparison was deleted or moved.' };",
    replace: "  return { title: 'Nothing left to compare', detail: '' };",
    killedBy: 'two-facts test (an emptied comparison must still name its own fact)'
  },
  {
    name: 'root edge: a failed base-dir listing swallowed again (the reported bug)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '      await this.reportRootExistence(state, false);\n      return;',
    replace: '      return;',
    killedBy: 'root-gone test (rm -rf on the root must be a fact of its own, not N file deletions)'
  },
  {
    name: 'root edge: the return never posted (the notice becomes a dead end)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '    await this.reportRootExistence(state, true);',
    replace: '    void 0;',
    killedBy: 'root-returns test (these directories are experiment outputs; they come back)'
  },
  {
    name: 'root edge: posted every cycle instead of on the transition',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '    if (state.disposed || missing === (state.rootMissing ?? false)) return;',
    replace: '    if (state.disposed) return;',
    killedBy: 'edge-not-heartbeat test (a panel already showing the notice is told again every 10s)'
  },
  {
    name: 'root edge: the folder no longer named',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: "    this.postToPanel(state, { type: 'rootMissing', path: missing ? state.baseUri.fsPath : null });",
    replace: "    this.postToPanel(state, { type: 'rootMissing', path: null });",
    killedBy: 'root-gone test (the extension knows the path, and a nameless notice is the vague one it replaced)'
  },
  {
    name: "root edge: the re-verifying probe's verdict inverted",
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '        await fs.promises.stat(state.baseUri.fsPath);\n      } catch {\n        missing = true;\n      }',
    replace: '        await fs.promises.stat(state.baseUri.fsPath);\n        missing = true;\n      } catch {\n      }',
    killedBy: 'root-gone test (a probe read backwards reports a live root and stays silent about a dead one)'
  },
  {
    name: 're-adoption: the re-adopted directory adopted but never watched',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/rootReadoption.test.ts',
    find: '        if (!state.watchedDirs.has(dirUri.path)) {\n          state.watchedDirs.add(dirUri.path);\n          this.watchDirectory(state, dirUri.path, scheme, true);\n        }',
    replace: '        if (false) {\n          state.watchedDirs.add(dirUri.path);\n          this.watchDirectory(state, dirUri.path, scheme, true);\n        }',
    killedBy: 'watcher test (a column discovered later must arm its own watcher or stay deaf until reopen)'
  },
  {
    name: 're-adoption: the scheme read only from a file the emptied scan no longer has (the notice becomes permanent)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/rootReadoption.test.ts',
    find: '    const scheme = state.scanResult.tuples[0]?.images[0]?.uri.scheme ?? state.baseUri.scheme;\n\n    state.adoptingDirs.add(dirUri.path);',
    replace: '    const scheme = state.scanResult.tuples[0]?.images[0]?.uri.scheme;\n    if (!scheme) return;\n\n    state.adoptingDirs.add(dirUri.path);',
    killedBy: 'root-recreated test (adoption returned before its first filesystem call, so the folder could never come back)'
  },
  {
    name: 're-adoption bed: flush() stops awaiting the write, so the pack lands after teardown returns',
    file: 'src/thumbnailService.ts',
    suite: 'test/unit/rootReadoption.test.ts',
    find: '    await snapshot;',
    replace: '    void snapshot;',
    killedBy: 'the teardown quiet window (a pack still being written while afterAll rmdirs the cache dir is ENOTEMPTY on Windows)'
  },
  {
    name: 'root edge: the failed listing reported without re-verifying',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/pollCost.test.ts',
    find: '    let missing = false;\n    if (!listed) {',
    replace: '    let missing = !listed;\n    if (false) {',
    killedBy: 'unreadable-root test (unreadable is not gone, and telling the user it is is a lie)'
  },
  {
    name: 'published comparison: a manifest path with a .. segment is accepted (the page fetches outside its directory)',
    file: 'standalone/publishedPath.ts',
    suite: 'test/unit/publishedComparison.test.ts',
    find: "s => s === '.' || s === '..' || s === ''",
    replace: "s => s === '.' || s === ''",
    killedBy: 'leave-the-page-directory test (a listing may only name files beside the page)'
  },
  {
    name: 'published comparison: a manifest path with a . segment is accepted (the scan sees one "." column and blames the images)',
    file: 'standalone/publishedPath.ts',
    suite: 'test/unit/publishedComparison.test.ts',
    find: "s => s === '.' || s === '..' || s === ''",
    replace: "s => s === '..' || s === ''",
    killedBy: 'leave-the-page-directory test (./gt/a.png is refused, not opened as a "." column)'
  },
  {
    name: 'published comparison: an empty manifest is accepted (an empty comparison instead of the reported error)',
    file: 'standalone/fsBackends.ts',
    suite: 'test/unit/publishedComparison.test.ts',
    find: '  if (!Array.isArray(files) || files.length === 0) throw',
    replace: '  if (!Array.isArray(files)) throw',
    killedBy: 'no-files test'
  },
  {
    name: 'published comparison: files fetched by their backend path, not the manifest-relative one',
    file: 'standalone/fsBackends.ts',
    suite: 'test/unit/publishedComparison.test.ts',
    find: '    arrayBuffer: () => fetchFile(path),',
    replace: '    arrayBuffer: () => fetchFile(`comparison/${path}`),',
    killedBy: 'relative-fetch test (the page would request comparison/<path>, which no publisher uploads)'
  },
  {
    name: "published comparison: an init stating no capabilities claims a PPTX export",
    file: "src/webview/contextMenuModel.ts",
    suite: "test/unit/contextMenuModel.test.ts",
    find: "  exportPptx: false,\n  copyResults: false,\n};",
    replace: "  exportPptx: true,\n  copyResults: false,\n};",
    killedBy: "no-flags test (an unstated capability is absent, never assumed)"
  },
  {
    name: "published comparison: the readOnly flag never reaches the wire",
    file: "src/initPayload.ts",
    suite: "test/unit/initPayload.test.ts",
    find: "...(img && isReadOnly?.(tupleIndex, modality) ? { readOnly: true as const } : {}),",
    replace: "...({}),",
    killedBy: "readOnly test (a listed original would offer a Delete that fails)"
  },
  {
    name: "published comparison: a placeholder slot is flagged readOnly",
    file: "src/initPayload.ts",
    suite: "test/unit/initPayload.test.ts",
    find: "...(img && isReadOnly?.(tupleIndex, modality) ?",
    replace: "...(isReadOnly?.(tupleIndex, modality) ?",
    killedBy: "readOnly test (a missing file is no file: never flagged, never asked about)"
  },
  {
    name: "published comparison: an unknown host is defaulted instead of reported",
    file: "standalone/fsBackends.ts",
    suite: "test/unit/publishedComparison.test.ts",
    find: "  if (host !== undefined && !isHostRegimeName(host)) throw",
    replace: "  if (false && !isHostRegimeName(host)) throw",
    killedBy: "unknown-host test (a guessed regime could offer an export its host blocks)"
  },
  {
    name: "published comparison: an empty thumbs list is accepted",
    file: "standalone/fsBackends.ts",
    suite: "test/unit/publishedComparison.test.ts",
    find: "(!Array.isArray(thumbs) || thumbs.length === 0)",
    replace: "!Array.isArray(thumbs)",
    killedBy: "thumbs-list test (validated exactly like files)"
  },
  {
    name: "published comparison: thumbs paths may leave the page directory",
    file: "standalone/fsBackends.ts",
    suite: "test/unit/publishedComparison.test.ts",
    find: "  if (thumbs !== undefined) assertRelativePaths(thumbs);",
    replace: "  /* mutated: thumbs paths unchecked */",
    killedBy: "thumbs-list test (../t.json, /t.json, a URL are refused)"
  },
  {
    name: "published comparison: the claude-artifact regime offers PPTX",
    file: "standalone/hostRegimes.ts",
    suite: "test/unit/publishedComparison.test.ts",
    find: "capabilities: { exportPptx: false, copyResults: true },",
    replace: "capabilities: { exportPptx: true, copyResults: true },",
    killedBy: "regime-flags test (an export the frame blocks would report success with nothing saved)"
  },
  {
    name: "published comparison: a prototype key passes as a regime name",
    file: "standalone/hostRegimes.ts",
    suite: "test/unit/publishedComparison.test.ts",
    find: "Object.prototype.hasOwnProperty.call(HOST_REGIMES, name)",
    replace: "name in HOST_REGIMES",
    killedBy: "unknown-host test (\"constructor\" and \"__proto__\" are no regimes)"
  },
  {
    name: "published comparison: the viewer layer writes over a listed file",
    file: "standalone/viewerLayer.ts",
    suite: "test/unit/viewerLayer.test.ts",
    find: "      refuseListed(path);\n      const bytes = content.slice();",
    replace: "      const bytes = content.slice();",
    killedBy: "refuses-to-write test (docs/standalone.md: published-originals-never-written)"
  },
  {
    name: "published comparison: the viewer layer deletes a listed file",
    file: "standalone/viewerLayer.ts",
    suite: "test/unit/viewerLayer.test.ts",
    find: "      refuseListed(path);\n      if (!layer.delete(path))",
    replace: "      if (!layer.delete(path))",
    killedBy: "refuses-to-delete test (a listed delete must say read-only, not \"no such file\")"
  },
  {
    name: "published comparison: reads prefer the listing over the layer",
    file: "standalone/viewerLayer.ts",
    suite: "test/unit/viewerLayer.test.ts",
    find: "readFile: async path => layer.get(path)?.slice() ?? base.fs.readFile(path),",
    replace: "readFile: async path => (listedPaths.has(path) ? undefined : layer.get(path)?.slice()) ?? base.fs.readFile(path),",
    killedBy: "prefers-the-layer test"
  },
  {
    name: "published comparison: the viewer layer forgets its writes on reload",
    file: "standalone/viewerLayer.ts",
    suite: "test/unit/viewerLayer.test.ts",
    find: "      await persist(() => store.put(namespace, path.substring(prefix.length), bytes));",
    replace: "      void 0;",
    killedBy: "reload test (votes and crops must survive a reload)"
  },
  {
    name: "published comparison: the layer namespace is the whole origin",
    file: "standalone/viewerLayer.ts",
    suite: "test/unit/viewerLayer.test.ts",
    find: "  return url.href.substring(0, url.href.lastIndexOf('/') + 1);",
    replace: "  return `${url.origin}/`;",
    killedBy: "namespace test (two comparisons on one origin would share votes)"
  },
  {
    name: "published comparison: every path reads as read-only",
    file: "standalone/viewerLayer.ts",
    suite: "test/unit/viewerLayer.test.ts",
    find: "isReadOnly: path => listedPaths.has(path) }",
    replace: "isReadOnly: () => true }",
    killedBy: "read-only-flag test (the viewer could never delete its own crops)"
  },
  {
    name: "published comparison: one refused write stops every later write persisting",
    file: "standalone/viewerLayer.ts",
    suite: "test/unit/viewerLayer.test.ts",
    find: "    return act().catch(() => undefined);",
    replace: "    return act().catch(() => { persistent = false; });",
    killedBy: "refused-write test (one crop over the quota must not leave later votes unsaved)"
  },
  {
    name: "published comparison: a refusing store breaks the comparison",
    file: "standalone/viewerLayer.ts",
    suite: "test/unit/viewerLayer.test.ts",
    find: "  } catch {\n    persistent = false;\n  }",
    replace: "  } catch {\n    throw new Error('storage refused');\n  }",
    killedBy: "memory-fallback test (a private window must still vote for the visit)"
  },
  {
    name: "published comparison: one bad thumbs file fails the whole load",
    file: "standalone/packedThumbs.ts",
    suite: "test/unit/packedThumbs.test.ts",
    find: "    if (result.status !== 'fulfilled') continue;",
    replace: "    if (result.status !== 'fulfilled') throw result.reason;",
    killedBy: "drop-a-bad-file test (docs/standalone.md: packed-thumbs-never-required)"
  },
  {
    name: "published comparison: a thumbs file that never answers stalls the strip",
    file: "standalone/packedThumbs.ts",
    suite: "test/unit/packedThumbs.test.ts",
    find: "    const timer = setTimeout(() => reject(new Error(`${path}: timed out`)), timeoutMs);",
    replace: "    const timer = setTimeout(() => undefined, timeoutMs);",
    killedBy: "never-answers test (times out instead of passing)"
  },
  {
    name: "sharing script: thumbs files ignore the text-file limit",
    file: "standalone/packedThumbs.ts",
    suite: "test/unit/packedThumbs.test.ts",
    find: "    if (maxBytes !== null && size + added > maxBytes) flush();",
    replace: "    /* mutated: never split */",
    killedBy: "split test (every thumbs file within the limit)"
  },
  {
    name: "sharing script: a thumbnail too big for any file is dropped silently",
    file: "standalone/packedThumbs.ts",
    suite: "test/unit/packedThumbs.test.ts",
    find: "      oversized.push(entry.path);\n      continue;",
    replace: "      continue;",
    killedBy: "oversized test (reported, never dropped)"
  },
  {
    name: "pack parse: a file of another format read as this one",
    file: "standalone/packedThumbs.ts",
    suite: "test/unit/packedThumbs.test.ts",
    find: "  if (parsed?.format !== format) throw new Error(`not an ${format} file`);\n",
    replace: "",
    killedBy: "unknown-format test (a thumbs file read as an image pack, or a later format as this one)"
  },
  {
    name: "pack parse: entries that are no object read as a pack",
    file: "standalone/packedThumbs.ts",
    suite: "test/unit/packedThumbs.test.ts",
    find: "  if (typeof entries !== 'object' || entries === null || Array.isArray(entries)) throw new Error('no entries');\n",
    replace: "",
    killedBy: "unknown-format test (entries: [] is refused)"
  },
  {
    name: "pack parse: a thumbs entry with empty data kept, so its thumbnail is no image",
    file: "standalone/packedThumbs.ts",
    suite: "test/unit/packedThumbs.test.ts",
    find: "keepsEmpty = false): Map",
    replace: "keepsEmpty = true): Map",
    killedBy: "skips-no-data test (docs/standalone.md: packed-thumbs-never-required)"
  },
  {
    name: "image packs: only the thumbs mimes read back, so a GIF or WebP image never loads",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "(mime): mime is string => typeof mime === 'string'",
    replace: "(mime): mime is string => mime === 'image/png' || mime === 'image/jpeg'",
    killedBy: "any-mime test (docs/standalone.md: packed-images-read-as-files)"
  },
  {
    name: "image packs: a pack fetched again for every read",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "    if (known) return known;\n",
    replace: "",
    killedBy: "once-per-pack test (docs/standalone.md: packed-images-read-as-files)"
  },
  {
    name: "image packs: a failed pack fetch is kept, so its images never load",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "    loading.catch(() => loads.delete(file));",
    replace: "    loading.catch(() => undefined);",
    killedBy: "retry test (the next read fetches the pack again)"
  },
  {
    name: "image packs: a path no pack holds is never fetched by itself",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "      if (file === undefined) return fetchFile(path);",
    replace: "      if (file === undefined) throw new Error(`${path}: in no pack`);",
    killedBy: "unpacked-path test (a manifest without imagePacks would open nothing)"
  },
  {
    name: "image packs: an entry read as its base64 text, not its bytes",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "        const bytes = entry.data === '' ? new Uint8Array(0) : decodePackedThumb(entry);",
    replace: "        const bytes = new TextEncoder().encode(entry.data);",
    killedBy: "byte-for-byte read tests"
  },
  {
    name: "image packs: an entry with empty data skipped, so a 0-byte image is not in its pack",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "(mime): mime is string => typeof mime === 'string', true)",
    replace: "(mime): mime is string => typeof mime === 'string')",
    killedBy: "0-byte test (docs/standalone.md: packed-images-read-as-files)"
  },
  {
    name: "image packs: a 0-byte entry decoded as no bytes, so its read fails",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "entry.data === '' ? new Uint8Array(0) : decodePackedThumb(entry)",
    replace: "decodePackedThumb(entry)",
    killedBy: "0-byte test (docs/standalone.md: packed-images-read-as-files)"
  },
  {
    name: "image packs: a row split though it fits a pack whole",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "    if (!fits(rowBytes) && EMPTY_PACK_BYTES + rowBytes <= maxBytes) flush();\n",
    replace: "",
    killedBy: "whole-row test (a viewer opening a row would fetch two packs)"
  },
  {
    name: "image packs: a pack grows past its limit",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "      if (!fits(sizes[i])) flush();",
    replace: "      /* mutated: never split */",
    killedBy: "within-limit tests"
  },
  {
    name: "image packs: an image too big for any pack is packed anyway, over the limit",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "      if (EMPTY_PACK_BYTES + sizes[i] > maxBytes) return;\n",
    replace: "",
    killedBy: "too-big test (in no pack, so staged as its own file)"
  },
  {
    name: "image packs: the planned size leaves out base64 padding",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "4 * Math.ceil(bytes / 3)",
    replace: "Math.ceil(bytes * 4 / 3)",
    killedBy: "exact-size test (docs/standalone.md: packs-counted-not-images)"
  },
  {
    name: "image packs: a pack fills the host's whole text-file limit, no margin",
    file: "standalone/packedImages.ts",
    suite: "test/unit/packedImages.test.ts",
    find: "Math.floor(maxBytesPerTextFile * IMAGE_PACK_LIMIT_SHARE)",
    replace: "maxBytesPerTextFile",
    killedBy: "size-limit test"
  },
  {
    name: "published comparison: an image pack may name a file the listing lacks",
    file: "standalone/fsBackends.ts",
    suite: "test/unit/publishedComparison.test.ts",
    find: "typeof p !== 'string' || !listed.has(p) || held.has(p)",
    replace: "typeof p !== 'string' || held.has(p)",
    killedBy: "unlisted-path test (a pack would add a file the listing does not have)"
  },
  {
    name: "published comparison: one file in two image packs is accepted",
    file: "standalone/fsBackends.ts",
    suite: "test/unit/publishedComparison.test.ts",
    find: "|| !listed.has(p) || held.has(p))",
    replace: "|| !listed.has(p))",
    killedBy: "two-packs test"
  },
  {
    name: "published comparison: an image pack file may leave the page directory",
    file: "standalone/fsBackends.ts",
    suite: "test/unit/publishedComparison.test.ts",
    find: "    assertRelativePaths([file]);\n",
    replace: "",
    killedBy: "pack-file-path test (../p.json, /p.json, a URL are refused)"
  },
  {
    name: "published comparison: image packs dropped from the manifest",
    file: "standalone/fsBackends.ts",
    suite: "test/unit/publishedComparison.test.ts",
    find: "imagePacks: imagePacks ?? []",
    replace: "imagePacks: []",
    killedBy: "reads-the-image-packs test"
  },
  {
    name: "sharing script: packed images counted as files of their own",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  const ownFiles = imageFiles.filter(f => !inPack.has(f.path));",
    replace: "  const ownFiles = imageFiles;",
    killedBy: "509-image test (packed, it is four files) (docs/standalone.md: packs-counted-not-images)"
  },
  {
    name: "sharing script: packed images skip the type checks",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  const images = [...own, ...packed];",
    replace: "  const images = own;",
    killedBy: "packed-tif tests (packing never admits an image the host refuses)"
  },
  {
    name: "sharing script: image packs must fit the first publish call",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  const lead = texts.filter(f => f.kind !== 'imagePack');",
    replace: "  const lead = texts;",
    killedBy: "later-publish-calls test"
  },
  {
    name: "sharing script: a file-count refusal suggests --pack-images to a run that packed",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "    const hint = packing ? '' : ",
    replace: "    const hint = packs.length > 0 ? '' : ",
    killedBy: "pack-images-hint test (an agent would re-run with the flag it already gave)"
  },
  {
    name: "sharing script: images packed in path order, not by row",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (!images.some(img => img.path.includes('/'))) return [[...images]];",
    replace: "  return images.map(img => [img]);",
    killedBy: "whole-rows staging tests"
  },
  {
    name: "sharing script: rows packed in string order, not the page's natural order",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "[...rows.keys()].sort(naturalCompare)",
    replace: "[...rows.keys()].sort()",
    killedBy: "r1/r2/r10 staging test"
  },
  {
    name: "sharing script: a pack staged at another size than the one checked",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "      if (utf8Length(text) !== plannedPacks[i].bytes) throw",
    replace: "      if (false) throw",
    killedBy: "changed-size test"
  },
  {
    name: "sharing script: packed images re-encoded instead of read",
    file: "standalone/shareNodeIo.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  readBytes: p => readFile(p),",
    replace: "  readBytes: async p => new Uint8Array(await sharp(await readFile(p)).toBuffer()),",
    killedBy: "packed byte-for-byte staging test (docs/standalone.md: pack-refuses-never-alters)"
  },
  {
    name: "sharing script: sharp handed the source path, which libvips can keep locked on Windows",
    file: "standalone/shareNodeIo.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "sharp(await readFile(source))",
    replace: "sharp(source)",
    killedBy: "bytes-never-the-path test (the sharp seam judges what a POSIX runner cannot see)"
  },
  {
    name: "sharing script: loose images win over image subdirectories",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (columns.length > 0) return columns;",
    replace: "  if (false) return columns;",
    killedBy: "byte-for-byte staging test (the extension reads a folder of columns as columns)"
  },
  {
    name: "sharing script: session labels ignored",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "      const column = dir.label ?? derived;",
    replace: "      const column = derived;",
    killedBy: "labelled-session test"
  },
  {
    name: "sharing script: a flat basename collision overwrites",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "    if (sources.length > 1) problems.push(",
    replace: "    if (false) problems.push(",
    killedBy: "file-list collision test"
  },
  {
    name: "sharing script: types the host does not serve are staged",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (unserved.length > 0) {",
    replace: "  if (false) {",
    killedBy: "unserved-types test (docs/standalone.md: pack-refuses-never-alters)"
  },
  {
    name: "sharing script: the file count leaves out the page, manifest and thumbs",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (files.length > limits.maxFilesPerVersion) {",
    replace: "  if (images.length > limits.maxFilesPerVersion) {",
    killedBy: "per-version file-count test"
  },
  {
    name: "sharing script: a refused comparison is staged anyway",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (violations.length > 0) throw new ShareRefusal(violations);",
    replace: "  if (false) throw new ShareRefusal(violations);",
    killedBy: "thumbs-push-over test (the post-thumbnail check is the one that sees the thumbs files)"
  },
  {
    name: "sharing script: a non-empty --out is staged into",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (outKind === 'dir' && (await io.list(options.out)).length > 0) early.push(",
    replace: "  if (false) early.push(",
    killedBy: "non-empty --out test"
  },
  {
    name: "sharing script: a failed stage leaves its files behind",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "    if (createdOut) await io.removeTree(options.out).catch(() => undefined);",
    replace: "    if (false) await io.removeTree(options.out).catch(() => undefined);",
    killedBy: "staging-failure test"
  },
  {
    name: "sharing script: thumbnails at the strip size, not twice it",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "THUMBNAIL_SIZE * 2, mime, THUMBNAIL_JPEG_QUALITY",
    replace: "THUMBNAIL_SIZE, mime, THUMBNAIL_JPEG_QUALITY",
    killedBy: "thumbnail-size test (200 px longest side)"
  },
  {
    name: "sharing script: limits not taken from the named regime",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  const limits = hostRegime(options.host).limits;",
    replace: "  const limits = hostRegime('static').limits;",
    killedBy: "refusal tests (docs/standalone.md: host-regime-is-one-table)"
  },
  {
    name: "sharing script: batches ignore the per-publish byte cap",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "(current.length + 1 > limits.maxFilesPerPublish || bytes + f.bytes > limits.maxBytesPerPublish)",
    replace: "(current.length + 1 > limits.maxFilesPerPublish)",
    killedBy: "batching test (every batch within 64 MB)"
  },
  {
    name: "sharing script: the page, manifest and thumbs do not lead batch 0",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  const ordered = [...files.filter(f => f.kind !== 'image'), ...files.filter(f => f.kind === 'image')];",
    replace: "  const ordered = [...files];",
    killedBy: "batching test (batch 0 carries the page, manifest and thumbs)"
  },
  {
    name: "sharing script: images re-encoded instead of copied",
    file: "standalone/shareNodeIo.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  copyFile: (from, to) => copyFile(from, to),",
    replace: "  copyFile: async (from, to) => { await sharp(from).toFile(to); },",
    killedBy: "byte-for-byte staging test (docs/standalone.md: pack-refuses-never-alters)"
  },
  {
    name: "sharing script: small images enlarged into thumbnails",
    file: "standalone/shareNodeIo.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "withoutEnlargement: true",
    replace: "withoutEnlargement: false",
    killedBy: "thumbnail test (a 50x30 PNG stays 50x30)"
  },
  {
    name: "sharing script: staged paths not checked against the page's listing rule",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "    if (!isPublishedPath(img.path)) out.push(",
    replace: "    if (false) out.push(",
    killedBy: "unopenable-paths test (a path the page refuses would stage and report success)"
  },
  {
    name: "sharing script: the colon lookalike dropped from the table",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  ':': '\\uA789',\n",
    replace: "",
    killedBy: "colon-label test (a \"Model: A\" label must stage under its lookalike, and the page must open it)"
  },
  {
    name: "sharing script: a trailing dot or space passes as a safe name",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: " || /[. ]$/.test(safe)) return null;",
    replace: ") return null;",
    killedBy: "unsafe-label test (refused, naming the label to change)"
  },
  {
    name: "sharing script: a file list the page would read back short is staged",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (dropped.length > 0) return [",
    replace: "  if (false) return [",
    killedBy: "file-list _cropNN test (docs/session-files.md: folder-of-images-is-a-file-list)"
  },
  {
    name: "sharing script: the checks run after the thumbnails are built",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (before.length > 0) throw new ShareRefusal(before);",
    replace: "  if (false) throw new ShareRefusal(before);",
    killedBy: "refuses-before-any-thumbnail test"
  },
  {
    name: "sharing script: names differing only in case are not folded",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "const folded = (name: string): string => name.normalize('NFC').toLowerCase();",
    replace: "const folded = (name: string): string => name.normalize('NFC');",
    killedBy: "case-only collision tests (macOS and Windows would merge Pred and pred)"
  },
  {
    name: "sharing script: NFC and NFD spellings of a name are not folded",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "const folded = (name: string): string => name.normalize('NFC').toLowerCase();",
    replace: "const folded = (name: string): string => name.toLowerCase();",
    killedBy: "case-or-normalization collision test (macOS would merge café and café)"
  },
  {
    name: "sharing script: a folder of one loose image is staged",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (loose.length < MODES[3].minColumns) throw new ShareRefusal(",
    replace: "  if (loose.length < 1) throw new ShareRefusal(",
    killedBy: "one-loose-image test (the page would not open it)"
  },
  {
    name: "sharing script: a session with one image directory is staged as a one-column folder",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "    if (imageful < MODES[2].minColumns) {",
    replace: "    if (imageful < 1) {",
    killedBy: "fewer-than-two-image-directories test (the extension refuses that session)"
  },
  {
    name: "sharing script: later batches leave out the page each publish call sends",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "      current = [...page];",
    replace: "      current = [];",
    killedBy: "batching test (every batch starts with the page, counted within the caps)"
  },
  {
    name: "sharing script: the per-image limit unchecked",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  const bigImages = images.filter(f => f.bytes > limits.maxBytesPerImage);",
    replace: "  const bigImages: StagedFile[] = [];",
    killedBy: "per-image-limit test"
  },
  {
    name: "sharing script: the per-text-file limit unchecked",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  const bigTexts = texts.filter(f => f.bytes > limits.maxBytesPerTextFile);",
    replace: "  const bigTexts: StagedFile[] = [];",
    killedBy: "text-file-limit test"
  },
  {
    name: "sharing script: the total-size limit unchecked",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (total > limits.maxBytesPerVersion) out.push(",
    replace: "  if (false) out.push(",
    killedBy: "total-size test"
  },
  {
    name: "sharing script: page, manifest and thumbs over one publish call by bytes pass",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (lead.length > limits.maxFilesPerPublish || textBytes > limits.maxBytesPerPublish) {",
    replace: "  if (lead.length > limits.maxFilesPerPublish) {",
    killedBy: "one-publish-call test (75 MB of page, manifest and thumbs)"
  },
  {
    name: "sharing script: a session mixing files and directories is laid out",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (dirs.length > 0 && files.length > 0) throw new ShareRefusal(['Cannot mix files and directories in one session']);",
    replace: "",
    killedBy: "mixed-session test"
  },
  {
    name: "sharing script: two columns made one folder by the table are staged together",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "      if (earlier !== undefined && earlier !== img.column) {",
    replace: "      if (false) {",
    killedBy: "share-a-folder test (the refusal names both columns and the label to change)"
  },
  {
    name: "sharing script: a control character passes as a safe name",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (safe === '' || /[\\u0000-\\u001f\\u007f]/.test(safe) || /[. ]$/.test(safe)) return null;",
    replace: "  if (safe === '' || /[. ]$/.test(safe)) return null;",
    killedBy: "control-character label test"
  },
  {
    name: "sharing script: a png named as the input is read as a session",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (kind === 'file' && input.toLowerCase().endsWith('.imagecompare')) {",
    replace: "  if (kind === 'file') {",
    killedBy: "not-a-folder-or-session test"
  },
  {
    name: "sharing script: a folder with no images reaches the one-image check",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (loose.length === 0) throw new ShareRefusal([`No images to share in",
    replace: "  if (false) throw new ShareRefusal([`No images to share in",
    killedBy: "no-images folder test (an empty folder must be refused, not crash)"
  },
  {
    name: "sharing script: an unparsable session escapes as a crash",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "    throw new ShareRefusal([`${sessionPath}: ${err instanceof Error ? err.message : String(err)}`]);",
    replace: "    throw err;",
    killedBy: "unparsable-session test"
  },
  {
    name: "sharing script: a session of no existing image is laid out empty",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (flat.length === 0) throw new ShareRefusal([`${sessionPath}: lists no existing images or directories`]);",
    replace: "",
    killedBy: "no-existing-image session test"
  },
  {
    name: "sharing script: a file list of one image is staged",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (images.length < MODES[3].minColumns) return [`A file list needs",
    replace: "  if (false) return [`A file list needs",
    killedBy: "one-image file-list test (the page would not open it)"
  },
  {
    name: "sharing script: a file name no lookalike can fix is dropped silently",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "    if (name === null) problems.push(",
    replace: "    if (false) problems.push(",
    killedBy: "unsafe-file-name test (a comparison must never lose a file)"
  },
  {
    name: "sharing script: an --out that is a file is staged into",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "  if (outKind === 'file') early.push(",
    replace: "  if (false) early.push(",
    killedBy: "out-is-a-file test"
  },
  {
    name: "sharing script: a module the script bundles reaches vscode",
    file: "standalone/sharePlan.ts",
    suite: "test/unit/shareComparison.test.ts",
    find: "import { enumeratedImages } from '../src/cropPlan';",
    replace: "import { enumeratedImages } from '../src/cropPlan';\nimport '../src/fileService';",
    killedBy: "no-vscode bundle test (the script bundles with no vscode stand-in)"
  },
  {
    name: "saved view: the order is applied by position instead of by name",
    file: "src/webview/viewState.ts",
    suite: "test/unit/viewState.test.ts",
    find: "names.map(n => modalityNames.indexOf(n))",
    replace: "names.map((_, i) => i)",
    killedBy: "order-by-name test (docs/standalone.md: view-restored-by-name)"
  },
  {
    name: "saved view: a modality the save never saw is dropped instead of appended",
    file: "src/webview/viewState.ts",
    suite: "test/unit/viewState.test.ts",
    find: "  modalityNames.forEach((_, i) => { if (!order.includes(i)) order.push(i); });\n",
    replace: "",
    killedBy: "unseen-modality test (a column would vanish from the pill row)"
  },
  {
    name: "saved view: a gone tuple name restores index -1",
    file: "src/webview/viewState.ts",
    suite: "test/unit/viewState.test.ts",
    find: "    tuple: Math.max(0, tuple),",
    replace: "    tuple,",
    killedBy: "gone-tuple test (the first tuple is the default)"
  },
  {
    name: "saved view: a gone modality defaults to a hidden one",
    file: "src/webview/viewState.ts",
    suite: "test/unit/viewState.test.ts",
    find: "order.find(o => !hidden.includes(o)) ?? order[0] ?? 0",
    replace: "order[0] ?? 0",
    killedBy: "first-not-hidden test"
  },
  {
    name: "saved view: zoom is restored unclamped",
    file: "src/webview/viewState.ts",
    suite: "test/unit/viewState.test.ts",
    find: "    zoom: Math.max(0.1, Math.min(50, finite(v.zoom, 1))),",
    replace: "    zoom: finite(v.zoom, 1),",
    killedBy: "zoom-clamp test (outside the viewer's 0.1-50 range)"
  },
  {
    name: "saved view: an infinite number is restored",
    file: "src/webview/viewState.ts",
    suite: "test/unit/viewState.test.ts",
    find: "typeof x === 'number' && Number.isFinite(x)",
    replace: "typeof x === 'number' && !Number.isNaN(x)",
    killedBy: "non-finite test"
  },
  {
    name: "saved view: a malformed save throws instead of defaulting",
    file: "src/webview/viewState.ts",
    suite: "test/unit/viewState.test.ts",
    find: "saved !== null && typeof saved === 'object' ? saved as Record<string, unknown> : {}",
    replace: "saved as Record<string, unknown>",
    killedBy: "malformed-save test (a bad stored value must never break the page)"
  },
  {
    name: "saved view: the pill name limit is not saved",
    file: "src/webview/viewState.ts",
    suite: "test/unit/viewState.test.ts",
    find: "    panY,\n    labelLimit,\n  };",
    replace: "    panY,\n  };",
    killedBy: "saves-names test (the limit a pinch or Ctrl+wheel set would be lost on a reload)"
  },
  {
    name: "saved view: the saved pill name limit is ignored",
    file: "src/webview/viewState.ts",
    suite: "test/unit/viewState.test.ts",
    find: "    labelLimit: typeof v.labelLimit === 'number' && Number.isFinite(v.labelLimit) ? pinchedLimit(v.labelLimit, 1, Math.max(...modalityNames.map(n => n.length))) : DEFAULT_LABEL_LIMIT,",
    replace: "    labelLimit: DEFAULT_LABEL_LIMIT,",
    killedBy: "name-limit within-bounds test"
  },
  {
    name: "saved view: the saved pill name limit is restored unbounded",
    file: "src/webview/viewState.ts",
    suite: "test/unit/viewState.test.ts",
    find: "pinchedLimit(v.labelLimit, 1, Math.max(...modalityNames.map(n => n.length)))",
    replace: "v.labelLimit",
    killedBy: "name-limit bounds test (a limit past the names listed now, or under 6)"
  },

  // ── Session reload: an edited session file reloads its open tab (docs/session-files.md: session-edit-reloads) ──
  {
    name: 'session reload: unchanged bytes reload anyway',
    file: 'src/sessionReload.ts',
    suite: 'test/unit/sessionReload.test.ts',
    find: '      if (this.disposed || text === this.loaded) return;',
    replace: '      if (this.disposed) return;',
    killedBy: 'unchanged-bytes test (a touch or a reveal with no edit never reloads)'
  },
  {
    name: 'session reload: a second open starts while the first is still running',
    file: 'src/sessionReload.ts',
    suite: 'test/unit/sessionReload.test.ts',
    find: '    if (this.running) {',
    replace: '    if (false) {',
    killedBy: 'in-progress test (a trigger during a reload waits for it to settle)'
  },
  {
    name: 'session reload: a trigger during a reload is lost',
    file: 'src/sessionReload.ts',
    suite: 'test/unit/sessionReload.test.ts',
    find: '      this.again = true;',
    replace: '      this.again = false;',
    killedBy: 'in-progress test (once the reload settles, one more reload with the latest bytes)'
  },
  {
    name: 'session reload: the baseline stays at the first open',
    file: 'src/sessionReload.ts',
    suite: 'test/unit/sessionReload.test.ts',
    find: '      this.loaded = text;',
    replace: '',
    killedBy: 'baseline test (a trigger that reads the reloaded text does nothing)'
  },
  {
    name: 'session reload: dispose leaves the gate armed',
    file: 'src/sessionReload.ts',
    suite: 'test/unit/sessionReload.test.ts',
    find: '    this.disposed = true;\n    if (this.pending !== undefined) this.io.timers.clearTimer(this.pending);',
    replace: '',
    killedBy: 'dispose test (no read, no reload and no armed timer after the tab closes)'
  },
  {
    name: 'released state: the one post path forwards a released state\'s post (docs/session-files.md: released-state-never-posts)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/releasedStatePosts.test.ts',
    find: '    if (state.disposed) return Promise.resolve(false);\n    return state.panel.webview.postMessage(msg);',
    replace: '    return state.panel.webview.postMessage(msg);',
    killedBy: 'slot-delete test (a delete that finishes after the release posts nothing)'
  },
  {
    name: 'view per tab: the extension\'s capability record drops restoresView (docs/session-files.md: view-lives-with-the-tab)',
    file: 'src/imageCompareProvider.ts',
    suite: 'test/unit/viewPerTab.test.ts',
    find: 'exportPptx: true, copyResults: false, restoresView: true },',
    replace: 'exportPptx: true, copyResults: false },',
    killedBy: 'init test (the init the extension sends states restoresView)'
  }
];

// ── Sandbox: mutations land on a throwaway copy, never the working tree (docs/testing.md) ──
function copyList() {
  const roots = ['src', 'standalone', 'test', '.github', 'package.json'];
  for (const entry of readdirSync(repoRoot)) {
    if (/^tsconfig.*\.json$/.test(entry)) roots.push(entry);
  }
  return roots;
}

let sandbox = null;
let sandboxRemoved = false;

function createSandbox() {
  const box = mkdtempSync(join(tmpdir(), 'imagecompare-mutation-'));
  for (const rel of copyList()) cpSync(join(repoRoot, rel), join(box, rel), { recursive: true });
  const modules = join(box, 'node_modules');
  mkdirSync(modules);
  // Per-entry links rather than one link to node_modules: the sandbox gets its own empty .vite cache.
  for (const entry of readdirSync(join(repoRoot, 'node_modules'))) {
    if (entry === '.vite' || entry === '.cache') continue;
    const from = join(repoRoot, 'node_modules', entry);
    let isDir;
    try {
      isDir = statSync(from).isDirectory();
    } catch {
      continue;
    }
    if (isDir) {
      symlinkSync(from, join(modules, entry), process.platform === 'win32' ? 'junction' : 'dir');
    } else {
      copyFileSync(from, join(modules, entry));
    }
  }
  return box;
}

function removeSandbox() {
  if (!sandbox || sandboxRemoved) return;
  sandboxRemoved = true;
  try {
    rmSync(sandbox, { recursive: true, force: true });
  } catch {
    console.error(`Could not remove the sandbox: ${sandbox}`);
  }
}

// ── Checksum manifest: turn a silent poisoning into a message naming the file ──
const manifest = [];
const applied = new Map();
const manifestFailures = [];
const manifestNotices = [];
let manifestChecked = false;

function hashFile(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex');
}

function recordManifest(files) {
  for (const rel of files) {
    for (const side of ['repo', 'sandbox']) {
      const p = join(side === 'repo' ? repoRoot : sandbox, rel);
      try {
        manifest.push({ p, rel, side, hash: hashFile(p), text: readFileSync(p, 'utf8') });
      } catch {
        // A file that cannot be read is reported by the find-string check below.
      }
    }
  }
}

function verifyManifest() {
  if (manifestChecked) return manifestFailures.length > 0;
  manifestChecked = true;
  for (const entry of manifest) {
    let hash = null;
    let text = null;
    try {
      hash = hashFile(entry.p);
      text = readFileSync(entry.p, 'utf8');
    } catch {
      hash = null;
    }
    if (hash === entry.hash) continue;
    // Poisoned-by-this-run vs edited-during-this-run: docs/testing.md, "A green suite is not evidence".
    const poisoned = text !== null && (applied.get(entry.rel) ?? []).some((m) => entry.text.replace(m.find, m.replace) === text);
    if (entry.side === 'repo' && !poisoned) {
      manifestNotices.push(entry.p);
      continue;
    }
    manifestFailures.push(entry.p);
  }
  if (manifestFailures.length) {
    console.error('\nMANIFEST MISMATCH — a file the run touched is not back to its original bytes:');
    for (const p of manifestFailures) console.error(`  - ${p}`);
  }
  if (manifestNotices.length) {
    console.error('\nNOTE — changed while the run was in progress, not by it (the run mutates its sandbox copy):');
    for (const p of manifestNotices) console.error(`  - ${p}`);
  }
  return manifestFailures.length > 0;
}

// Restore-on-interrupt: track the file currently mutated so a signal cannot leave it dirty.
let inFlight = null; // { path, original: Buffer }
let restoreFailed = false;
function restoreInFlight() {
  if (!inFlight) return;
  const { path: target, original } = inFlight;
  inFlight = null; // cleared first: a second handler must not retry a write that already threw
  try {
    writeFileSync(target, original);
  } catch (err) {
    restoreFailed = true;
    console.error(`\nCOULD NOT RESTORE ${target} (${err.message})`);
    console.error('  The sandbox went away mid-run (a temp reaper, or an rm -rf). Nothing was written to the working tree, so src/ is intact; delete any leftover imagecompare-mutation-* dir under the temp root and re-run. Exiting non-zero.');
  }
}

// Every handleable exit path restores, verifies the manifest, then drops the sandbox.
function finish(code) {
  restoreInFlight();
  const dirty = verifyManifest();
  removeSandbox();
  process.exit(dirty || restoreFailed ? 1 : code);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']) {
  process.on(sig, () => finish(130));
}
process.on('uncaughtException', (err) => {
  console.error('\nuncaughtException - restoring and dropping the sandbox:');
  console.error(err);
  finish(1);
});
// Named separately from uncaughtException so a test can prove which handler ran (docs/testing.md).
process.on('unhandledRejection', (err) => {
  console.error('\nunhandledRejection - restoring and dropping the sandbox:');
  console.error(err);
  finish(1);
});
process.on('exit', () => {
  restoreInFlight();
  if (verifyManifest() || restoreFailed) process.exitCode = 1;
  removeSandbox();
});

// Test seam (docs/testing.md): unset in every real run, so the default path is the old one.
const seam = process.env.MUTATION_CHECK_TEST ? JSON.parse(process.env.MUTATION_CHECK_TEST) : null;
const selected = seam?.mutations ?? (seam?.only ? mutations.filter((m) => m.name.includes(seam.only)) : mutations);
if (selected.length === 0) {
  console.error('MUTATION_CHECK_TEST selected no mutations.');
  process.exit(1);
}

// A seam-narrowed run is not the gate and must never exit 0 — the subset exit, docs/testing.md.
const SUBSET_EXIT = 2;
const subsetTrailer = () => `NOT A GATE - subset run: ${selected.length} of ${mutations.length} mutations, chosen by MUTATION_CHECK_TEST. Only a full run (env var unset) can exit 0.`;
if (seam) {
  const bar = '#'.repeat(78);
  console.log(`\n${bar}\n##  SUBSET RUN - NOT THE GATE\n##  MUTATION_CHECK_TEST is set: ${selected.length} of ${mutations.length} mutations will run.\n##  Whatever this run prints, it certifies nothing about the suites. It exits ${SUBSET_EXIT}.\n${bar}\n`);
}

// spawnSync blocks the loop: yield between suites so a pending signal handler actually runs.
const yieldToLoop = () => new Promise((resolve) => setImmediate(resolve));

async function seamHook(m) {
  console.log(`##MC applied ${m.file}`);
  if (seam.throwAfterApply) {
    setTimeout(() => {
      throw new Error('MUTATION_CHECK_TEST injected failure');
    }, 10);
  }
  if (seam.rejectAfterApply) {
    setTimeout(() => {
      Promise.reject(new Error('MUTATION_CHECK_TEST injected rejection'));
    }, 10);
  }
  if (seam.pauseMs) await new Promise((resolve) => setTimeout(resolve, seam.pauseMs));
}

sandbox = createSandbox();
recordManifest([...new Set(selected.map((m) => m.file))]);
console.log(`Sandbox: ${sandbox} (mutations are applied here; the working tree is never written)`);

function runSuite(suite) {
  // Every suite is a Vitest suite under test/unit/, run against the sandbox copy.
  const args = ['vitest', 'run', suite, '--config', 'test/vitest.config.ts'];
  return spawnSync('npx', args, { cwd: sandbox, encoding: 'utf8' });
}

// ── Baseline: every referenced suite must be green before we trust a kill ──
const suites = [...new Set(selected.map((m) => m.suite))];
console.log('Baseline (no mutation) — every suite must be green:');
let baselineGreen = true;
for (const suite of suites) {
  await yieldToLoop();
  const res = runSuite(suite);
  if (res.status === 0) {
    console.log(`  green  ${suite}`);
  } else {
    baselineGreen = false;
    console.error(`\n  RED    ${suite}  (exit ${res.status}${res.error ? `, ${res.error.message}` : ''})`);
    if (res.stdout) console.error(res.stdout);
    if (res.stderr) console.error(res.stderr);
  }
}
if (!baselineGreen) {
  console.error('\nBaseline is not green — cannot run the mutation check. Fix the suite first.');
  process.exit(1);
}

// ── Mutations: each must make its suite FAIL (be killed) ──
console.log('\nMutations — each must be killed (suite must fail):');
const survivors = [];
const harnessErrors = [];
for (const m of selected) {
  await yieldToLoop();
  const path = join(sandbox, m.file);
  const original = readFileSync(path);
  const text = original.toString('utf8');

  if (m.find === m.replace) {
    harnessErrors.push(`${m.name}: find === replace (no-op mutation)`);
    console.log(`  ERROR    ${m.name} — find and replace are identical`);
    continue;
  }
  if (!text.includes(m.find)) {
    harnessErrors.push(`${m.name}: find string not present in ${m.file}`);
    console.log(`  ERROR    ${m.name} — find string not found in ${m.file}`);
    continue;
  }
  const mutated = text.replace(m.find, m.replace);
  if (mutated === text) {
    harnessErrors.push(`${m.name}: replace produced no change`);
    console.log(`  ERROR    ${m.name} — replace produced no change`);
    continue;
  }

  inFlight = { path, original };
  if (!applied.has(m.file)) applied.set(m.file, []);
  applied.get(m.file).push({ find: m.find, replace: m.replace });
  let res;
  try {
    writeFileSync(path, mutated);
    if (seam) await seamHook(m);
    res = runSuite(m.suite);
  } finally {
    writeFileSync(path, original);
    inFlight = null;
  }

  if (res.status === null) {
    harnessErrors.push(`${m.name}: could not run suite (${res.error ? res.error.message : 'unknown'})`);
    console.log(`  ERROR    ${m.name} — suite did not run`);
    continue;
  }

  if (res.status !== 0) {
    console.log(`  KILLED   ${m.name}  [${m.file} -> ${m.suite}]`);
  } else {
    survivors.push(m);
    console.log(`  SURVIVED ${m.name}  [${m.file} -> ${m.suite}]  expected kill: ${m.killedBy}`);
  }
}

// ── Summary ──
console.log(`\n${'='.repeat(60)}`);
const killed = selected.length - survivors.length - harnessErrors.length;
console.log(`Mutations: ${selected.length}  killed: ${killed}  survived: ${survivors.length}  errors: ${harnessErrors.length}`);
if (survivors.length) {
  console.error('\nSURVIVORS (real coverage gaps — the test owner must add coverage):');
  for (const m of survivors) {
    console.error(`  - ${m.name}: expected ${m.killedBy} to fail, but ${m.suite} stayed green.`);
  }
}
if (harnessErrors.length) {
  console.error('\nHARNESS ERRORS:');
  for (const e of harnessErrors) console.error(`  - ${e}`);
}
const manifestDirty = verifyManifest();
if (survivors.length || harnessErrors.length || manifestDirty) {
  if (seam) console.error(`\n${subsetTrailer()}`);
  process.exit(1);
}
if (seam) {
  console.log(`\n${subsetTrailer()}`);
  process.exit(SUBSET_EXIT);
}
console.log(`\nAll ${mutations.length} mutations killed. The suites pin the rules they claim to.`);
