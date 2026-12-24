/**
 * Emoji popup (EDITOR_SPEC §5.3): trigger contexts (preceding character,
 * excluded syntax, multi-cursor, paste), ranking, rows, accept / close.
 */
import {
  autocompletion,
  CompletionContext,
  completionStatus,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { EditorSelection, EditorState } from '@codemirror/state';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emojiTriggerAt } from './completion';
import { markdownSupport } from './editor';
import { parsed } from './test-state';

const TABLE: [string, string][] = [
  ['smile', '😄'],
  ['smiley', '😃'],
  ['tada', '🎉'],
  ['+1', '👍'],
  ['thumbsup', '👍'],
  ['sweat_smile', '😅'],
  ['heart', '❤️'],
  ['broken_heart', '💔'],
];
const invoke = vi.fn((cmd: string) =>
  cmd === 'emoji_list' ? Promise.resolve(TABLE) : Promise.reject(new Error(cmd)),
);
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const { completeEmoji, emojiOptions, rankEmoji, MAX_ROWS } = await import('./emoji-complete');

/** Markdown state, cursor at `¦` (or the end); several `¦` = several cursors. */
function make(marked: string): EditorState {
  const parts = marked.split('¦');
  const doc = parts.join('');
  const cursors: number[] = [];
  let at = 0;
  for (const p of parts.slice(0, -1)) cursors.push((at += p.length));
  const state = EditorState.create({
    doc,
    selection: cursors.length
      ? EditorSelection.create(cursors.map((c) => EditorSelection.cursor(c)))
      : EditorSelection.cursor(doc.length),
    extensions: [EditorState.allowMultipleSelections.of(true), markdownSupport()],
  });
  return parsed(state);
}

/** What the source answers at the cursor: the labels, or `null`. */
async function popup(marked: string): Promise<string[] | null> {
  const state = make(marked);
  const pos = state.selection.main.head;
  const t = emojiTriggerAt(state, pos);
  if (!t) return null;
  const r: CompletionResult | null = await completeEmoji(
    new CompletionContext(state, pos, false),
    t.from,
    t.query,
  );
  return r ? r.options.map((o) => o.label) : null;
}

beforeEach(() => {
  invoke.mockClear();
});

describe('emoji trigger (§5.3)', () => {
  it('opens after `:` and 2+ shortcode characters', async () => {
    expect(await popup(':tad')).toEqual([':tada:']);
    expect(await popup('Party :tad')).toEqual([':tada:']);
    expect(await popup('(:tad')).toEqual([':tada:']);
    expect(await popup('- item :+1')).toEqual([':+1:']);
    expect(await popup('## Title :sm¦ end')).toEqual([':smile:', ':smiley:', ':sweat_smile:']);
    expect(await popup(':t')).toBeNull();
    expect(await popup(':')).toBeNull();
  });

  it('stays quiet after a letter or digit: URLs, times, words', async () => {
    expect(await popup('http://x')).toBeNull();
    expect(await popup('see http:sm')).toBeNull();
    expect(await popup('at 12:30')).toBeNull();
    expect(await popup('a:bc')).toBeNull();
    expect(await popup('é:sm')).toBeNull();
  });

  it('stays quiet in code, math, HTML, front matter, link destinations and URLs', async () => {
    expect(await popup('`:tad¦`')).toBeNull();
    expect(await popup('```\n:tad\n```')).toBeNull();
    expect(await popup('    :tad')).toBeNull();
    expect(await popup('$x :tad¦ y$')).toBeNull();
    expect(await popup('<div>\n:tad\n</div>')).toBeNull();
    expect(await popup('---\ntitle: :tad¦\n---\n\nText')).toBeNull();
    expect(await popup('[a](:tad')).toBeNull();
    expect(await popup('www.example.com/:tad')).toBeNull();
  });

  it('a single cursor only', async () => {
    expect(await popup(':tad¦ and :tad¦')).toBeNull();
  });

  it('closes on a space, the closing `:` or no match', async () => {
    expect(await popup(':tada ')).toBeNull();
    expect(await popup(':tada:')).toBeNull();
    expect(await popup(':zzzz')).toBeNull();
  });

  it('fetches the table once', async () => {
    await popup(':ta');
    await popup(':sm');
    expect(invoke.mock.calls.filter(([c]) => c === 'emoji_list').length).toBeLessThanOrEqual(1);
  });

  it('typing opens completion, pasting and undoing never do', () => {
    const base = EditorState.create({
      doc: 'x ',
      selection: { anchor: 2 },
      extensions: [markdownSupport(), autocompletion({ override: [() => null] })],
    });
    const typed = base.update({
      changes: { from: 2, insert: 'a' },
      selection: { anchor: 3 },
      userEvent: 'input.type',
    }).state;
    expect(completionStatus(typed)).toBe('pending');
    for (const userEvent of ['input.paste', 'undo']) {
      const s = base.update({
        changes: { from: 2, insert: ':tada' },
        selection: { anchor: 7 },
        userEvent,
      }).state;
      expect(completionStatus(s)).toBeNull();
    }
  });
});

describe('emoji ranking and rows', () => {
  it('prefix matches first, then containing; shorter first', () => {
    expect(rankEmoji(TABLE, 'heart').map(([n]) => n)).toEqual(['heart', 'broken_heart']);
    expect(rankEmoji(TABLE, 'smile').map(([n]) => n)).toEqual(['smile', 'smiley', 'sweat_smile']);
  });

  it('at most MAX_ROWS rows', () => {
    const many = Array.from({ length: 200 }, (_, i): [string, string] => [`aa${i}`, '🙂']);
    expect(rankEmoji(many, 'aa')).toHaveLength(MAX_ROWS);
  });

  it('rows: the shortcode as label (what is written), the emoji as glyph, the match', () => {
    const [row] = emojiOptions(TABLE, 'ad');
    expect(row).toMatchObject({ label: ':tada:', emojiGlyph: '🎉', matched: [2, 4] });
    expect(row?.apply).toBeUndefined();
  });
});
