# Changelog

All notable changes to the ImageCompare extension will be documented in this file.

## [Unreleased]

### Added
- **A published comparison can pack its images.** `share-comparison.mjs --pack-images` stages the
  images, byte for byte, in a few `imagecompare.images.N.json` files, not one file each. It lets you
  share a comparison with more images than the host's file limit (511 files for a Claude artifact).
  A row that fits in one pack is never split, and the page fetches a pack once, at the first image
  it reads from it. Off by default: without the flag nothing changes.
- **Touch layout: a copy button** to the right of ▦. A tap copies the image on screen as a
  full-resolution PNG, as Copy Image and `Ctrl`+`C` do. It works on iOS, which refuses a clipboard
  write begun after the tap. It shows in a single-tuple comparison too.
- **Touch layout: hold the file name** to see it in full in a tooltip above the bar, until you let go.
- **Touch layout: pinch the pills** to show more or less of each folder name. A session file's labels
  always show in full.
- **Ctrl+wheel on the pills** (or a trackpad pinch) shows more or less of each folder name, in every layout.
- **A reload keeps how much of each folder name the pills show**, wherever the view is kept: a published
  comparison, and the extension's tab.
- **A copy shows "Copying…"** until it is done, from the menu, `Ctrl`+`C` or the copy button. When you copy again before an earlier copy is done, the clipboard gets the later image.

## [0.7.0] - 2026-11-09

### Added
- **Drag a pill to reorder modalities**, with a mouse, a pen or a finger (hold the pill first): it
  follows the pointer, the other pills slide aside, and the drop moves it into place. Votes, the
  Space-flip target and the modality on screen follow their modality. This replaces the ← / →
  reorder buttons; `[` / `]` still move the current modality one slot.
- **A touch layout for phones and tablets**, chosen when the device's primary pointer is a finger:
  swipe sideways to switch modality and up or down to switch tuple, touch and hold to flip back,
  pinch to zoom, tap the zoom readout to reset, and ▦ opens the film strip as a full-width picker.
  The Tools panel, context menus, pill tooltips and vote circles are off there. A desktop, VS Code
  included, keeps its layout.
- **A published comparison keeps its view across a reload**: the column order, hidden pills, the
  row and column on screen, and the zoom and pan, kept in the viewer's browser per comparison, so a
  Claude artifact the app refreshes, or a phone tab the browser discards, comes back where it was.
  The VS Code panel is unchanged.

### Changed
- **Film-strip tiles are centre-cropped** to fill their square instead of letterboxed; thumbnails
  themselves are generated as before.
- **The modality row starts flush**, with no empty gap before the first pill, and a hovered or
  current pill at either end of the row is no longer clipped.

## [0.6.0] - 2026-10-29

### Added
- **The standalone page publishes a comparison as it is.** Uploaded unmodified next to an
  `imagecompare.json` — a plain listing of the images, in the usual one-folder-per-column layout —
  to a Claude artifact or any static host, `image_compare.html` opens that comparison by itself,
  its images read-only, instead of the folder picker; without one it shows the picker as before. The new
  `imagecompare-artifact` skill gives agents the whole recipe, with no viewer code to write.
- **A published comparison remembers each viewer's votes and crops.** They are kept in that
  viewer's browser, per comparison, and survive a reload; the published images stay read-only, so
  Delete is greyed for them (and for a folder the Firefox/Safari picker opened read-only) while a
  viewer's own crops delete as usual. A new **results.txt** button in the Tools panel copies the
  votes to the clipboard, exactly as `results.txt` would hold them, on a plain-http host too. Copy
  Path on a published image copies its URL.
- **Shared as a Claude artifact, a comparison offers no PPTX export**, because the artifact frame
  blocks every download a page starts and the export would report success with nothing saved. The
  manifest's `host` names where the page is published; an unknown one is reported, never guessed.
- **`scripts/share-comparison.mjs` stages a comparison ready to publish** — from a folder or a
  `.imagecompare` session: the page titled after the comparison, the manifest, every image byte for
  byte, prebuilt strip thumbnails so viewers do not download every full image to see the strip, and
  a publish plan in batches the host accepts. Anything the host would refuse (unserved image types,
  size or count limits), or the page would not open as the same comparison (names that collide on
  macOS or Windows, a folder of one image), is reported in full and nothing is staged; the script never re-encodes,
  resizes or drops an image to make it fit.

## [0.5.0] - 2026-09-06

### Added
- **A folder of images opens as a comparison of those images.** Right-clicking a folder that holds
  images and no image subfolders used to be an error telling you to go and select the files
  yourself; it now opens on exactly those files — the same comparison that selection would have
  produced. `_cropNN` outputs are left out, so a folder you have cropped in before reopens on the
  originals, unless leaving them out would leave nothing to compare
