import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installPillDrag, PillDragActions } from '../../src/webview/pillDrag';

// The pill row's second-finger rules (docs/pointer-input.md: row-pinch-never-reorders), on the real
// installPillDrag over a minimal fake row. Node's EventTarget does not bubble, so every pointer event
// is dispatched at the row with the touched pill as its target, as a real one arrives by bubbling.
// The Playwright spec drives the same rules on the real bundle; this one is what the mutation
// harness can run.

const PILL_W = 100;
const GAP = 4;

function rig(pillCount = 4) {
  const row = new EventTarget() as EventTarget & Record<string, unknown>;
  const fakeClassList = () => ({ add() {}, remove() {}, contains: () => false });
  row.scrollLeft = 0;
  row.classList = fakeClassList();
  row.setPointerCapture = () => {};
  row.getBoundingClientRect = () => ({ left: 0, right: 600, top: 0, bottom: 40, width: 600, height: 40 });
  const pills = Array.from({ length: pillCount }, (_, i) => {
    const pill: Record<string, unknown> = {
      style: {} as Record<string, string>,
      classList: fakeClassList(),
      click: vi.fn(),
      closest: () => pill,
      getBoundingClientRect: () => {
        const left = i * (PILL_W + GAP) - (row.scrollLeft as number);
        return { left, right: left + PILL_W, width: PILL_W, top: 0, bottom: 40, height: 40 };
      },
    };
    return pill;
  });
  row.querySelectorAll = () => pills;
  const actions = {
    onStart: vi.fn(),
    onDrop: vi.fn(),
    onPinchStart: vi.fn(),
    onPinch: vi.fn(),
  } satisfies PillDragActions;
  installPillDrag(row as unknown as HTMLElement, actions);

  const fire = (type: string, id: number, x: number, target: unknown = row) => {
    const e = Object.assign(new Event(type), { pointerId: id, pointerType: 'touch', button: 0, clientX: x, clientY: 20 });
    Object.defineProperty(e, 'target', { value: target });
    row.dispatchEvent(e);
  };
  const pillAt = (x: number) => pills[Math.floor(x / (PILL_W + GAP))];
  return {
    row, pills, actions,
    down: (id: number, x: number) => fire('pointerdown', id, x, pillAt(x) ?? row),
    move: (id: number, x: number) => fire('pointermove', id, x),
    up: (id: number, x: number) => fire('pointerup', id, x),
  };
}

describe('pill row pinch (pillDrag.ts, real code)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) }));
    vi.stubGlobal('getComputedStyle', () => ({ transform: 'none', transformOrigin: '0px' }));
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('navigator', {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('a second finger before the lift pinches: the hold never lifts, and no pill is moved or clicked', () => {
    const r = rig();
    r.down(0, 150);
    vi.advanceTimersByTime(100);
    r.down(1, 250);
    expect(r.actions.onPinchStart).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    r.move(0, 100);
    r.move(1, 300);
    // Spread from 100 px to 200 px.
    expect(r.actions.onPinch).toHaveBeenLastCalledWith(2);
    r.up(1, 300);
    r.up(0, 100);
    expect(r.actions.onStart).not.toHaveBeenCalled();
    expect(r.actions.onDrop).not.toHaveBeenCalled();
    for (const p of r.pills) expect(p.click).not.toHaveBeenCalled();
  });

  it('once one finger lifts the pinch is over: the other pinches, pans, taps and lifts nothing', () => {
    const r = rig(8);
    r.down(0, 150);
    r.down(1, 250);
    r.move(1, 300);
    const pinches = r.actions.onPinch.mock.calls.length;
    r.up(1, 300);
    const scrolled = r.row.scrollLeft;
    for (let x = 160; x <= 400; x += 40) r.move(0, x);
    vi.advanceTimersByTime(1000);
    r.up(0, 400);
    expect(r.actions.onPinch).toHaveBeenCalledTimes(pinches);
    expect(r.row.scrollLeft).toBe(scrolled);
    expect(r.actions.onStart).not.toHaveBeenCalled();
    for (const p of r.pills) expect(p.click).not.toHaveBeenCalled();
  });

  it('after both pinch fingers lift, the row is free again: the next tap clicks its pill', () => {
    const r = rig();
    r.down(0, 150);
    r.down(1, 250);
    r.move(1, 300);
    r.up(1, 300);
    r.up(0, 150);
    r.down(2, 150);
    r.up(2, 150);
    expect(r.pills[1].click).toHaveBeenCalledTimes(1);
    for (const i of [0, 2, 3]) expect(r.pills[i].click).not.toHaveBeenCalled();
  });

  it('a lifted pill ignores a second finger and its drag goes on to the drop', () => {
    const r = rig();
    r.down(0, 50);
    vi.advanceTimersByTime(350);
    expect(r.actions.onStart).toHaveBeenCalledTimes(1);
    // A still second finger on pill 2, held past the lift delay: were it a press, it would lift pill 2.
    r.down(1, 300);
    vi.advanceTimersByTime(1000);
    r.move(1, 302);
    expect(r.actions.onPinchStart).not.toHaveBeenCalled();
    expect(r.actions.onStart).toHaveBeenCalledTimes(1);
    // Pill 0's centre (50) carried past pill 2's (258).
    r.move(0, 270);
    r.up(1, 302);
    r.up(0, 270);
    expect(r.actions.onDrop).toHaveBeenCalledWith(0, 2);
    expect(r.actions.onPinch).not.toHaveBeenCalled();
  });
});
