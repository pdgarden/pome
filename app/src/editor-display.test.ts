import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  DEFAULT_DISPLAY,
  displayExtensions,
  hangingIndent,
  whitespaceRanges,
  wraps,
  type EditorDisplay,
  type WhitespaceMode,
} from './editor-display';

describe('hangingIndent', () => {
  it('list items: under the text after the marker', () => {
    expect(hangingIndent('- item', 2)).toBe(2);
    expect(hangingIndent('* item', 2)).toBe(2);
    expect(hangingIndent('1. item', 2)).toBe(3);
    expect(hangingIndent('10) item', 2)).toBe(4);
    expect(hangingIndent('- [ ] task', 2)).toBe(6);
    expect(hangingIndent('- [x]   task', 2)).toBe(8);
    expect(hangingIndent('  - nested', 2)).toBe(4);
    expect(hangingIndent('    1.  nested', 2)).toBe(8);
  });

  it('quotes, indented lines, plain text', () => {
    expect(hangingIndent('> quote', 2)).toBe(2);
    expect(hangingIndent('> > - deep', 2)).toBe(6);
    expect(hangingIndent('   continued', 2)).toBe(3);
    expect(hangingIndent('plain text', 2)).toBe(0);
    expect(hangingIndent('-not a list', 2)).toBe(0);
    expect(hangingIndent('', 2)).toBe(0);
    // A marker alone: nothing to wrap.
    expect(hangingIndent('- ', 2)).toBe(0);
  });

  it('tabs: rounded down to a tab stop', () => {
    expect(hangingIndent('\t- item', 4)).toBe(4);
    expect(hangingIndent('\t\titem', 4)).toBe(8);
  });
});

describe('whitespaceRanges', () => {
  const show = (text: string, mode: WhitespaceMode): string[] =>
    whitespaceRanges(text, mode).map((r) => `${r.tab ? 'T' : 'S'}${r.from}-${r.to}`);

  it('none', () => {
    expect(show('  a  b  ', 'none')).toEqual([]);
  });

  it('trailing: only after the last character (hard breaks)', () => {
    expect(show('text  ', 'trailing')).toEqual(['S4-6']);
    expect(show('  a b', 'trailing')).toEqual([]);
    expect(show('a\t ', 'trailing')).toEqual(['T1-2', 'S2-3']);
    expect(show('   ', 'trailing')).toEqual(['S0-3']);
  });

  it('boundary: all but single spaces between words', () => {
    expect(show('  a b  c ', 'boundary')).toEqual(['S0-2', 'S5-7', 'S8-9']);
    expect(show('a\tb', 'boundary')).toEqual(['T1-2']);
  });

  it('all: every run, each tab alone', () => {
    expect(show(' a b\t\t', 'all')).toEqual(['S0-1', 'S2-3', 'T4-5', 'T5-6']);
  });
});

describe('Zen wrap (§4.1)', () => {
  const wrapping = (d: EditorDisplay): boolean =>
    EditorState.create({ extensions: displayExtensions(d) })
      .facet(EditorView.contentAttributes)
      .some((a) => {
        const attrs = typeof a === 'function' ? null : a;
        return attrs?.class?.split(' ').includes('cm-lineWrapping') === true;
      });
  const off = { ...DEFAULT_DISPLAY, softWrap: false };

  it('soft wrap off → wrapping in Zen → no wrap again on exit', () => {
    expect(wrapping(off)).toBe(false);
    expect(wraps(off)).toBe(false);
    const zen = { ...off, zen: true };
    expect(wrapping(zen)).toBe(true);
    expect(wraps(zen)).toBe(true);
    // The setting is untouched: leaving Zen restores no wrap.
    expect(zen.softWrap).toBe(false);
    expect(wrapping({ ...zen, zen: false })).toBe(false);
  });

  it('soft wrap on stays on in and out of Zen', () => {
    expect(wrapping(DEFAULT_DISPLAY)).toBe(true);
    expect(wrapping({ ...DEFAULT_DISPLAY, zen: true })).toBe(true);
  });
});