- **A folder holding one image subfolder opens** as a comparison of that single column, instead of
  refusing with *"must contain 2+ subdirectories"*. Neither refusal survived contact with what the
  viewer can display: a comparison runs at one column and empties only at zero
- **`Alt` accelerates every scroll axis, 5x** — the film strip, the modality row, the tuple axis and
  zoom. Zoom compounds its step rather than multiplying it, so "faster" means the same thing
  everywhere
- **The modality row is one scrollable strip.** It no longer wraps into a wall that eats the viewer
  on a wide comparison; the wheel scrolls it, and any navigation scrolls it back to the selection
- **A context menu on the image and on the modality pills**, offering Copy Image, Copy Path, Reveal
  in Explorer and Hide/Show Modality. The standalone browser build offers the same menu minus what
  it cannot serve, because the webview builds it from what the host declares rather than from which
  product it is

### Changed
- **`Del` deletes one image, not the row, when the comparison is a list of files.** In a folder of
  images or a hand-picked selection, every column is a file you chose, so `Del` takes that file. The
  Delete button's tooltip and the help overlay say which unit is about to go
- **The film strip only builds the tiles you can see.** Both axes are now virtualized — the columns
  the way the rows already were. On a 265 x 136 grid that is the difference between 7 752 tiles in
  the DOM and a screenful, which is what made scrolling it stutter
- **Navigating scrolls the film strip horizontally too**, not only vertically, and a keyboard move
  jumps the strip to the selection while a wheel leaves it where you put it
- **Tiles keep their images through a gesture** and fill in as it settles, instead of blanking the
  wall the moment you start scrolling
- **The minimum tile is 24 px**, up from 12 px, so a dense grid stays legible and its winner circles
  stay clickable

### Fixed
- **PowerPoint export no longer fails on a comparison of files.** It threw *"Cannot determine output
  directory"* for every file-list comparison; the deck now lands in the first image's own folder,
  which for a folder you opened is the folder you opened
- **Cropping a comparison whose images share one folder writes one crop per image** instead of
  writing them all to a single filename, concurrently, and keeping whichever landed last. Each crop
  is named after the image it came from
- **The right-click menu and the path tooltip reach the standalone build**, which had neither. Both
  products now render the same affordances from one shared model
- **A wheel notch on the film strip travels a row, not three pixels** — the browser reports some
  wheel events in lines, and they were being read as pixels, which is what made a gentle swipe feel
  like it did nothing

## [0.4.1] - 2026-08-30

### Added
- **Three more platform targets** — `alpine-x64`, `alpine-arm64` and `linux-armhf`, taking the set to
  nine plus the universal fallback. VS Code matches the **server's** platform on a remote or WSL
  window, and when nothing matches it refuses the install with *"not compatible with the current
  version of Visual Studio Code"* — a message that names the version, which is never the cause.
  Reported from a musl remote where no target existed
- **A pull request builds every target and publishes nothing**: the ten-leg build, the per-target
  Sharp install, the libvips prune and the packed-VSIX scan now run on every PR, from the same single
  definition a tag uses, with the publish jobs gated off by event. Packaging defects surface on the
  PR instead of at the tag, which is the first irreversible step
- **A comparison whose folder disappears says so** instead of showing a spinner over the last image
  it happened to have. The panel names the missing folder, clears every surface carrying a stale
  frame, and recovers on its own when the directory comes back — these are experiment outputs, and
  they do come back

### Changed
- **The keyboard re-aims loading, not just the mouse.** Clicking a tile re-aimed image loading;
  arrows, digits and `[` / `]` did not, so after a keyboard move everything kept arriving in the
  order the last click established. Every picking route now reports through one gate, on the
  navigation debounce, so a held arrow key produces one re-aim at the destination rather than one
  per repeat
- **A Linux ARM64 install is ~12 MB instead of ~36 MB.** Sharp splits libvips by libc and npm
  installs every tier the flags do not exclude; each VSIX now carries only its own

### Fixed
- **The packaging check now reads what it packs.** The artifact scan looked only for the WASM
  tier's two paths and never at the `@img` set, so the 0.4.0 `linux-arm64` VSIX shipped four libvips
  tiers past a green build. It is now an allow-set every leg is held to — the published 0.4.0
  artifact fails it
- **Thumbnails are no longer droppable when the host exits.** `flush()` returned while per-entry
  cache writes were still in flight, and `deactivate` awaits `flush()` before disposing, so the most
  recent thumbnails could be lost. It now settles the writes it started
- **The existence poll recognises a comparison's root going away** as its own fact rather than as
  N unrelated per-file deletions, and re-adopts the directory when it returns

## [0.4.0] - 2026-08-25

### Added
- **Standalone browser build**: `npm run build:standalone` produces a single self-contained
  `image_compare.html` that reuses the real webview bundle and the extension's own decision modules,
  so both products share one implementation of matching, cropping, PPTX export, results persistence
  and thumbnail sweeping rather than two that drift
