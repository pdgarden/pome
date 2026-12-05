import type { EditorState, StateCommand, Transaction } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  insertLink,
  isUrl,
  setHeading,
  stepHeading,
  toggleBlockquote,
  toggleInline,
  toggleList,
  toggleTask,
} from './md-format';
import { show, st } from './test-state';

function run(cmd: StateCommand, state: EditorState): EditorState {
  let next = state;
  cmd({ state, dispatch: (tr: Transaction) => (next = tr.state) });
  return next;
}
const go = (cmd: StateCommand, s: string): string => show(run(cmd, st(s)));
const bold = toggleInline('bold');
const italic = toggleInline('italic');
const code = toggleInline('code');
const strike = toggleInline('strike');

describe('inline toggles (§5.3)', () => {
  it('wrap selections, all of them', () => {
    expect(go(bold, '«a» and «b»')).toBe('**«a»** and **«b»**');
    expect(go(italic, '«a» b')).toBe('_«a»_ b');
    expect(go(code, '«a» b')).toBe('`«a»` b');
    expect(go(strike, '«a» b')).toBe('~~«a»~~ b');
  });

  it('an empty cursor applies to its word, or inserts a pair', () => {
    expect(go(bold, 'one tw¦o three')).toBe('one **tw¦o** three');
    expect(go(bold, 'one ¦ two')).toBe('one **¦** two');
    expect(go(italic, '¦')).toBe('_¦_');
  });

  it('toggles off around or inside the selection, any variant', () => {
    expect(go(bold, 'a **«b»** c')).toBe('a «b» c');
    expect(go(bold, 'a «**b**» c')).toBe('a «b» c');
    expect(go(bold, 'a __b¦c__ d')).toBe('a b¦c d');
    expect(go(italic, 'a *b¦* c')).toBe('a b¦ c');
    expect(go(italic, 'a _«b»_ c')).toBe('a «b» c');
    expect(go(code, 'a `b¦` c')).toBe('a b¦ c');
    expect(go(strike, 'a ~~«b»~~ c')).toBe('a «b» c');
    // An empty pair goes away.
    expect(go(bold, 'a **¦** b')).toBe('a ¦ b');
  });

  it('bold and italic are told apart', () => {
    expect(go(italic, 'a **«b»** c')).toBe('a **_«b»_** c');
    expect(go(bold, 'a *«b»* c')).toBe('a ***«b»*** c');
  });

  it('several selections toggle off each', () => {
    expect(go(bold, '**«a»** **«b»**')).toBe('«a» «b»');
  });

  it('italic inside a word uses `*`; code with backticks uses a longer fence', () => {
    expect(go(italic, 'foo«bar»')).toBe('foo*«bar»*');
    expect(go(code, '«a`b»')).toBe('`` «a`b» ``');
  });
});

describe('link (Mod+K)', () => {
  const link = (s: string, url: string | null): string => {
    const state = st(s);
    return show(state.update(insertLink(state, url)).state);
  };
  it('cursor in the URL, or after a clipboard URL', () => {
    expect(link('see «docs» now', null)).toBe('see [docs](¦) now');
    expect(link('see «docs» now', 'https://x.y')).toBe('see [docs](https://x.y)¦ now');
    expect(link('wo¦rd', null)).toBe('[word](¦)');
    expect(link('a ¦ b', null)).toBe('a [¦]() b');
    expect(link('«a» «b»', 'https://u')).toBe('[a](https://u)¦ [b](https://u)¦');
  });

  it('URL detection', () => {
    expect(isUrl('https://example.com/a?b=c')).toBe(true);
    expect(isUrl(' http://x ')).toBe(true);
    expect(isUrl('mailto:a@b.c')).toBe(true);
    expect(isUrl('example.com')).toBe(false);
    expect(isUrl('https://a b')).toBe(false);
    expect(isUrl('https://a\nhttps://b')).toBe(false);
    expect(isUrl('javascript:alert(1)')).toBe(false);
  });
});

describe('headings (§5.3)', () => {
  it('set level, 0 = paragraph', () => {
    expect(go(setHeading(2), 'ti¦tle')).toBe('## ti¦tle');
    expect(go(setHeading(3), '# ti¦tle')).toBe('### ti¦tle');
    expect(go(setHeading(0), '## ti¦tle')).toBe('ti¦tle');
    expect(go(setHeading(1), '«a\nb»')).toBe('«# a\n# b»');
  });

  it('step up / down', () => {
    expect(go(stepHeading(1), 'a¦')).toBe('# a¦');
    expect(go(stepHeading(1), '## a¦')).toBe('### a¦');
    expect(go(stepHeading(1), '###### a¦')).toBe('###### a¦');
    expect(go(stepHeading(-1), '# a¦')).toBe('a¦');
  });

  it('setext headings become ATX', () => {
    expect(go(setHeading(3), 'Ti¦tle\n=====\n\ntext')).toBe('### Ti¦tle\n\ntext');
    expect(go(stepHeading(1), 'Ti¦tle\n---')).toBe('### Ti¦tle');
    expect(go(setHeading(0), 'Ti¦tle\n===')).toBe('Ti¦tle');
  });

  it('inside quotes and list items, keeping the prefix', () => {
    expect(go(setHeading(2), '> ti¦tle')).toBe('> ## ti¦tle');
  });

  it('code lines are left alone', () => {
    expect(go(setHeading(1), '```\nco¦de\n```')).toBe('```\nco¦de\n```');
  });
});

describe('task checkbox', () => {
  it('toggles, adds a box to list items, makes other lines tasks', () => {
    expect(go(toggleTask, '- [ ] a¦')).toBe('- [x] a¦');
    expect(go(toggleTask, '- [X] a¦')).toBe('- [ ] a¦');
    expect(go(toggleTask, '- a¦')).toBe('- [ ] a¦');
    expect(go(toggleTask, '1. a¦')).toBe('1. [ ] a¦');
    expect(go(toggleTask, 'a¦')).toBe('- [ ] a¦');
    expect(go(toggleTask, '«- [ ] a\n- [x] b»')).toBe('«- [x] a\n- [ ] b»');
  });
});

describe('blockquote / lists on lines (palette)', () => {
  it('blockquote toggles', () => {
    expect(go(toggleBlockquote, '«a\n\nb»')).toBe('«> a\n>\n> b»');
    expect(go(toggleBlockquote, '«> a\n>\n> b»')).toBe('«a\n\nb»');
  });

  it('bullet list toggles, converting numbers', () => {
    expect(go(toggleList('bullet'), '«a\nb»')).toBe('«- a\n- b»');
    expect(go(toggleList('bullet'), '«- a\n- b»')).toBe('«a\nb»');
    expect(go(toggleList('bullet'), '«1. a\nb»')).toBe('«- a\n- b»');
  });

  it('numbered list toggles', () => {
    expect(go(toggleList('ordered'), '«a\nb\nc»')).toBe('«1. a\n2. b\n3. c»');
    expect(go(toggleList('ordered'), '«- a\n- b»')).toBe('«1. a\n2. b»');
    expect(go(toggleList('ordered'), '«1. a\n2. b»')).toBe('«a\nb»');
  });
});
