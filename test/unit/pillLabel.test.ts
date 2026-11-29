import { describe, it, expect } from 'vitest';
import { DEFAULT_LABEL_LIMIT, pillLabel, pinchedLimit } from '../../src/webview/pillLabel';

// Expected values are written out from docs/pointer-input.md ("The pill row"), never recomputed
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

  it('the pinch scales the start limit by the spread ratio, rounded', () => {
    expect(pinchedLimit(20, 1.5, 33)).toBe(30);
    expect(pinchedLimit(20, 0.5, 33)).toBe(10);
    expect(pinchedLimit(10, 1.26, 33)).toBe(13);
    expect(pinchedLimit(20, 1, 33)).toBe(20);
  });

  it('the pinch stops at 6 characters below and at the longest name above, where nothing is cut', () => {
    expect(pinchedLimit(20, 0.1, 33)).toBe(6);
    expect(pillLabel(LONG, pinchedLimit(20, 0.1, 33), false)).toBe('depth…');
    expect(pinchedLimit(20, 3, 33)).toBe(33);
  });
});