- **Generated-output gate** (`scripts/check-generated-output.mjs`): runs each generator and fails if
  it writes outside an ignored directory. Added after a Playwright report landed untracked and
  un-ignored carrying absolute machine paths
- **Seam gate**: `check-sidedness.mjs` now fails when a host hand-builds a decision that belongs to a
  shared module — a host may supply data to a shared runner, never policy

### Changed
- **Two panels share the thumbnail pool**: within one priority the pool rotates between panels, so a
  second comparison tab starts indexing immediately instead of waiting out the first (measured: its
  first tile waits 0 reads instead of 28). A hidden panel pauses its sweep rather than cancelling it
- **Thumbnails fill a bounded cross, then row-major**: the sweep takes a tile rather than a row —
  the focused row's columns alternate with the current column's rows out to the carousel's real
  screenful, then row-major centre-out. Reach down the current column at 20 rows improves 391 -> 49
  dispatches; filling the visible rectangle costs under 10% more
- **The sweep aims where you stop, not where you pass**: a trailing-edge dwell means holding a
  navigation key no longer makes the sweep chase the cursor, leaving thumbnails behind it
- **Webview test suite sizes itself from usable cores** rather than the machine's core count, which
  on a cgroup or SLURM host started ~128 browsers on 4 cores

### Fixed
- **A clicked tile names its own column**: the sweep aimed at column 0 whatever tile was clicked,
  because the column reached the host only on a report that fires when every modality of a tuple has
  loaded — which a wide comparison never satisfies. Affected both products
- **Generators no longer write outside ignored directories**: Playwright's three JSON-report
  environment variables do not share an anchor (`_OUTPUT_NAME` resolves against the config file,
  `_OUTPUT_FILE` against the cwd), which sent a report to an unexpected path
- **The VSIX no longer packs the working tree**: `.vscodeignore` is a separate list from
  `.gitignore` and `vsce` packs the working tree, so agent scratch and test artifacts were shipping
  inside local builds. CI releases were never affected
- **Prefetch is scoped to the visible column**; invalidated slots never repaint stale thumbnails;
  abandoned sweeps stop reading
- **Cropping in the standalone build**, which had never worked in any release: the shared crop flow
  calls `Buffer.isBuffer`, and the browser `Buffer` shim did not provide it, so every image failed
  and the page reported "Failed to crop any images". A gate now checks that every call a bundled
  module makes on a shim actually exists on it
- **Deletion detection on Windows**: `fs.watch` was handed a URI path, which `path.win32.resolve`
  turns into `\C:\...` — a drive letter as a path component — so watchers never armed. Separately,
  three existence probes used `fs.access`, which on Windows reports the link rather than its target,
  so a file that became a dangling symlink was never reported gone

### Internal
- The mutation harness runs against a sandboxed copy, so a killed run can no longer leave mutated
  source in the working tree; a subset run announces itself and cannot be mistaken for the gate
- The one-line comment rule is now gated over `scripts/` as well as `src/`; `test/` stays exempt on
  its merits
- A pre-commit guard blocks this machine's home and checkout root as literal prefixes

## [0.3.0] - 2026-08-07

