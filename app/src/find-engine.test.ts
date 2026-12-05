import { describe, expect, it } from 'vitest';
import {
  compile,
  counterText,
  EMPTY_QUERY,
  execAt,
  expandReplacement,
  type FindQuery,
  findMatches,
  type Match,
  matchIndex,
  preserveCase,
  replacementFor,
  stepIndex,
} from './find-engine';

const q = (search: string, o: Partial<FindQuery> = {}): FindQuery => ({
  ...EMPTY_QUERY,
  search,
  ...o,
});

/** The matched texts of `query` in `text`. */
function found(text: string, query: FindQuery, scope: Match[] | null = null): string[] {
  const c = compile(query);
  if (!c || 'error' in c) throw new Error('no regex');
  return findMatches(text, c.re, { wholeWord: query.wholeWord }, scope).matches.map((m) =>
    text.slice(m.from, m.to),
  );
}

describe('query per toggle (§5.5)', () => {
  const text = 'Foo foo food FOO a.b axb';

  it('plain: case-insensitive substring, regex characters literal', () => {
    expect(found(text, q('foo'))).toEqual(['Foo', 'foo', 'foo', 'FOO']);
    expect(found(text, q('a.b'))).toEqual(['a.b']);
  });

  it('match case', () => {
    expect(found(text, q('foo', { caseSensitive: true }))).toEqual(['foo', 'foo']);
  });

  it('whole word', () => {
    expect(found(text, q('foo', { wholeWord: true }))).toEqual(['Foo', 'foo', 'FOO']);
    expect(found('été étés', q('été', { wholeWord: true }))).toEqual(['été']);
  });

  it('regex, multiline anchors, invalid regex reported', () => {
    expect(found(text, q('a.b', { regex: true }))).toEqual(['a.b', 'axb']);
    expect(found('ab\nac', q('^a', { regex: true }))).toEqual(['a', 'a']);
    expect(compile(q('(', { regex: true }))).toHaveProperty('error');
    expect(compile(q(''))).toBeNull();
    expect(found('été', q('\\p{L}+', { regex: true }))).toEqual(['été']);
  });

  it('empty regex matches step over one character', () => {
    const c = compile(q('^', { regex: true }));
    if (!c || 'error' in c) throw new Error();
    expect(findMatches('a\nb\nc', c.re).matches).toEqual([
      { from: 0, to: 0 },
      { from: 2, to: 2 },
      { from: 4, to: 4 },
    ]);
  });

  it('in selection: only inside the scope ranges, lookarounds see outside', () => {
    const t = 'foo foo foo foo';
    expect(found(t, q('foo'), [{ from: 4, to: 11 }])).toEqual(['foo', 'foo']);
    const c = compile(q('(?<=o )foo', { regex: true }));
    if (!c || 'error' in c) throw new Error();
    expect(findMatches(t, c.re, {}, [{ from: 4, to: 7 }]).matches).toEqual([{ from: 4, to: 7 }]);
    // A match running past the scope's end doesn't count.
    expect(found(t, q('foo'), [{ from: 4, to: 6 }])).toEqual([]);
  });

  it('caps the number of matches', () => {
    const c = compile(q('a'));
    if (!c || 'error' in c) throw new Error();
    const r = findMatches('aaaaa', c.re, {}, null, 3);
    expect(r.matches).toHaveLength(3);
    expect(r.capped).toBe(true);
  });
});

describe('replacement text', () => {
  it('regex groups: $1, $&, $0, $<name>, $$, escapes', () => {
    const m = /(?<k>\w+)=(\w+)/.exec('key=value') as RegExpExecArray;
    expect(expandReplacement('$2=$1', m)).toBe('value=key');
    expect(expandReplacement('[$&|$0]', m)).toBe('[key=value|key=value]');
    expect(expandReplacement('$<k>!', m)).toBe('key!');
    expect(expandReplacement('$$1 $9', m)).toBe('$1 $9');
    expect(expandReplacement('a\\nb\\t\\\\', m)).toBe('a\nb\t\\');
  });

  it('regex replace through execAt keeps lookbehind context', () => {
    const c = compile(q('(\\d+)px', { regex: true }));
    if (!c || 'error' in c) throw new Error();
    const text = 'w: 12px';
    const m = execAt(text, c.re, 3);
    expect(m?.[1]).toBe('12');
    expect(replacementFor(q('', { regex: true, replace: '$1em' }), '12px', m)).toBe('12em');
  });

  it('preserve case: lower, Title, UPPER, mixed as typed', () => {
    expect(preserveCase('foo', 'Bar')).toBe('bar');
    expect(preserveCase('Foo', 'bar')).toBe('Bar');
    expect(preserveCase('FOO', 'bar')).toBe('BAR');
    expect(preserveCase('fOo', 'baR')).toBe('baR');
    expect(preserveCase('F', 'bar')).toBe('Bar');
    expect(preserveCase('12', 'bar')).toBe('bar');
    expect(replacementFor(q('foo', { replace: 'bar', preserveCase: true }), 'FOO', null)).toBe(
      'BAR',
    );
  });

  it('plain mode keeps $ literal', () => {
    expect(replacementFor(q('x', { replace: '$1' }), 'x', null)).toBe('$1');
  });
});

describe('navigation and counter', () => {
  const ms: Match[] = [
    { from: 0, to: 3 },
    { from: 10, to: 13 },
    { from: 20, to: 23 },
  ];

  it('next from a cursor or the current match, wrapping', () => {
    expect(stepIndex(ms, 5, 5, 1)).toEqual({ index: 1, wrapped: false });
    expect(stepIndex(ms, 10, 13, 1)).toEqual({ index: 2, wrapped: false });
    expect(stepIndex(ms, 20, 23, 1)).toEqual({ index: 0, wrapped: true });
    expect(stepIndex(ms, 0, 0, 1)).toEqual({ index: 0, wrapped: false });
  });

  it('previous, wrapping', () => {
    expect(stepIndex(ms, 10, 13, -1)).toEqual({ index: 0, wrapped: false });
    expect(stepIndex(ms, 0, 3, -1)).toEqual({ index: 2, wrapped: true });
    expect(stepIndex([], 0, 0, 1)).toEqual({ index: -1, wrapped: false });
  });

  it('empty matches: the one at the cursor is current, next goes past it', () => {
    const e: Match[] = [
      { from: 0, to: 0 },
      { from: 2, to: 2 },
    ];
    expect(stepIndex(e, 0, 0, 1)).toEqual({ index: 1, wrapped: false });
    expect(stepIndex(e, 2, 2, -1)).toEqual({ index: 0, wrapped: false });
  });

  it('current index and counter text', () => {
    expect(matchIndex(ms, 10, 13)).toBe(1);
    expect(matchIndex(ms, 10, 12)).toBe(-1);
    const c = compile(q('x'));
    expect(counterText(c, 3, false, 1)).toBe('2 of 3');
    expect(counterText(c, 3, true, -1)).toBe('? of 3+');
    expect(counterText(c, 0, false, -1)).toBe('No results');
    expect(counterText(compile(q('(', { regex: true })), 0, false, -1)).toBe('Invalid regex');
    expect(counterText(null, 0, false, -1)).toBe('');
  });
});
