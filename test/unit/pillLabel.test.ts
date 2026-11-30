import { describe, it, expect } from 'vitest';
import { DEFAULT_LABEL_LIMIT, pillLabel, pinchedLimit, wheeledLimit } from '../../src/webview/pillLabel';

// Expected values are written out from docs/pointer-input.md ("How much of a name a pill shows"), never recomputed
// from the functions under test.

const LONG = 'depth_anything_v2_large_finetuned'; // 33 characters

describe('pill label limit (pillLabel.ts, real code)', () => {
  it('a derived name starts at 20 characters: 19 and an ellipsis over it, whole at or under it', () => {
    expect(pillLabel(LONG, DEFAULT_LABEL_LIMIT, false)).toBe('depth_anything_v2_l…');
    expect(pillLabel('exactly_twenty_chars', DEFAULT_LABEL_LIMIT, false)).toBe('exactly_twenty_chars');
    expect(pillLabel('GT', DEFAULT_LABEL_LIMIT, false)).toBe('GT');
  });

  it('a session label shows in full at any limit, the pinch floor included', () => {
    expect(pillLabel(LONG, DEFAULT_LABEL_LIMIT, true)).toBe(LONG);
    expect(pillLabel(LONG, 6, true)).toBe(LONG);
  });

  it('the pinch scales the start limit by the spread ratio, unrounded; the label shows it rounded', () => {
    expect(pinchedLimit(20, 1.5, 33)).toBe(30);
    expect(pinchedLimit(20, 0.5, 33)).toBe(10);
    expect(pinchedLimit(10, 1.26, 33)).toBeCloseTo(12.6, 9);
    expect(pinchedLimit(20, 1, 33)).toBe(20);
    expect(pillLabel(LONG, 12.6, false)).toBe('depth_anythi…');
    expect(pillLabel(LONG, 6.4, false)).toBe('depth…');
  });

  it('the pinch stops at 6 characters below and at the longest name above, where nothing is cut', () => {
    expect(pinchedLimit(20, 0.1, 33)).toBe(6);
    expect(pillLabel(LONG, pinchedLimit(20, 0.1, 33), false)).toBe('depth…');
    expect(pinchedLimit(20, 3, 33)).toBe(33);
  });

  it('a Ctrl+wheel step multiplies the limit by 1.15 per 100 px: wheel up (negative) shows more, down less', () => {
    expect(wheeledLimit(20, -100, 33)).toBeCloseTo(23, 9);
    expect(wheeledLimit(20, -200, 33)).toBeCloseTo(26.45, 9);
    expect(wheeledLimit(23, 100, 33)).toBeCloseTo(20, 9);
    expect(wheeledLimit(20, 100, 33)).toBeCloseTo(17.3913, 4);
    expect(wheeledLimit(20, 0, 33)).toBe(20);
  });

  it('a Ctrl+wheel step stops at 6 below and at the longest name above', () => {
    expect(wheeledLimit(6.5, 100, 33)).toBe(6);
    expect(wheeledLimit(32, -100, 33)).toBe(33);
  });

  it('small Ctrl+wheel steps add up off a bound, as the limit is kept unrounded', () => {
    // Thirty 4 px steps up from the floor: 6 * 1.15^1.2 = 7.0956, though no single step moves the rounded limit.
    let limit = 6;
    limit = wheeledLimit(limit, -4, 33);
    expect(pillLabel(LONG, limit, false)).toBe('depth…');
    for (let i = 1; i < 30; i++) limit = wheeledLimit(limit, -4, 33);
    expect(limit).toBeCloseTo(7.0956, 3);
    expect(pillLabel(LONG, limit, false)).toBe('depth_…');
  });
});