### Added
- **Session files (CLI entry point)**: Two listed paths may not resolve to the same location (compared case-insensitively on Windows and macOS) — two modality columns on one directory would make every URI-keyed lookup ambiguous. Opening a `*.imagecompare` file (JSON `{"paths": [...], "labels"?: [...]}`) starts a comparison via a custom editor — enables scripted invocation (`code session.imagecompare`) and reopenable comparison artifacts. Relative paths resolve against the file's directory. A file that is missing, renamed or malformed renders an explanatory page in the tab rather than leaving an unresolved editor, as does one whose paths hold no comparable images; closing the tab while its directory is still being scanned tears down cleanly
- **Modality labels**: The optional `labels` array overrides modality display names in multi-directory mode (useful when compared directories share a basename, e.g. epoch dirs from different training runs). Explicit labels are shown untruncated; the exemption applies only where labels actually reach the modality names, so a mode-1 or file-list session carrying a stray `labels` array does not suppress truncation
- **CI test job**: The publish workflow now runs the standalone test suites before building platform packages
- **Context menus on the image and pills**: right-click the image for Copy Image / Copy Path / Reveal in Explorer; right-click a pill for Copy Path / Reveal in Explorer. A plain pill click only selects
- **Hide a modality from its pill**: right-click a pill → Hide Modality grays it out; arrow-key cycling and Space-flip skip it, while clicking it, digit jump, reordering, voting and export still work — right-click again → Show Modality. View-only state, per panel
- **Image delivery no longer interrupts scrubbing**: full images now cross to the view as binary instead of base64 (a third smaller, no more multi-MB string garbage — traces showed 10-22ms main-thread stalls per arrival plus GC pauses), and while the user is stepping fast, payloads for off-screen tuples wait for a quiet moment, then drain one per tick; the current tuple's images are never delayed
- **Changing tuples now resets zoom/pan by default**: the previous always-persist behavior is available as `imageCompare.keepZoomOnTupleChange`; modality switches within a tuple keep the view either way
- **Carousel and status-bar polish for many-modality sessions**: the carousel opens wide enough to show every modality column and its resize limit now scales with the modality count (tiles shrink continuously to fit narrower widths instead of clipping columns); resizing is smooth (one CSS variable instead of a style write per tile, frame-coalesced) and keeps the current row centered — first row pinned top, last pinned bottom; stepping tuples keeps the tile grid pixel-stationary — the wall jumps exactly one row height with no animation, so only tile content and the highlight change (every animated variant, native or custom, showed residual jitter) — with a custom scrollbar thumb in a reserved gutter and free wheel/thumb scrolling; the carousel DOM is virtualized (a recycled pool of ~35 rows instead of one element per tuple), making resize truly interactive and cutting open-time DOM sixty-fold; the zoom readout can no longer be squeezed out of the status bar by wide pills; the in-app shortcut legend (?) caught up with the README table
- **Save Session As** (`Ctrl+S` or the title-bar save icon): saves a copy of the `.imagecompare` file — right-click comparisons live in a pruned cache, and this is the way to keep one. The dialog defaults to the comparison's natural home (base dir / common parent), paths are written relative when the file lands in the compared folders' parent (absolute otherwise), a results sidecar is copied along, and saved files now carry a `version` field so future format changes fail loudly on old builds instead of half-opening
- **Bounded priority work pool**: every image read and decode is scheduled through one process-wide pool, ordered `VISIBLE < SIBLING < EXPORT < PREFETCH < THUMBNAIL < THUMBNAIL_BULK < POLL`, FIFO within a rank, cancellable by key and capped at `max(1, min(4, cpus-1))` concurrent tasks. The image on screen can no longer queue behind a thumbnail sweep, a prefetch wave or the existence poll; speculative ranks (`PREFETCH` and below) are additionally capped at `concurrency - 1` running slots, so background reads already running cannot hold every slot against a navigation (waived at concurrency 1)
- **Agent skill ships with the extension**: `skills/imagecompare` is packaged into the VSIX so a coding agent can drive a comparison; maintainer-only tooling (`skills/verify-docs`, `docs/`, `scripts/`) is excluded
- **All comparisons are session-file backed**: The explorer command now saves the selection as a session file in extension storage and opens it via the custom editor. Comparisons survive window reloads, appear in Open Recent, and re-selecting the same folders focuses the existing tab. Generated session files are pruned after 30 days (user-authored files untouched), and the pruner never removes a session that a window reload is in the middle of restoring

