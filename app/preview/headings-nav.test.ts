import { describe, expect, it } from 'vitest';
import { CHAIN_MS, jumpIndex, Jumper } from './headings-nav';

describe('j / k (RENDERING_SPEC §16)', () => {
  it('next = first heading more than 30 px below the top; previous = last one above it', () => {
    const tops = [-400, -10, 24, 31, 600];
    expect(jumpIndex(tops, 1)).toBe(3);
    expect(jumpIndex(tops, -1)).toBe(1);
    expect(jumpIndex([-50, -20], 1)).toBe(-1);
    expect(jumpIndex([10, 200], -1)).toBe(-1);
  });

  it('presses within 800 ms chain from the last target', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const j = new Jumper();
    let measured = 0;
    const tops = (): number[] => {
      measured++;
      return [0, 100, 200, 300]; // smooth scroll not started yet
    };
    expect(j.target(ids, tops, 1, 0)).toBe('b');
    expect(j.target(ids, tops, 1, 200)).toBe('c');
    expect(j.target(ids, tops, 1, 400)).toBe('d');
    expect(j.target(ids, tops, 1, 500)).toBeNull(); // past the last one
    expect(j.target(ids, tops, -1, 600)).toBe('c');
    expect(measured).toBe(1);
    // Too late: measured again from the view.
    expect(j.target(ids, tops, 1, 600 + CHAIN_MS)).toBe('b');
    expect(measured).toBe(2);
  });

  it('a target gone from the document is not chained from', () => {
    const j = new Jumper();
    const tops = (): number[] => [-100, 50];
    expect(j.target(['a', 'b'], tops, 1, 0)).toBe('b');
    expect(j.target(['a', 'x'], tops, -1, 100)).toBe('a');
  });
});
