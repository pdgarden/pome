import { describe, expect, it } from 'vitest';
import {
  buildAnchors,
  DriverLock,
  follow,
  lineToY,
  revealTop,
  ScrollEcho,
  yToLine,
  type PositionedBlock,
} from './sync-map';

const b = (line: number, end: number, top: number, height: number): PositionedBlock => ({
  line,
  end,
  top,
  height,
});

// Lines 3–4 (a paragraph, 100 px), blank line 5, 6–10 (a list, 200 px), page end at 600.
const table = [b(3, 4, 50, 100), b(6, 10, 170, 200)];
const pts = buildAnchors(table, 12, 600);

describe('anchors (EDITOR_SPEC §9)', () => {
  it('page start, each block top / bottom, page end', () => {
    expect(pts).toEqual([
      { line: 1, y: 0 },
      { line: 3, y: 50 },
      { line: 5, y: 150 },
      { line: 6, y: 170 },
      { line: 11, y: 370 },
      { line: 13, y: 600 },
    ]);
  });

  it('skips blocks without a line and points going backwards', () => {
    const p = buildAnchors([b(0, 0, 10, 20), b(3, 3, 40, 20), b(2, 2, 70, 10)], 5, 200);
    expect(p.map((a) => a.line)).toEqual([1, 3, 4, 6]);
  });

  it('a block of height 0 keeps the mapping monotonic', () => {
    const p = buildAnchors([b(2, 2, 30, 0), b(4, 4, 30, 20)], 5, 100);
    for (let y = 0; y < 100; y += 5)
      expect(yToLine(p, y + 5)).toBeGreaterThanOrEqual(yToLine(p, y));
    for (let l = 1; l < 6; l += 0.25)
      expect(lineToY(p, l + 0.25)).toBeGreaterThanOrEqual(lineToY(p, l));
  });

  it('an empty table maps the whole document linearly', () => {
    const p = buildAnchors([], 9, 500);
    expect(lineToY(p, 1)).toBe(0);
    expect(lineToY(p, 5.5)).toBe(250);
    expect(yToLine(p, 500)).toBe(10);
  });
});

describe('mapping', () => {
  it('interpolates inside a block and across a gap', () => {
    expect(lineToY(pts, 3)).toBe(50);
    expect(lineToY(pts, 4)).toBe(100);
    expect(lineToY(pts, 5.5)).toBe(160);
    expect(lineToY(pts, 8.5)).toBe(270);
    expect(yToLine(pts, 270)).toBe(8.5);
  });

  it('clamps before the first and after the last anchor', () => {
    expect(lineToY(pts, 0)).toBe(0);
    expect(lineToY(pts, 99)).toBe(600);
    expect(yToLine(pts, -10)).toBe(1);
    expect(yToLine(pts, 1e6)).toBe(13);
  });

  it('round-trips within a line, both directions', () => {
    for (let l = 1; l <= 12.9; l += 0.3) expect(yToLine(pts, lineToY(pts, l))).toBeCloseTo(l, 6);
    for (let y = 0; y <= 600; y += 13) expect(lineToY(pts, yToLine(pts, y))).toBeCloseTo(y, 6);
  });
});

describe('follow: edge rules', () => {
  const driver = (top: number) => ({ top, max: 1000, height: 200 });
  const map = (top: number) => top * 2 + 40; // follower offset 40 at the top

  it('top ↔ top, bottom ↔ bottom', () => {
    expect(follow(driver(0), 3000, map)).toBe(0);
    expect(follow(driver(1000), 3000, map)).toBe(3000);
  });

  it('plain mapping mid-document', () => {
    expect(follow(driver(500), 3000, map)).toBe(1040);
  });

  it('eases in near the ends: continuous and monotonic', () => {
    let prev = -1;
    for (let t = 0; t <= 1000; t += 1) {
      const y = follow(driver(t), 3000, map);
      expect(y).toBeGreaterThanOrEqual(prev);
      if (prev >= 0) expect(y - prev).toBeLessThan(10);
      prev = y;
    }
  });

  it('a follower that can’t scroll stays at 0; result clamped', () => {
    expect(follow(driver(500), 0, map)).toBe(0);
    expect(follow(driver(900), 500, map)).toBeLessThanOrEqual(500);
  });

  it('a short driver (max < 2 screens) still reaches both ends', () => {
    const d = (top: number) => ({ top, max: 100, height: 400 });
    expect(follow(d(0), 800, map)).toBe(0);
    expect(follow(d(100), 800, map)).toBe(800);
    expect(follow(d(50), 800, map)).toBeGreaterThan(0);
  });
});

describe('revealTop (cursor sync)', () => {
  const view = { top: 1000, max: 5000, height: 600 };

  it('visible: no scroll', () => {
    expect(revealTop(1100, 1130, view)).toBeNull();
  });

  it('below or above: the line at a third of the view', () => {
    expect(revealTop(2000, 2030, view)).toBe(1800);
    expect(revealTop(500, 530, view)).toBe(300);
  });

  it('cut by an edge counts as not visible', () => {
    expect(revealTop(1590, 1620, view)).toBe(1390);
  });

  it('taller than the view and overlapping it: visible', () => {
    expect(revealTop(800, 2000, view)).toBeNull();
  });

  it('clamped to the scroll range', () => {
    expect(revealTop(50, 70, view)).toBe(0);
    expect(revealTop(5550, 5560, view)).toBe(5000);
  });
});

describe('driver lock', () => {
  it('the driver holds it; the follower is ignored until 100 ms after the last driver scroll', () => {
    let now = 0;
    const lock = new DriverLock(() => now);
    expect(lock.user('editor')).toBe(true);
    now = 50;
    expect(lock.user('preview')).toBe(false);
    now = 90;
    expect(lock.user('editor')).toBe(true); // momentum refreshes the lock
    now = 180;
    expect(lock.user('preview')).toBe(false);
    expect(lock.holder()).toBe('editor');
    now = 191;
    expect(lock.holder()).toBeNull();
    expect(lock.user('preview')).toBe(true);
    expect(lock.holder()).toBe('preview');
  });
});

describe('scroll echo', () => {
  it('our own scroll is ignored once; a user scroll clears it', () => {
    const echo = new ScrollEcho();
    expect(echo.isEcho(100)).toBe(false);
    echo.set(250);
    expect(echo.isEcho(250.4)).toBe(true);
    expect(echo.isEcho(250)).toBe(true); // repeated event at the same place
    expect(echo.isEcho(260)).toBe(false);
    expect(echo.isEcho(250)).toBe(false);
  });
});