### Changed
- **Much faster loading of large images**: full images in browser-native formats (JPEG, PNG, WebP, GIF, BMP) are now sent as their original bytes instead of being decoded and re-encoded to PNG. Re-encoding a 12MP JPEG produced a ~30–50MB base64 PNG that was slow to encode, transfer, and decode; the original JPEG is a fraction of that and the webview decodes it natively. Only TIFF/PPMX (not browser-displayable) are still converted.
- **Instant tuple navigation**: Prefetch now pushes neighbor images into the webview cache (not just the extension cache), so stepping up/down to a prefetched tuple renders immediately with no spinner. The full-image request is also leading-edge debounced — an isolated navigation loads at once; only rapid stepping/holding coalesces.
- Editor tab titles now show the session file name (VSCode controls custom editor tab labels); the explorer command derives it from the selection's common prefix. Use the `workbench.editor.customLabels.patterns` setting to hide the `.imagecompare` suffix
- **Modality order follows the order directories are provided**: For multiple selected directories (or a session file's `paths`), modalities now display in that given order instead of being sorted alphabetically — the caller controls the order. A single directory's subfolders are still sorted for a stable view. `classifyUris` also assembles results in input order so this is deterministic.
- **Per-pill colors via session files**: A `.imagecompare` file may include a `colors` array (aligned with `paths`, hex `#rgb`/`#rrggbb`) to override modality pill colors; unspecified sessions keep the default palette cycle.

### Fixed
- **File-watcher / async race hardening** (audit of the live-update subsystem):
  - In-place overwrites (delete+recreate of the same path — atomic saves, next-epoch writes) no longer get removed from the view: the restore path now cancels the pending 500 ms delete.
  - In-flight thumbnail loads revalidate their slot before posting, and image loads before caching, so a file deleted mid-load can no longer poison a re-indexed slot's cache (and the webview `img.onload` bounds-checks the tuple, fixing a crash).
  - `handleFileChanged`/`regenerateThumbnail` use the global modality index consistently, fixing wrong-slot updates on tuples that are missing a modality.
  - All watcher timers and handlers stop once the panel is disposed, and per-panel subscriptions are released on close — previously they accumulated in a provider-wide list across every panel open/close.
  - The delete-detection sweep no longer stats files synchronously on a 2 s interval: it runs every 10 s, only while the tab is visible, one sweep at a time, through the work pool at the lowest priority. Deletions on mounts where no watcher fires now surface in up to 10 s instead of 2, in exchange for no longer stalling the extension host.
  - Rename detection no longer hijacks an unrelated tuple when ≥2 files were deleted in one directory within the window (only unambiguous matches are treated as renames).
  - Reordering pills keeps the tooltip path attached to its modality; added-modality pill color fixed at ≥9 modalities.
  - **Stuck-spinner / stale-frame fixes** (root causes): `render()` and `loadTuple` always derive the displayed frame from the image cache keyed by the *current* tuple, so switching modality while a tuple is still loading can no longer reveal the previous sample's frames; `loadTuple` requests every not-yet-cached modality (previously a partially-cached tuple could leave a modality permanently unrequested); the extension's `sendImage` answers every request — at the file's live slot, or at the enqueued slot once that slot is vacated — and re-sends the current tuple's images after a tuple removal shifts indices; and the webview handles image **decode failures** (`img.onerror`, e.g. a partial read while a run rewrites the file). No watchdog polling for unanswered replies — the webview↔extension channel is reliable in-process messaging; the one retry is a single re-request after a decode failure.
  - New-file thumbnails use the global modality index (were using a sparse-array position, producing a wrong/blank thumbnail on tuples missing an earlier modality); pill Space-peek target stays attached to its modality across `[`/`]` reordering.
- **Modality pill path tooltip is reliable, and clicking a pill copies the path**: the tooltip was a native `title=`, which the browser dismisses when the pill's text is rewritten — win counts re-render on every vote — and does not restore until the pointer leaves and re-enters, so the path appeared only intermittently. It is now a webview tooltip that follows hover directly. The path itself was also not always a path: a file-list comparison (and a multi-folder one matching into a single row) had no modality directory, so the pill fell back to showing its own name, and a modality discovered after open was sent without a path at all. All modes now resolve a real filesystem path through one resolver. Clicking a pill selects the modality and copies that path.
- **PPTX export no longer produces corrupt decks on large sessions**: every slide image was embedded as a full-resolution PNG (a 12MP image is 30-50MB), so a big export could push the archive past the 4GB zip-offset limit that pptxgenjs's zip writer cannot exceed — PowerPoint then reports the file corrupt and drops the trailing images on repair. Slide images are now capped at 2560px and JPEG-recompressed (a slide is 10 inches wide; full resolution bought nothing), a zero-dimension crop callout can no longer write Infinity into the slide XML, and the deck is built to a single buffer written once before the completion notification fires
- **PPTX completion notification gains a Reveal in Explorer button**
- **Opening no longer stalls in bursts**: after a few thumbnails, the pool's every slot went to the first tuple's full-resolution sibling loads (a 5-10s freeze on network mounts), then to the prefetch wave — thumbnails only streamed once both finished. Foreground now leaves one slot to background work while any is queued, and within background no class may take a second slot while another waits with none — so thumbnails keep streaming through sibling bursts, prefetch waves and the existence poll alike; the visible image is exempt and no slot idles when only one class has work
- **Warm opens read one packfile instead of thousands of cache files**: the thumbnail disk cache is per-entry files, so reopening a large session cost one small network read per thumbnail. The memory cache (raw JPEG bytes, base64 per delivery) is now snapshotted into an atomically-renamed pack + index pair, lazily loaded on the first request — a warm open of a 2000-thumbnail session becomes one sequential read. Per-entry files stay the write path, so concurrent windows never contend, and a torn pack/index pair is rejected outright by a shared-uuid check rather than ever serving wrong bytes
- **Pool width raised from 4 to `min(16, cpus-1)` and speculative slots split max-min fair**: the width-4 cap was justified by "matching libuv", but the pool's tasks are file-service RPC reads and Sharp decodes on Sharp's own threads — latency-bound work where width is what hides a slow mount's round trips. At width 4, a prefetch wave saturated everything and the thumbnail sweep repeatedly stalled mid-open (measured at 2061/2261 and 1159/2261); with 16 slots and each freed speculative slot going to the queued class with the fewest running tasks, prefetch, thumbnails and the existence poll converge to even shares and the progress bar keeps moving. The sweep now also logs a one-line pool snapshot to the debug channel each cycle
- **Cropping inserts the new tuple on every mount**: the crop handler wrote its files and then waited for its own filesystem event to report them — instant on local disk, but on network/FUSE mounts no watcher fires, so the crop never appeared until reopen. Deleting already updated the view eagerly; crop now does the same, routing each written file through the create handler directly. New rows are also inserted at their natural-sort position instead of after the currently viewed row — a crop that arrives late (silent-watcher mounts) lands beside its parent, not beside wherever the user navigated meanwhile. Reopening reproduces that order: the scan now sorts rows by tuple name as well, where it previously sorted by reference-file key, which could put `x_crop01` ahead of a parent keyed `x_gt`
- **The crop rectangle survives a modality switch at any resolution**: with same-aspect modalities of different sizes, switching modality while a rect was open drew it in the old image's pixel coordinates — wrong size and position on the new image. The overlay now re-maps the rect relatively when the image under it changes, matching how the crop itself is applied
- **A closed tab now cancels an export**: closing the tab mid-export left the PowerPoint export decoding on a dead panel — it still wrote the .pptx, then threw posting the result. Crop had the same unguarded completion post, and a cancelled crop could leave a partial set that the next crop silently overwrote (the crop number is now the highest across all modality directories, not the first one's).
- **Crop no longer launches every modality's decode at once**: it fanned out one full-resolution decode per modality with no bound, so a wide tuple could contend with the image on screen. Crop and PowerPoint export are now scheduled through the work pool at `EXPORT` — above speculative prefetch, since the user asked for them, below the visible image. Each adopted modality directory also gets its own watcher pair, released when the modality is removed — base-directory mode only, since a folder comparison has no path that would re-adopt the directory — so a pipeline that rotates output directories cannot accumulate them toward the system's file-watcher limit.
- **Selected folders can no longer collapse into one column**: when the shortest-unique-tail naming ran out of path segments to compare (equal tails, one path shorter), it emitted the same name twice, and the two directories then shared one entry of the name-keyed modality map — silently merging into a single modality with three or more folders selected, and aborting the comparison outright ("Selected directories must each contain images with matching names") when only those two were. Repeats are now suffixed, probing for a free one rather than counting, so a generated ` (2)` cannot collide with a directory actually named that. The same probing rule now also names mode-3 modality columns and tuple rows, replacing a counting suffix a directory literally named `x (2)` could collide with — for tuple rows that collision made one `results.txt` line vote for two rows. The rule lives in a pure module the suite imports.
- **Thumbnails stay in memory again on large sessions**: the in-memory cache was capped at a size that fit only a few thousand entries, so a session larger than that evicted and re-read from disk on every revisit — and evicted in insertion order, dropping exactly the rows a user scrolls back to. The cap is now sized past a realistic session and evicts least-recently-used.
- **A file deleted while its image is loading no longer leaves a permanent spinner**: the reply was addressed to the row it was requested for, and when the file left the view mid-load nothing answered at all — the slot stayed blank forever, and because the tuple never finished loading, prefetch stalled at that position too.
- **Deleting a row no longer leaves stale pixels under a neighbour's name**: an image load in flight when a row was removed was posted at the index it was enqueued at, so the webview filed it against whatever row now sat there and rendered it under that row's name on the next step — and kept it, since nothing evicts or re-requests a slot it already holds. Image replies are now re-addressed at delivery, the same way thumbnails are.
- **A closed tab no longer throws while its thumbnails land**: every thumbnail still in flight resolved after disposal and posted to a torn-down webview, one unhandled rejection each. The three post primitives now check disposal, as does slot resolution.
- **Deleting a row while its files are still being removed no longer drops the wrong row**: the row index was captured before the per-file deletes and used afterwards, so a delete committing during them (or a new file arriving) shifted the rows and spliced a neighbour instead. The row is now re-found by identity.
- **Thumbnails survive a row being added or removed mid-load**: every thumbnail delivery was addressed by the row index it was enqueued at, so a tuple insert or delete during the open-time sweep misdelivered every queued result at or after the splice: each row from the splice on was painted with its neighbour's thumbnails and the tail row left gray — one crop during startup shifted a whole carousel a row out of step — while a stale *error* post could blank a healthy row for the life of the panel. Deliveries now re-resolve their slot as they land — the enqueued index first, falling back to finding the file by URI only when a splice actually moved it — so a re-index redirects the result instead of voiding it.
- **A session whose listed path has since been deleted now works properly**: paths that fail to stat are dropped before the mode is decided, but the panel still chose its shape from the original list — so two folders of which one had been removed resolved to a single-directory comparison with voting, `results.txt` and new-file pickup all silently off. The shape now follows what the scan actually found.
- **A modality directory added to a single-row comparison is now detected**: the new-file path was gated on `isMultiTupleMode`, which means "more than one row" — so a base-dir comparison that currently held exactly one row (the first tick of a run) silently ignored every new file. `ScanResult` now carries an explicit `mode`, and the mode-3 check asks for that.
- **A new modality directory now appears without reopening**: in base-directory mode the watcher on the base dir is non-recursive, so images written inside a newly created subdirectory were never reported and the modality stayed invisible until the comparison was reopened. Three detectors now cover it — the VS Code watcher, an `fs.watch` on the base dir (which holds no images and so was previously unwatched), and the existence sweep, which reads the base directory each cycle. The sweep matters most: on network and FUSE mounts neither watcher reports a directory create at all, so pickup there happens within one sweep interval rather than instantly. Adoption is single-flight per directory (the three detectors race), skips image-less and dot directories, remembers barren ones by mtime so a large unrelated sibling is not re-listed every cycle, and re-lists the directory once its watcher is armed so a file written during the first listing is not missed. A modality appearing (or one being removed) mid-session now re-indexes the already-loaded thumbnails and prefetched images through the splice instead of clearing them, so the carousel no longer goes gray and reloads on a modality event. The sweep also re-lists every watched directory and picks up files the silent watchers never reported — so copying a directory into the comparison no longer loses the files that landed after the copy was first noticed.
- **Winner results stored next to the session file when folders have no common root**: When comparing directories in different locations (e.g. epoch dirs from separate training runs), `results.txt` was written into the first folder's parent, burying votes in one arbitrary run. Such comparisons opened from a `.imagecompare` file now store results next to the session file as `<session>.results.txt` (named per-session to avoid collisions). Single-root comparisons are unchanged
- **PPMX images now render**: the `.ppmx` float32 depth format never displayed in any prior build — the parser required a `P7` magic/flags header that real files don't have. It now accepts either magic — the real `PPMX` header as well as the legacy `P7` — with the flags line optional under both (detected by size), and a guard so a pixel byte that looks like a newline can't be mistaken for the header.
- **Cropping no longer throws on older VSCode**: crop wrote PNG metadata via `zlib.crc32`, which only exists on Node 20.15+ (VSCode ≥ ~1.91), so every crop failed on older hosts. CRC-32 is now computed locally, so crop works across all supported VSCode versions.
- **PowerPoint export marks the correct winner after reordering columns**: the ✓ was placed using the on-screen column order instead of the original modality index, so any `[`/`]` reorder put it on the wrong slide.
- **Removing a modality removes the right one after reordering**: with columns reordered, deleting a modality could remove a *different* modality's images and mis-assign its vote; the display order is now un-permuted before the removal.
- **Changing the thumbnail size no longer serves stale-size thumbnails from cache**: thumbnails were cached by file + mtime only, so changing `imageCompare.thumbnailSize` kept serving the old size forever; the size is now part of the cache key. There is no config-change listener, so an open comparison keeps the thumbnails it already has; reopen it to re-render everything at the new size.
- **Colliding tuple names no longer share a vote**: two rows whose derived name collided wrote the same `results.txt` key, applying one vote to both; names are now de-duplicated with a ` (N)` suffix.
- **The documented `Del` shortcut now works**: the README shortcut list and the Tools-panel button tooltip both advertised `Del` for deleting the current tuple's files, but no key handler was wired up — only the button worked. `Del` (and `Backspace`) now delete, and are ignored while a text field has focus.
- **Right-click no longer shifts the image on the next click**: a right-click armed the drag-pan with its position, the context menu swallowed the mouse-up, and the stale anchor applied to the next mouse action — panning only starts on the left button now
- **Copy image to clipboard actually works**: the native webview context menu could not serialize the image, so right-click (or `Ctrl+C` with nothing selected) now copies the current image directly as PNG via the browser clipboard, with an "Image copied" toast; pasteable into Slack and friends
- **Mode-2 modality columns return to their original position**: a directory-modality whose column was removed after emptying was re-inserted alphabetically when a file reappeared; it now returns to the position implied by the order the directories were listed in (mode-1 alphabetical placement unchanged)

## [0.2.1] - 2026

### Added
- **PPTX smart parent/crop logic**: When parent and crop are both voted, parent shows as simple full-image slide (voted crops get their own slides). When only parent is voted with exactly one crop, presents as if the crop was voted (crop slide with callout)
- **PPTX non-overlapping crop layout**: Crop centerpiece and callout thumbnail no longer overlap — main image shifts left, thumbnail shrinks if needed
- **Crop scales to each modality's resolution**: Crop rect converted to relative coordinates (0–1) then scaled per-modality, fixing incorrect crops with different image sizes (e.g., 4K vs 1080p)
- **Crop metadata cross-compatibility**: Sharp path now also injects PNG tEXt chunk alongside EXIF, so crops are readable by the standalone HTML tool

### Fixed
- **PPTX crop centerpiece anchored to bottom**: When downsized to avoid overlap, the crop image stays flush with the bottom edge instead of floating mid-slide

## [0.2.0] - 2026

### Added
- **PowerPoint export**: Export voted tuples to `.pptx` files with caption bars (tuple name + modality), crop callout thumbnails, and auto-incremented naming
- **PPMX support in PPTX export**: Custom float32 grayscale images now export correctly to PowerPoint
- **Crop metadata via PNG tEXt chunks**: Jimp fallback path now embeds crop coordinates in PNG tEXt chunks (Sharp path uses EXIF), enabling crop callouts in PPTX for all backends
- **Robust tuple matching tie-breaking**: Crop references (`_cropNN`) are explicitly deprioritized in fuzzy matching, preventing long modality names from incorrectly matching crop files

### Fixed
- **PPTX caption bar rendering**: Replaced complex Sharp-rendered PNG captions with simple pptxgenjs text boxes — no more font metric issues or wrapping bugs
- **PPTX callout outline**: Removed visible outline artifacts from crop callout thumbnails
- **Floating panel violet dot**: Hidden `#thumb-viewport` element before any image is loaded
- **Floating panel initial size**: Canvas starts at 160x100 to prevent zero-height panel during loading

## [0.1.9] - 2026

### Added
- **Directory name disambiguation**: Directories with the same basename are differentiated by prepending parent path components (e.g., `a/results`, `b/results`)
- **Modality pill tooltips**: Hover over a modality pill to see the full directory path
- **Autohiding carousel scrollbar**: Scrollbar only appears on hover or while scrolling

### Fixed
- **Fuzzy matching blocked by exact matches**: Modalities with different filenames (e.g., `_pred` vs `_gt`) were silently dropped when another modality had identical filenames to the reference
- **Carousel resize**: Thumbnail containers now resize properly alongside thumbnails

### Changed
- **Modality pills**: Removed numeric prefix, long names truncated at 20 characters with ellipsis

## [0.1.8] - 2026

### Added
- **Crop snap to square**: Double-click a cardinal (N/S/E/W) crop handle to make the rectangle square by adjusting that edge

## [0.1.7] - 2026

### Added
- **Crop tool**: Draw a rectangle on the image to crop all modalities at the same coordinates, saved as `_cropNN.png` files
- **Delete button**: Delete all files for the current tuple from the Tools panel
- **Floating Tools panel**: Draggable, collapsible panel with minimap, crop, and delete controls (click header to collapse, drag to move)
- **Polling-based file deletion detection**: Reliably detects file deletions on all filesystems including Google Drive/FUSE
- **Debug logging setting**: `imageCompare.debug` enables file watcher diagnostics in webview console

### Fixed
- **Tuple matching with crop files**: Two-pass matching (exact then fuzzy) prevents crop files from stealing matches
- **Winner re-indexing on tuple add/delete**: Voting annotations no longer shift to wrong tuples after crop or delete
- **results.txt persistence on deletion**: Winners file updates immediately when tuples or files are deleted
- **Duplicate file watcher events**: Fixed overlapping watchers in single-directory mode

## [0.1.6] - 2026

### Fixed
- **Sharp load failure on older CPUs**: Extension no longer crashes when Sharp native binaries fail (e.g., "Unsupported CPU: Prebuilt binaries for linux-x64 require v2 microarchitecture")

### Added
- **Three-tier image processing fallback**: Sharp native → Sharp WASM → Jimp (pure JS)
  - `sharpLoader.ts`: dynamic loader that retries with WASM when native Sharp fails
  - Jimp fallback: bundled pure-JS image library as last resort (slower but guaranteed to work)
  - Warning notification shown when running on the Jimp fallback
- **Jimp dependency**: Pure JavaScript image processing library (~1.4MB bundled by webpack)

## [0.1.5] - 2026

### Fixed
- **Cross-platform Sharp binaries**: Fixed native module loading on all platforms (Windows, Linux, macOS)
  - Platform-specific packages now correctly include the appropriate Sharp/libvips binaries

### Added
- **Cursor IDE support**: Extension now available on Open VSX for Cursor users

## [0.1.1] - 2026

### Added
- **Winner voting**: Declare a winner for each tuple in directory-based modes
  - Press Enter or click the circle on thumbnails to toggle winner
  - Winners are persisted to `results.txt` alongside modality folders
  - Win counts shown in parentheses after modality names in status bar
  - Human-readable and editable results file format

### Changed
- **Tuple matching**: Replaced regex-based `extractMatchingKey()` with trie-based `matchTuplesWithTrie()` algorithm
  - Uses longest common prefix (LCP) for efficient matching via trie
  - Falls back to longest common subsequence (LCS) for tie-breaking

## [0.1.0] - 2026

### Added
- Multi-modality image comparison (compare 2+ images)
- Batch mode: select a folder with subdirectories, each becomes a modality
- Remote support: works with VSCode Remote
- Flip comparison: hold Space to flip between current and previous image
- Zoom and pan: mouse wheel to zoom, drag to pan
- Carousel navigation with visual thumbnail grid
- Background thumbnail generation with progress indicator
- Keyboard shortcuts for efficient navigation
- Configurable thumbnail size, prefetch count, and cache settings
