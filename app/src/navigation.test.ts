import {
  EditorSelection,
  type EditorState,
  StateEffect,
  type StateCommand,
  type Transaction,
} from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { classifyLink } from '../preview/links';
import { HistoryCursor, MAX_FIND_HISTORY, pushQuery } from './find-history';
import { headingById } from './follow-link';
import { clampedPosition, headingAtLine, headingItems, parseLineCol } from './goto';
import { adjacentHeading, frontMatterEnd, jumpTo, nextHeading, sourceHeadings } from './headings';
import { linkAt } from './link-at';
import { goBack, goForward, LONG_MOVE, MAX_STOPS, navHistory, navState } from './nav-history';
import { st } from './test-state';

function run(cmd: StateCommand, state: EditorState): EditorState {
  let next = state;
  cmd({ state, dispatch: (tr: Transaction) => (next = tr.state) });
  return next;
}

const lines = (n: number): string =>
  Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n');
const withNav = (text: string): EditorState =>
  st(text, [{ effects: StateEffect.appendConfig.of(navHistory) }]);
const lineStart = (s: EditorState, n: number): number => s.doc.line(n).from;
const cursorLine = (s: EditorState): number => s.doc.lineAt(s.selection.main.head).number;
const click = (s: EditorState, line: number): EditorState =>
  s.update({ selection: EditorSelection.cursor(lineStart(s, line)), userEvent: 'select.pointer' })
    .state;

describe('search history (§5.5)', () => {
  it('most recent first, deduplicated, capped, empty ignored', () => {
    let h: string[] = [];
    for (let i = 0; i < 60; i++) h = pushQuery(h, `q${i % 55}`);
    h = pushQuery(h, '');
    expect(h).toHaveLength(MAX_FIND_HISTORY);
    expect(h[0]).toBe('q4');
    expect(h.filter((q) => q === 'q4')).toHaveLength(1);
  });

  it('↑ goes older (skipping what is shown), ↓ back to the draft', () => {
    const c = new HistoryCursor(['b', 'a', 'z'], 'b');
    expect(c.up()).toBe('a');
    expect(c.up()).toBe('z');
    expect(c.up()).toBeNull();
    expect(c.down()).toBe('a');
    expect(c.down()).toBe('b');
    expect(c.down()).toBeNull();
  });
});

describe('cursor history (§5.6)', () => {
  it('long moves and explicit jumps leave stops; back / forward walk them', () => {
    let s = withNav(lines(100));
    s = click(s, 50); // > 10 lines: stop at line 1
    s = click(s, 55); // short: no stop
    s = s.update(jumpTo(s, lineStart(s, 90))).state; // jump: stop at 55
    expect(navState(s).back.map((p) => s.doc.lineAt(p).number)).toEqual([1, 55]);
    s = run(goBack, s);
    expect(cursorLine(s)).toBe(55);
    s = run(goBack, s);
    expect(cursorLine(s)).toBe(1);
    expect(run(goBack, s)).toBe(s);
    s = run(goForward, s);
    expect(cursorLine(s)).toBe(55);
    s = run(goForward, s);
    expect(cursorLine(s)).toBe(90);
    expect(run(goForward, s)).toBe(s);
  });

  it('a new stop after going back drops the forward list', () => {
    let s = withNav(lines(100));
    s = click(s, 40);
    s = click(s, 80);
    s = run(goBack, s);
    expect(navState(s).forward).toHaveLength(1);
    s = click(s, 20);
    expect(navState(s).forward).toHaveLength(0);
  });

  it(`moves of ${LONG_MOVE} lines or less, typing and programmatic moves leave none`, () => {
    let s = withNav(lines(100));
    s = click(s, 1 + LONG_MOVE);
    s = s.update({ selection: EditorSelection.cursor(lineStart(s, 80)) }).state;
    s = s.update({ changes: { from: 0, insert: lines(30) + '\n' } }).state;
    expect(navState(s).back).toEqual([]);
  });

  it('stops follow edits', () => {
    let s = withNav(lines(100));
    s = click(s, 50);
    const before = navState(s).back[0];
    s = s.update({ changes: { from: 0, insert: 'abc\n' } }).state;
    expect(navState(s).back[0]).toBe((before ?? 0) + 4);
    s = run(goBack, s);
    expect(cursorLine(s)).toBe(2);
  });

  it(`keeps ${MAX_STOPS} stops`, () => {
    let s = withNav(lines(2000));
    for (let i = 0; i < 70; i++) s = click(s, ((i % 2) + 1) * 500 + i);
    expect(navState(s).back).toHaveLength(MAX_STOPS);
  });
});

