import { describe, expect, it } from 'vitest';
import { diffLines, textChanges, type Change } from './text-diff';

function apply(a: string, changes: Change[]): string {
  let out = '';
  let pos = 0;
  for (const c of changes) {
    expect(c.from).toBeGreaterThanOrEqual(pos);
    expect(c.to).toBeGreaterThanOrEqual(c.from);
    out += a.slice(pos, c.from) + c.insert;
    pos = c.to;
  }
  return out + a.slice(pos);
}

/** Deterministic PRNG for the random edits. */
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

describe('textChanges', () => {
  it('no change', () => {
    expect(textChanges('a\nb', 'a\nb')).toEqual([]);
  });

  it('one edited region becomes one minimal change', () => {
    expect(textChanges('# title\nhello world\nend\n', '# title\nhello there\nend\n')).toEqual([
      { from: 14, to: 19, insert: 'there' },
    ]);
  });

  it('appended line (echo >> file)', () => {
    expect(textChanges('a\nb\n', 'a\nb\nc\n')).toEqual([{ from: 4, to: 4, insert: 'c\n' }]);
  });

  it('separate edits stay separate, so text between them keeps its positions', () => {
    const a = 'one\ntwo\nthree\nfour\nfive\n';
    const b = 'ONE\ntwo\nthree\nfour\nFIVE\n';
    const changes = textChanges(a, b);
    expect(changes).toHaveLength(2);
    expect(apply(a, changes)).toBe(b);
  });

  it('too many differences: one replacement', () => {
    const a = Array.from({ length: 50 }, (_, i) => `a${i}\n`).join('');
    const b = Array.from({ length: 50 }, (_, i) => `b${i}\n`).join('');
    const changes = textChanges(a, b, 10);
    expect(changes).toHaveLength(1);
    expect(apply(a, changes)).toBe(b);
  });

  it('random edit sequences round-trip', () => {
    const words = ['alpha', 'beta', '', '# h', '- item', 'gamma delta', '\r'];
    for (let round = 0; round < 3000; round++) {
      const rand = rng(round);
      const lines = Array.from(
        { length: 1 + Math.floor(rand() * 30) },
        () => words[Math.floor(rand() * words.length)],
      );
      const a = lines.join('\n');
      const edited = [...lines];
      for (let e = Math.floor(rand() * 6); e >= 0; e--) {
        const i = Math.floor(rand() * (edited.length + 1));
        const op = rand();
        if (op < 0.33) edited.splice(i, 1);
        else if (op < 0.66) edited.splice(i, 0, words[Math.floor(rand() * words.length)] ?? '');
        else edited[i] = `${edited[i] ?? ''}x`;
      }
      const b = edited.join('\n');
      expect(apply(a, textChanges(a, b))).toBe(b);
      expect(apply(a, textChanges(a, b, 2))).toBe(b);
    }
  });
});

describe('diffLines', () => {
  it('hunks of a classic example', () => {
    const a = ['a', 'b', 'c', 'a', 'b', 'b', 'a'];
    const b = ['c', 'b', 'a', 'b', 'a', 'c'];
    const hunks = diffLines(a, b, 20) ?? [];
    let out: string[] = [];
    let ai = 0;
    for (const [a0, a1, b0, b1] of hunks) {
      out = out.concat(a.slice(ai, a0), b.slice(b0, b1));
      ai = a1;
    }
    expect(out.concat(a.slice(ai))).toEqual(b);
  });
});
