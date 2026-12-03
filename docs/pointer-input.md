# Pointer Input: Pill Drag and the Touch Layout

Mouse and finger input beyond the keyboard: dragging a modality pill to reorder the columns, and
the touch layout of phones and tablets. Both live in the webview bundle: the extension panel, the
standalone page and a published comparison behave the same.

Code:
- `webview/pillReorder.ts`: pure; the move permutation, the drop slot, the per-pill shift.
- `webview/pillDrag.ts`: the pill row's pointer gestures.
- `webview/touchInput.ts`: the image's and the strip's touch gestures, and the file-name hold.
- `webview/pillLabel.ts`: pure; how much of a name a pill shows, and the new limit after a pinch or
  a Ctrl+wheel step.
- `webview/imageClipboard.ts`: the copy that starts inside the tap, and `copySequence`, which copy
  is the latest.
- `webview/comparisonModel.ts`: pure; `modalityMoved`, the move's new order and its remap.
- `webview/main.ts`: `moveModality`, `setupTouch`, `carouselOffsetPx`, `startCopy`.
- `webviewShell.ts`: the `touch-ui` styles, the ▦ and copy buttons, the help rows.

Pinned by:
- `test/unit/pillReorder.test.ts`, `test/unit/comparisonModel.test.ts`, `test/unit/pillLabel.test.ts`,
  `test/unit/imageClipboard.test.ts` and `test/unit/pillDragPinch.test.ts` (Vitest, mutation-gated);
- `test/webview/pill-drag.spec.ts`, `test/webview/touch-layout.spec.ts`,
  `test/webview/pill-label-wheel.spec.ts` and `test/webview/copy-progress.spec.ts` (Playwright on the
  real bundle).

## A reorder is one move

`[` / `]` move the current modality one slot; dropping a dragged pill moves *that* pill to the slot
it was dropped on. Both go through `moveModality(from, to)`. It changes only the order: votes and
hidden pills hold original indices, so they follow their columns. It remaps the two display indices
`main.ts` holds through the same permutation (`movedIndex`): the Space-peek target and the current
modality.

A move is not a swap: the pills between `from` and `to` close up by one. A swap-shaped remap gets
this wrong and moves the selection to another pill. The shown modality follows its modality:
dragging some other pill never changes what is on screen.

## The drag

- **Mouse**: a press on a pill becomes a drag once the pointer has moved 5 px; less is a click,
  which selects the pill as before.
- **Pen**: a mouse, with one difference: the row clicks a tap itself, as it does a finger's (below).
- **Finger**: a press on a pill lifts it after a 300 ms hold within 8 px. A finger that moves first
  pans the row instead, with a fling on release; one lifted before the hold is a tap, which selects.

While the pill is lifted nothing is rebuilt. It follows the pointer, clamped to the row's ends with
its lift scale included. It scales about its centre, whatever origin a resting end pill has.
`dropSlot` finds the target slot by binary search over pill midpoints cached at the lift. Only pills
that change side get a new transform (`slotShift`), so a move costs the same with five pills or five
hundred.

The clamp, midpoints and slide are read from the pills' rects. A hover scale or a landed pill's
glide is undone in arithmetic from the computed transform: `offsetLeft` and `offsetWidth` round to
whole px, and pills sit between them, while clearing the transforms to measure would snap a glide
still running from the last drop.

The slot is searched from where the *pointer* puts the pill, not from the clamped drawing. A clamped
centre can never pass the midpoint of an end pill no narrower than the dragged one, so that end slot
would be unreachable.

Near the row's edges the row auto-scrolls. The drop commits once: one `moveModality`, one rebuild of
the row and the strip. It keeps the row where the user left it, and the landed pill glides from
where it was let go. A rebuild per move both stutters on a long row and destroys the element under
the pointer.

**The row owns its touches.** It is `touch-action: none` and cancels every `touchstart`. A pan the
browser has claimed cannot be handed back to a pill lifted mid-gesture. Chrome's own long press, a
haptic then a `pointercancel`, grows from an uncancelled `touchstart`; on Android it ended every
drag at the lift. Cancelling `touchstart` also cancels the browser's tap-to-click, so the row clicks
the pill itself for a tap.

**Only the row's capture ends a drag.** The lift captures the pointer to the row so the drag survives
the finger leaving it. A real Android WebView has already captured a touch to the pressed pill, so
the hand-over fires `lostpointercapture` *at the pill*, which bubbles to the row. Read as a release,
that ended every drag at 0 px on the phone. Headless Chromium's touch emulation fires no
implicit-capture events at all, which is why every emulated run passed. The spec dispatches the
pill's `lostpointercapture` by hand.