describe('headings from the source (§5.6)', () => {
  const doc = [
    '---',
    'title: x',
    '---',
    '# One **bold** `code` [link](a.md "t")',
    '',
    '```',
    '# not a heading',
    '```',
    '',
    'Setext *two*',
    '---',
    '',
    '> ### Quoted',
    '',
    '## Three ##',
  ].join('\n');

  it('ATX and setext, plain text, front matter and code fences skipped', () => {
    const s = st(doc);
    expect(frontMatterEnd(s)).toBe(s.doc.line(3).to);
    expect(sourceHeadings(s).map((h) => [h.level, h.text, h.line])).toEqual([
      [1, 'One bold code link', 4],
      [2, 'Setext two', 10],
      [3, 'Quoted', 13],
      [2, 'Three', 15],
    ]);
  });

  it('next / previous heading, no wrap; quick pick items indented by level', () => {
    const hs = sourceHeadings(st(doc));
    expect(adjacentHeading(hs, 4, 1)?.line).toBe(10);
    expect(adjacentHeading(hs, 15, 1)).toBeNull();
    expect(adjacentHeading(hs, 12, -1)?.line).toBe(10);
    expect(headingAtLine(hs, 12)?.line).toBe(10);
    expect(headingItems(hs).map((i) => i.indent)).toEqual([0, 1, 2, 1]);
    let s = withNav(doc);
    s = run(nextHeading, s);
    expect(cursorLine(s)).toBe(4);
    expect(navState(s).back).toEqual([0]);
  });
});

describe('go to line (§5.6)', () => {
  it('parses line[:col]', () => {
    expect(parseLineCol('120')).toEqual({ line: 120, col: null });
    expect(parseLineCol(':120:5')).toEqual({ line: 120, col: 5 });
    expect(parseLineCol('7,3')).toEqual({ line: 7, col: 3 });
    expect(parseLineCol('abc')).toBeNull();
    expect(parseLineCol('')).toBeNull();
  });

  it('clamps out-of-range lines and columns', () => {
    const s = st('ab\ncdef\ng');
    expect(clampedPosition(s.doc, 2, 3)).toBe(5);
    expect(clampedPosition(s.doc, 99, 1)).toBe(8);
    expect(clampedPosition(s.doc, 0, 99)).toBe(2);
    expect(clampedPosition(s.doc, 2, null)).toBe(3);
  });
});

describe('link under the cursor (§5.6)', () => {
  const at = (marked: string) => linkAt(st(marked), st(marked).selection.main.head);

  it('inline links and images', () => {
    expect(at('see [te¦xt](b.md#sec "T") now')).toMatchObject({ href: 'b.md#sec', image: false });
    expect(at('see [text](<¦a b.md>)')).toMatchObject({ href: 'a b.md' });
    expect(at('![al¦t](img/p.png)')).toMatchObject({ href: 'img/p.png', image: true });
    // An image inside a link: the innermost one.
    expect(at('[![i¦](p.png)](https://x.y)')).toMatchObject({ href: 'p.png', image: true });
    expect(at('[![i](p.png)](https://x.y¦)')).toMatchObject({ href: 'https://x.y' });
  });

  it('reference-style, through the definition', () => {
    const defs = '\n\n[Ref Label]: <https://r.r> "T"\n';
    expect(at(`a [te¦xt][ref  label] b${defs}`)).toMatchObject({ href: 'https://r.r' });
    expect(at(`a [Ref L¦abel] b${defs}`)).toMatchObject({ href: 'https://r.r' });
    expect(at(`a [te¦xt][missing] b${defs}`)).toMatchObject({ href: null, label: 'missing' });
    expect(at(`x${defs.replace('https', 'ht¦tps')}`)).toMatchObject({ href: 'https://r.r' });
  });

  it('autolinks and bare URLs', () => {
    expect(at('<https://¦a.b>')).toMatchObject({ href: 'https://a.b' });
    expect(at('go www.ex¦ample.com now')).toMatchObject({ href: 'http://www.example.com' });
    expect(at('mail <me@ex¦ample.com>')).toMatchObject({ href: 'mailto:me@example.com' });
  });

  it('plain text is no link', () => {
    expect(at('just te¦xt')).toBeNull();
  });

  it('classified with the preview rules', () => {
    expect(classifyLink('#sec', '/d', '/d/f.md')).toEqual({ kind: 'anchor', id: 'sec' });
    expect(classifyLink('o.md#x', '/d', '/d/f.md')).toEqual({
      kind: 'markdown',
      path: '/d/o.md',
      anchor: 'x',
    });
    expect(classifyLink('f.md#x', '/d', '/d/f.md')).toEqual({ kind: 'anchor', id: 'x' });
    expect(classifyLink('https://a.b', '/d', null)).toEqual({
      kind: 'external',
      url: 'https://a.b',
    });
    expect(classifyLink('a.pdf', '/d', null)).toEqual({ kind: 'reveal', path: '/d/a.pdf' });
  });

  it('anchors resolve to the renderer’s heading ids', () => {
    const hs = [{ level: 1, text: 'A b', id: 'a-b', line: 3 }];
    expect(headingById(hs, 'a-b')?.line).toBe(3);
    expect(headingById(hs, 'user-content-a-b')?.line).toBe(3);
    expect(headingById(hs, 'nope')).toBeUndefined();
  });
});
