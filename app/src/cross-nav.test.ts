import { describe, expect, it } from 'vitest';
import { CrossNav } from './cross-nav';

const a = (pos: number) => ({ tab: 'a', path: '/a.md', pos });
const b = (pos: number) => ({ tab: 'b', path: '/b.md', pos });

describe('CrossNav', () => {
  it('goes back to the file a link left, then forward again', () => {
    const n = new CrossNav();
    n.record(a(10));
    expect(n.goBack(b(5))).toEqual(a(10));
    expect(n.goForward(a(12))).toEqual(b(5));
    expect(n.goForward(b(5))).toBeUndefined();
    expect(n.goBack(b(7))).toEqual(a(12));
  });

  it('a new jump drops the forward list', () => {
    const n = new CrossNav();
    n.record(a(1));
    n.goBack(b(2));
    n.record(a(3));
    expect(n.sizes).toEqual([1, 0]);
  });

  it('skips stops of the current tab', () => {
    const n = new CrossNav();
    n.record(a(1));
    n.record(b(2));
    expect(n.goBack(b(9))).toEqual(a(1));
  });

  it('keeps a closed file, drops a closed untitled tab', () => {
    const n = new CrossNav();
    n.record({ tab: 'u', path: null, pos: 0 });
    n.record(a(4));
    n.closed('a', '/a.md');
    n.closed('u', null);
    expect(n.goBack(b(0))).toEqual(a(4));
    expect(n.goBack(a(4))).toBeUndefined();
  });

  it('keeps at most 50 stops', () => {
    const n = new CrossNav();
    for (let i = 0; i < 60; i++) n.record(a(i));
    expect(n.sizes[0]).toBe(50);
  });
});
