/** How much of a modality's name its pill shows, and how a pinch on the pill row changes that (docs/pointer-input.md, "The touch layout"). */

/** The limit a derived name starts at. */
export const DEFAULT_LABEL_LIMIT = 20;
/** The smallest limit a pinch reaches. */
const MIN_LABEL_LIMIT = 6;

/** A pill's text: a session label whole, a derived name over `limit` cut to `limit - 1` characters and an ellipsis (docs/pointer-input.md: session-labels-shown-in-full). */
export function pillLabel(name: string, limit: number, labelsExplicit: boolean): string {
  if (labelsExplicit || name.length <= limit) return name;
  return name.slice(0, limit - 1) + '…';
}

/** The limit during a pinch: the limit at its start times the finger spread's ratio, rounded, from MIN_LABEL_LIMIT up to the longest name. */
export function pinchedLimit(startLimit: number, scale: number, longest: number): number {
  return Math.max(MIN_LABEL_LIMIT, Math.min(longest, Math.round(startLimit * scale)));
}
