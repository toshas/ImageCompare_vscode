/** Copies a canvas to the clipboard as a PNG: the write starts before this returns and the encode follows as a promise, which WebKit needs inside a tap (docs/pointer-input.md: copy-writes-inside-the-tap). */
export function copyCanvasNow(canvas: Pick<HTMLCanvasElement, 'toBlob'>, clipboard: Pick<Clipboard, 'write'>, Item: typeof ClipboardItem, isCurrent: () => boolean = () => true): Promise<void> {
  // The PNG rejects if a newer copy started before its encode ended, so that image cannot reach the clipboard (docs/pointer-input.md: latest-copy-wins).
  const png = new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (!isCurrent() ? reject(new Error('Superseded by a newer copy')) : b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png'));
  return clipboard.write([new Item({ 'image/png': png })]);
}

/** Returns a starter of copies; each start returns a check that holds until the next start (docs/pointer-input.md: latest-copy-wins). */
export function copySequence(): () => () => boolean {
  let latest = 0;
  return () => {
    const id = ++latest;
    return () => id === latest;
  };
}