The `pointerup` that ends a drag or a pan is not a click on the pill under it. Chromium, probed,
sends no click at all after a drop that rebuilds the row (the pressed pill is gone). After a drag
dropped where it started, it clicks the row, the capture target, never the pill. Another engine may
click the pill beneath, so a mouse or pen drag arms a swallow.

The swallow eats only a click a pointer made (`detail` ≥ 1), and the next press anywhere disarms it:
a release that no click follows — Chromium's usual case — must not leave it waiting for the next
real click, and a programmatic `click()` or keyboard activation (`detail` 0) was never the
release's.

A finger arms nothing: a cancelled `touchstart` sends no click, so a finger's swallow would eat the
row's own click for the next tap. A pen tap is the row's to click: an engine that also fires touch
events for a stylus sends no click (the row cancels `touchstart`). An engine that clicks anyway, as
Chromium does, has that click swallowed, so the pill sees exactly one.

## Copying the image

Copy Image in the context menu, `Ctrl`/`Cmd`+`C` and the touch layout's copy button copy the image
on screen at full resolution as a PNG. They share one feedback rule and one order rule.
- The toast shows "Copying…" at once and keeps it until the copy settles. Then it shows "Image
  copied", which goes after 1.4 s, or "Copy failed". On a phone, the PNG encode of a large image can
  take seconds, and without this a tap seemed to do nothing.
- The image is taken when the copy starts. Navigating away while the copy runs does not change which
  image is copied.
- A copy that starts while an earlier one runs replaces it. The earlier one can no longer change the
  toast or the clipboard, so the clipboard ends with the image of the latest copy
  (`latest-copy-wins`).
- A desktop copy from a document without focus waits until the window has focus again, because
  Chromium refuses that write. "Copying…" shows while it waits.

## How much of a name a pill shows

A name derived from a directory is cut to a limit, 20 characters at first, with an ellipsis. Two
inputs change the limit, from 6 characters up to the longest derived name. The limit is part of the
saved view, so a reload keeps it wherever the host keeps a view (`docs/standalone.md`, "The view
survives a reload").
- In the touch layout, two fingers pinch the pill row (see "The touch layout").
- In every layout, Ctrl+wheel over the pill row: wheel up shows more, and wheel down shows less.
  Each 100 px of wheel is a factor of 1.15. A trackpad pinch arrives as Ctrl+wheel, so it does the
  same. The row takes every Ctrl+wheel, also when it does not overflow, so the page never zooms
  there. A wheel without Ctrl still scrolls the row.

The limit is kept unrounded and shown rounded, so small trackpad steps add up, also at a bound. The
pill under the fingers or the pointer stays under it while the row can scroll: the row keeps it
there by scrolling. At an end of the row, and in a row that does not overflow, the labels move
under it. A session file's labels always show in full (`session-labels-shown-in-full`).

## The touch layout

Chosen once at load, from `(pointer: coarse)`: the *primary* pointer. A touchscreen laptop driven by
its trackpad, and VS Code on a desktop, keep the desktop layout unchanged. There is no host flag: the
device decides, not the host. A device in the touch layout adds `touch-ui` to `body`.

- **The strip** is a full-width, opaque picker over the image, hidden until the ▦ button in the bar
  opens it. The image area therefore spans the whole viewer: `carouselOffsetPx()` is 0 here, where
  the desktop strip sits beside the image. A single-tuple comparison has no strip and no ▦: the
  button's box shows only while `#viewer` carries `has-carousel`, the class main.ts sets beside
  `#carousel.active` (not `:has()`, which Safari < 15.4 and Firefox < 121 lack), and hidden the
  button takes no room in the bar, as on desktop.
- The strip takes the viewer's width and refits on resize and rotation; tiles have a 56 px floor,
  and columns that don't fit scroll sideways. A finger drags it (the same paths the wheel and the
  horizontal scrollbar drive). A tile tap navigates as a click does and closes the strip.
- **On the image**: a one-finger swipe steps once when it crosses 40 px. Sideways switches modality
  (skipping hidden ones, as ← / → do); up or down switches tuple (up is next). Touch and hold
  (350 ms within 10 px) flips to the previous modality until the finger lifts, as holding Space
  does. Two fingers pinch-zoom about their midpoint and pan; lifting one never turns the other
  into a swipe. A tap on the zoom readout resets zoom and pan.
