import { describe, expect, it } from 'vitest';
import { fuzzyMatch, rank } from './fuzzy';

describe('fuzzyMatch', () => {
  it('subsequence, case-insensitive, with matched positions', () => {
    expect(fuzzyMatch('tsb', 'Toggle Status Bar')?.positions).toEqual([0, 7, 14]);
    expect(fuzzyMatch('xyz', 'Toggle Status Bar')).toBeNull();
    expect(fuzzyMatch('', 'abc')?.positions).toEqual([]);
  });

  it('prefers word starts', () => {
    // `v` + `s`: the word starts of "View: Split" beat the letters inside words.
    const m = fuzzyMatch('vs', 'View: Split');
    expect(m?.positions).toEqual([0, 6]);
  });

  it('prefers contiguous runs', () => {
    const a = fuzzyMatch('save', 'File: Save') as { score: number };
    const b = fuzzyMatch('save', 'Select All Occurrences Even') as { score: number } | null;
    expect(b === null || a.score > b.score).toBe(true);
    expect(fuzzyMatch('sav', 'File: Save As…')?.positions).toEqual([6, 7, 8]);
  });
});

describe('rank', () => {
  const items = ['View: Split', 'File: Save', 'File: Save As…', 'Select All', 'Theme: Dark'];
  const label = (s: string): string => s;

  it('empty query keeps the given order (recent first)', () => {
    expect(rank(items, ' ', label).map((r) => r.item)).toEqual(items);
  });

  it('best score first, ties alphabetical', () => {
    const out = rank(items, 'save', label).map((r) => r.item);
    expect(out).toEqual(['File: Save', 'File: Save As…']);
    const tie = rank(['b x', 'a x'], 'x', label).map((r) => r.item);
    expect(tie).toEqual(['a x', 'b x']);
    // Same score: the shorter label first.
    expect(rank(['Insert Line Above', 'Insert…'], 'insert', label).map((r) => r.item)).toEqual([
      'Insert…',
      'Insert Line Above',
    ]);
  });

  it('fewer skipped characters rank first', () => {
    const titles = ['View: Cycle Editor / Split / Preview', 'View: Split'];
    expect(rank(titles, 'view split', label)[0]?.item).toBe('View: Split');
  });

  it('word starts rank first', () => {
    expect(rank(['Settle', 'Toggle Line Numbers'], 'tl', label)[0]?.item).toBe(
      'Toggle Line Numbers',
    );
  });
});
