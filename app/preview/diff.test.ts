// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Block } from '../src/bridge';
import { BlockList, longestIncreasing } from './diff';

/**
 * A block whose HTML depends only on its key; inner positions are relative to
 * the block's line (what equal keys guarantee with `pome-render`).
 */
function block(key: string, line: number, span = 2): Block {
  return {
    key,
    line,
    end: line + span - 1,
    html: `<ul class="${key}"><li data-src-line="${line + 1}" data-src-end="${line + 1}">${key}</li></ul>`,
  };
}

/** Blocks for these keys, laid out one after the other from line 1. */
function doc(keys: string[]): Block[] {
  let line = 1;
  return keys.map((k) => {
    const b = block(k, line, 1 + (k.charCodeAt(0) % 3));
    line = b.end + 2;
    return b;
  });
}

/** What a fresh full render of `blocks` looks like. */
function fresh(blocks: Block[]): string {
  const c = document.createElement('div');
  new BlockList(c).apply(blocks, () => {});
  return c.innerHTML;
}

const noop = () => {};

function child(c: Element, i: number): Element {
  const e = c.children[i];
  if (!e) throw new Error(`no child ${i}`);
  return e;
}
let container: HTMLElement;
let list: BlockList;

beforeEach(() => {
  container = document.createElement('div');
  list = new BlockList(container);
});

