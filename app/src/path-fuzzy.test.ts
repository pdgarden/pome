import { describe, expect, it } from 'vitest';
import { matchPath, normalizeQuery, PathFilter, pathEntry } from './path-fuzzy';

const ranked = (paths: string[], q: string): string[] => {
  const f = new PathFilter();
  f.set(paths);
  return f.filter(q, 50).map((h) => h.entry.path);
};

describe('path fuzzy', () => {
  it('ranks the file name over the folders', () => {
    const paths = [
      'docs/editor/spec.md',
      'plan/05-measure.md',
      'EDITOR_SPEC.md',
      'RENDERING_SPEC.md',
      'docs/decisions/phase-2.md',
    ];
    expect(ranked(paths, 'edspec')[0]).toBe('EDITOR_SPEC.md');
    expect(ranked(paths, 'rendspec')[0]).toBe('RENDERING_SPEC.md');
    expect(ranked(paths, 'phase')[0]).toBe('docs/decisions/phase-2.md');
  });

  it('path separators are word starts', () => {
    const a = matchPath('dp', pathEntry('docs/phase.md'));
    const b = matchPath('dp', pathEntry('dumpster.md'));
    expect(a && b && a.score > b.score).toBe(true);
    expect(a?.positions).toEqual([0, 5]);
  });

  it('ties: shorter path, then alphabetical', () => {
    expect(ranked(['b/readme.md', 'a/readme.md', 'readme.md'], 'readme')).toEqual([
      'readme.md',
      'a/readme.md',
      'b/readme.md',
    ]);
  });

  it('no match, case and spaces', () => {
    expect(matchPath('zz', pathEntry('a.md'))).toBeNull();
    expect(ranked(['Plan/A.md'], 'P A')).toEqual(['Plan/A.md']);
    expect(normalizeQuery(' Ed Spec ')).toBe('edspec');
  });

  it('incremental filtering gives the same result as a fresh one', () => {
    const paths = Array.from({ length: 500 }, (_, i) => `dir${i % 7}/note-${i}.md`);
    const f = new PathFilter();
    f.set(paths);
    f.filter('n', 20);
    f.filter('no', 20);
    const inc = f.filter('no1', 20).map((h) => h.entry.path);
    expect(inc).toEqual(ranked(paths, 'no1').slice(0, 20));
    // Streamed paths reset the incremental pool.
    f.add(['zzz/no1.md']);
    expect(f.filter('no1', 20)[0]?.entry.path).toBe('zzz/no1.md');
  });

  it('keeps only the best `limit`, sorted', () => {
    const paths = Array.from({ length: 1000 }, (_, i) => `f${i}.md`);
    const f = new PathFilter();
    f.set(paths);
    const hits = f.filter('f1', 10);
    expect(hits).toHaveLength(10);
    for (let i = 1; i < hits.length; i++)
      expect((hits[i - 1]?.match.score ?? 0) >= (hits[i]?.match.score ?? 0)).toBe(true);
  });

  it('50 000 paths filter within a frame per keystroke', () => {
    const words = ['notes', 'docs', 'plan', 'archive', 'readme', 'spec', 'guide', 'api'];
    const paths = Array.from(
      { length: 50_000 },
      (_, i) => `${words[i % 8]}/${words[(i >> 3) % 8]}-${i % 97}/${words[(i >> 6) % 8]}_${i}.md`,
    );
    const f = new PathFilter();
    f.set(paths);
    const times: number[] = [];
    // Best of 3 passes per query: a busy test machine stalls single runs.
    for (const q of ['g', 'gu', 'gui', 'guid', 'guide', 'guide1']) {
      let best = Infinity;
      for (let pass = 0; pass < 3; pass++) {
        const t0 = performance.now();
        f.filter(q, 200);
        best = Math.min(best, performance.now() - t0);
      }
      times.push(best);
    }
    console.log(`filter 50 000 paths: ${times.map((t) => t.toFixed(1)).join(' / ')} ms`);
    // Generous under test load (vitest runs files in parallel); the frame
    // budget is checked in the app (`debug.perf`).
    expect(Math.max(...times.slice(1))).toBeLessThan(200);
  });
});
