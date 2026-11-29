/** How much of a modality's name its pill shows, and how a pinch or a Ctrl+wheel on the pill row changes that (docs/pointer-input.md, "How much of a name a pill shows"). */

/** The limit a derived name starts at. */
export const DEFAULT_LABEL_LIMIT = 20;
/** The smallest limit a pinch or a Ctrl+wheel reaches. */
const MIN_LABEL_LIMIT = 6;
/** The factor 100 px of Ctrl+wheel up multiplies the limit by. */
const WHEEL_STEP = 1.15;

/** A pill's text: a session label whole, a derived name over the rounded `limit` cut to one character less and an ellipsis (docs/pointer-input.md: session-labels-shown-in-full). */
export function pillLabel(name: string, limit: number, labelsExplicit: boolean): string {
  const shown = Math.round(limit);
  if (labelsExplicit || name.length <= shown) return name;
  return name.slice(0, shown - 1) + '…';
}

/** The limit during a pinch: the limit at its start times the finger spread's ratio, unrounded, from MIN_LABEL_LIMIT up to the longest name. */
export function pinchedLimit(startLimit: number, scale: number, longest: number): number {
  return Math.max(MIN_LABEL_LIMIT, Math.min(longest, startLimit * scale));
}

/** The limit after a Ctrl+wheel of `deltaPx` pixels: wheel up (negative) shows more, WHEEL_STEP per 100 px, bounded as a pinch is. */
export function wheeledLimit(limit: number, deltaPx: number, longest: number): number {
  return pinchedLimit(limit, Math.pow(WHEEL_STEP, -deltaPx / 100), longest);
}