describe('BlockList', () => {
  it('first render builds everything, with positions', () => {
    const s = list.apply([block('a', 1), block('b', 4)], noop);
    expect(s).toEqual({ kept: 0, inserted: 2, removed: 0, rebuilt: true });
    expect(child(container, 0).getAttribute('data-src-line')).toBe('1');
    expect(child(container, 0).getAttribute('data-src-end')).toBe('2');
    expect(child(container, 1).getAttribute('data-src-line')).toBe('4');
    expect(container.innerHTML).toContain(
      '<ul class="a" data-src-line="1" data-src-end="2"><li data-src-line="2"',
    );
  });

  it('same render: no DOM mutation at all', () => {
    const blocks = doc(['a', 'b', 'c']);
    list.apply(blocks, noop);
    const records: MutationRecord[] = [];
    const obs = new MutationObserver((r) => records.push(...r));
    obs.observe(container, { subtree: true, childList: true, attributes: true });
    const s = list.apply(blocks, noop);
    obs.disconnect();
    expect(s).toEqual({ kept: 3, inserted: 0, removed: 0, rebuilt: false });
    expect(records).toEqual([]);
  });

  it('editing one block replaces only that node', () => {
    list.apply(doc(['a', 'b', 'c', 'd']), noop);
    const before = Array.from(container.children);
    const s = list.apply(doc(['a', 'b', 'x', 'd']), noop);
    expect(s).toEqual({ kept: 3, inserted: 1, removed: 1, rebuilt: false });
    const after = Array.from(container.children);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    expect(after[2]).not.toBe(before[2]);
    expect(after[3]).toBe(before[3]);
    expect(before[2]?.isConnected).toBe(false);
  });

  it('a line shift moves positions, inner ones included, keeping the nodes', () => {
    list.apply([block('a', 1), block('b', 4)], noop);
    const b = child(container, 1);
    list.apply([block('a', 1, 3), block('b', 10)], noop);
    expect(container.children[1]).toBe(b);
    expect(b.getAttribute('data-src-line')).toBe('10');
    expect(b.getAttribute('data-src-end')).toBe('11');
    expect(b.querySelector('li')?.getAttribute('data-src-line')).toBe('11');
    expect(b.querySelector('li')?.getAttribute('data-src-end')).toBe('11');
    expect(child(container, 0).getAttribute('data-src-end')).toBe('3');
  });

  it.each([
    ['insert at start', ['a', 'b', 'c'], ['x', 'a', 'b', 'c']],
    ['insert in the middle', ['a', 'b', 'c'], ['a', 'x', 'b', 'c']],
    ['insert at end', ['a', 'b', 'c'], ['a', 'b', 'c', 'x']],
    ['delete at start', ['a', 'b', 'c'], ['b', 'c']],
    ['delete in the middle', ['a', 'b', 'c'], ['a', 'c']],
    ['delete at end', ['a', 'b', 'c'], ['a', 'b']],
    ['swap two blocks', ['a', 'b', 'c', 'd'], ['a', 'c', 'b', 'd']],
    ['reverse', ['a', 'b', 'c', 'd'], ['d', 'c', 'b', 'a']],
    ['duplicate keys', ['h', 'p', 'h', 'p', 'h'], ['h', 'p', 'h', 'x', 'h', 'p', 'h']],
    ['all new', ['a', 'b'], ['x', 'y', 'z']],
    ['to empty', ['a', 'b'], []],
    ['from empty', [], ['a', 'b']],
  ])('%s', (_name, from, to) => {
    list.apply(doc(from), noop);
    const before = new Set(container.children);
    const s = list.apply(doc(to), noop);
    expect(container.innerHTML).toBe(fresh(doc(to)));
    const kept = Array.from(container.children).filter((el) => before.has(el)).length;
    expect(s.kept).toBe(kept);
    expect(s.inserted).toBe(to.length - kept);
    expect(s.removed).toBe(from.length - kept);
    // Every key present before and after is kept, not re-created.
    const common = to.filter(
      (k, i) => from.filter((f) => f === k).length > to.slice(0, i).filter((t) => t === k).length,
    );
    expect(kept).toBe(common.length);
  });

  it('runs `prepare` on new blocks only', () => {
    const seen: string[] = [];
    const prepare = (root: DocumentFragment) =>
      root.querySelectorAll('ul').forEach((ul) => seen.push(ul.className));
    list.apply(doc(['a', 'b']), prepare);
    seen.length = 0;
    list.apply(doc(['a', 'x', 'b']), prepare);
    expect(seen).toEqual(['x']);
  });

  it('reset rebuilds everything', () => {
    list.apply(doc(['a', 'b']), noop);
    const a = container.children[0];
    list.reset();
    expect(list.apply(doc(['a', 'b']), noop).rebuilt).toBe(true);
    expect(container.children[0]).not.toBe(a);
  });

  it('an error while patching ends in a full rebuild', () => {
    list.apply(doc(['a', 'b']), noop);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let calls = 0;
    const s = list.apply(doc(['a', 'x', 'b']), () => {
      if (calls++ === 0) throw new Error('boom');
    });
    expect(s.rebuilt).toBe(true);
    expect(container.innerHTML).toBe(fresh(doc(['a', 'x', 'b'])));
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('a block that does not parse to one element is wrapped', () => {
    const s = list.apply(
      [
        { key: 'a', line: 1, end: 1, html: 'text<b>x</b>' },
        { key: 'b', line: 2, end: 2, html: '<p>p</p>' },
      ],
      noop,
    );
    expect(s.inserted).toBe(2);
    expect(container.innerHTML).toBe(
      '<div data-src-line="1" data-src-end="1">text<b>x</b></div><p data-src-line="2" data-src-end="2">p</p>',
    );
  });
});

describe('longestIncreasing', () => {
  it('finds a longest run, skipping unmatched', () => {
    expect([...longestIncreasing([2, -1, 0, 1, 5, 3, 4])].sort()).toEqual([2, 3, 5, 6]);
    expect(longestIncreasing([]).size).toBe(0);
    expect(longestIncreasing([-1, -1]).size).toBe(0);
    expect(longestIncreasing([3, 2, 1]).size).toBe(1);
  });
});

/** Mulberry32: small seeded PRNG, so failures are reproducible. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('property: diffed DOM == fresh render', () => {
  it('random edit sequences', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = rng(seed);
      const pick = <T>(xs: T[]): T => {
        const v = xs[Math.floor(r() * xs.length)];
        if (v === undefined) throw new Error('empty');
        return v;
      };
      // Small alphabet: plenty of duplicate keys.
      const alphabet = ['a', 'b', 'c', 'd', 'e', 'f', 'hr', 'p'];
      let keys = Array.from({ length: Math.floor(r() * 12) }, () => pick(alphabet));
      container = document.createElement('div');
      list = new BlockList(container);
      list.apply(doc(keys), noop);
      for (let step = 0; step < 25; step++) {
        const edits = 1 + Math.floor(r() * 3);
        for (let e = 0; e < edits; e++) {
          const i = Math.floor(r() * (keys.length + 1));
          const op = pick(['insert', 'delete', 'replace', 'move', 'paste', 'clear']);
          if (op === 'insert') keys.splice(i, 0, pick(alphabet));
          else if (op === 'delete') keys.splice(i, 1);
          else if (op === 'replace' && i < keys.length) keys[i] = pick(alphabet);
          else if (op === 'move' && keys.length) {
            const [k = 'a'] = keys.splice(Math.floor(r() * keys.length), 1);
            keys.splice(Math.floor(r() * (keys.length + 1)), 0, k);
          } else if (op === 'paste')
            keys.splice(i, 0, ...Array.from({ length: 5 }, () => pick(alphabet)));
          else if (op === 'clear' && r() < 0.1) keys = [];
        }
        // Line shifts too: a random extra gap before a random block.
        const blocks = doc(keys);
        const gapAt = Math.floor(r() * (blocks.length + 1));
        const gap = Math.floor(r() * 4);
        const shifted = blocks.map((b, j) =>
          j >= gapAt ? block(b.key, b.line + gap, b.end - b.line + 1) : b,
        );
        list.apply(shifted, noop);
        const want = fresh(shifted);
        if (container.innerHTML !== want) {
          expect.fail(
            `seed ${seed}, step ${step}: ${keys.join(',')}\n${container.innerHTML}\n!=\n${want}`,
          );
        }
      }
    }
  }, 30_000); // 300 seeds × 25 renders under happy-dom: a few seconds
});