- **The copy button** is to the right of ▦, in the same style, with a copy icon. A tap copies the
  image on screen, as Copy Image and `Ctrl`+`C` do, with the same feedback (see "Copying the
  image"). The button shows in every comparison with an image, also in a single-tuple one that
  has no ▦. The tap starts the write at once and gives the clipboard the PNG as a promise, because
  WebKit refuses a write that starts after the tap (`copy-writes-inside-the-tap`).
- **The file name**: touch and hold (350 ms within 10 px) shows the full text in a tooltip above
  the bar, until the finger lifts. The name is cut with an ellipsis when the bar is too narrow. A
  tap does nothing.
- **The pill row**: two fingers pinch it. Spread them to show more of each derived name, and pinch
  them to show less (see "How much of a name a pill shows"). The limit scales with the distance
  between the fingers. The pill under the midpoint of the fingers stays under it while the row can
  scroll. A pinch never lifts, moves or selects a pill (`row-pinch-never-reorders`).
- **Gestures load nothing.** Each image and strip gesture calls the action its key calls
  (`stepModality`, `loadTuple`, the Space swap), so dwell, priorities and column reports apply
  exactly as they do to keys. The file-name hold and the row pinch change only what the bar shows.
- **Off in this layout**:
  - the Tools panel (and with it crop and PPTX);
  - the strip's resize handle;
  - the vote circles on tiles;
  - the pill path tooltip;
  - every context menu: Android opens one on any long press, and here a long press is the flip, the
    pill lift or the file-name hold;
  - text selection, the long-press callout, the tap highlight, image dragging, and the browser's own
    pinch and pan.
- The pills' hover look applies only under `(hover: hover)`, so a tapped pill is not left enlarged.
- The strip's inner horizontal scroller says `touch-action: none` itself. An ancestor's `none` stops
  at a scroll container; below it, the browser claimed the first vertical move and cancelled the
  finger.
- **A finger never reaches the mouse handlers** on the image. A touch `pointerdown` is cancelled,
  so no compatibility mouse events follow, and mouse pan and crop never see a finger.
- Larger targets (40 px bar buttons, larger pills); in portrait the pill row takes its own line.
  The help modal shows a Touch section instead of the keyboard rows. Keys still work, for a tablet
  with a keyboard.

## Invariants

- **`reorder-is-one-move`** — every reorder, `[` / `]` and a pill drop alike, goes through
  `moveModality(from, to)`. It changes only the order. It remaps the Space-peek target and the
  current modality through `movedIndex`, and the modalities between `from` and `to` shift by one. A
  swap-shaped remap moves the selection to another pill, and no check fails.
- **`drag-commits-once`** — while a pill is lifted only inline transforms change, and only on pills
  that change side; the row and the strip are rebuilt once, on the drop.
- **`row-owns-touch`** — the pill row is `touch-action: none` and cancels `touchstart`; it pans, flings
  and clicks for taps itself. Without either half, Chrome claims the gesture and cancels the drag.
- **`only-row-capture-ends-drag`** — only a `lostpointercapture` whose target is the row ends a drag;
  a pill's own (a real touch's implicit capture handed to the row) bubbles there too.
- **`drag-is-not-a-click`** — the `pointerup` that ends a drag or a pan never clicks the pill under it.
- **`touch-layout-by-primary-pointer`** — the touch layout is decided once at load from
  `(pointer: coarse)` and nothing else; under a fine primary pointer the desktop layout is unchanged.
- **`strip-offset-from-one-helper`** — the strip's horizontal offset into the image area comes only
  from `carouselOffsetPx()`; the phone strip covers the image instead of standing beside it, and a
  site that still reads `CAROUSEL_WIDTH` misplaces zoom, pan and the crop overlay by the strip's width.
- **`gestures-load-nothing`** — no touch gesture requests images or touches the loading machinery
  itself. An image or strip gesture calls the action its key calls and nothing else; the file-name
  hold and the row pinch change only what the bar shows.
- **`copy-writes-inside-the-tap`** — the copy button calls `navigator.clipboard.write` before its tap
  handler returns, with the PNG as a promise in the `ClipboardItem`. A write that waits for the
  encode is refused on iOS, and no check here runs WebKit.
- **`latest-copy-wins`** — a copy that starts while an earlier one is in flight replaces it, from
  every trigger alike. The earlier copy's result never changes the toast, and its image never
  reaches the clipboard after the newer copy started. Without it, a slow first copy that settles last
  shows its "Image copied" over the second, and an engine may keep its image.
- **`row-pinch-never-reorders`** — a pinch on the pill row changes only how much of each derived name
  shows. It never lifts, moves or selects a pill. A second finger before the lift cancels the hold
  and starts the pinch; a pill that is already lifted ignores a second finger.
- **`session-labels-shown-in-full`** — a session file's labels are the user's words, so no limit cuts
  them, neither the pinch's nor the Ctrl+wheel's. Only a name derived from a directory is cut.
- **`touch-opens-no-menu`** — in the touch layout no long press opens a context menu, anywhere.
