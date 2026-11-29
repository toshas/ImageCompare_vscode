/** Copies a canvas to the clipboard as a PNG: the write starts before this returns and the encode follows as a promise, which WebKit needs inside a tap (docs/pointer-input.md: copy-writes-inside-the-tap). */
export function copyCanvasNow(canvas: Pick<HTMLCanvasElement, 'toBlob'>, clipboard: Pick<Clipboard, 'write'>, Item: typeof ClipboardItem): Promise<void> {
  const png = new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png'));
  return clipboard.write([new Item({ 'image/png': png })]);
}
