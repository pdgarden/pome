import { history, redo, undo } from '@codemirror/commands';
import { EditorSelection, EditorState, type Transaction } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { markdownSupport } from './editor';
import {
  filterItems,
  insertExcluded,
  insertTransactions,
  ITEMS,
  pickerOptions,
  type PickerItem,
  sizedTable,
} from './insert-picker';
import { insertPicker, insertSession, slashMenu, startInsertSession } from './insert-trigger';
import { parsed, show } from './test-state';

/** A state with the cursor at `¦` (or the end), markdown + front matter, picker on `trigger`. */
function make(marked: string, trigger = ';;', slash = false): EditorState {
  const at = marked.indexOf('¦');
  const doc = marked.replace('¦', '');
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(at < 0 ? doc.length : at),
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      markdownSupport(),
      history(),
      insertPicker(trigger),
      slash ? slashMenu.of(true) : [],
    ],
  });
  return parsed(state);
}

/** Rich with the slash menu on (RICH_SPEC §7). */
const rich = (marked: string): EditorState => make(marked, ';;', true);

/** Types `text` one character at a time, as the keyboard does. */
function type(state: EditorState, text: string): EditorState {
  for (const ch of text) {
    const head = state.selection.main.head;
    const tr = state.update({
      changes: { from: head, insert: ch },
      selection: { anchor: head + ch.length },
      userEvent: 'input.type',
    });
    state = parsed(tr.state);
  }
  return state;
}

const item = (id: string): PickerItem => {
  const it = ITEMS.find((i) => i.id === id);
  if (!it) throw new Error(id);
  return it;
};

function accept(state: EditorState, id: string): EditorState {
  const trs = insertTransactions(state, item(id));
  return (trs[trs.length - 1] as Transaction).state;
}

const run = (state: EditorState, cmd: typeof undo): EditorState => {
  let out = state;
  cmd({ state, dispatch: (tr) => (out = tr.state) });
  return out;
};

/** Whether typing the trigger at `¦` opens a session the source answers. */
function opens(marked: string, trigger = ';;'): boolean {
  const s = type(make(marked, trigger), trigger);
  const session = insertSession(s);
  return !!session && !insertExcluded(s, session.from);
}

describe('insert picker trigger (§5.3)', () => {
  it('opens in a paragraph, list item and heading', () => {
    expect(opens('Some text ¦')).toBe(true);
    expect(opens('¦')).toBe(true);
    expect(opens('- item ¦')).toBe(true);
    expect(opens('## Title ¦')).toBe(true);
    expect(opens('> quoted ¦')).toBe(true);
  });

  it('stays plain text in code, math, HTML, front matter and URLs', () => {
    expect(opens('a `co¦de` b')).toBe(false);
    expect(opens('```js\nfor (¦\n```\n')).toBe(false);
    expect(opens('```¦\n```\n')).toBe(false);
    expect(opens('para\n\n    indented ¦\n')).toBe(false);
    expect(opens('a $x ¦ y$ b')).toBe(false);
    expect(opens('$$\nx ¦\n$$\n')).toBe(false);
    expect(opens('---\ntitle: a¦\n---\n\nbody')).toBe(false);
    expect(opens('<div>\nhtml ¦\n</div>\n')).toBe(false);
    expect(opens('[a](http://x.org/¦)')).toBe(false);
    expect(opens('[a](http://x.org/¦')).toBe(false);
    expect(opens('see https://x.org/a¦ now')).toBe(false);
  });

  it('a lone dollar (a price) is not math', () => {
    expect(opens('costs $5 ¦')).toBe(true);
    expect(opens('`$` then ¦ and $')).toBe(true);
  });

  it('not on paste, undo or with several cursors', () => {
    const pasted = make('a ').update({
      changes: { from: 2, insert: ';;' },
      selection: { anchor: 4 },
      userEvent: 'input.paste',
    }).state;
    expect(insertSession(pasted)).toBeNull();
    let s = make('a ');
    s = s.update({
      selection: EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(2)]),
    }).state;
    s = s.update(
      s.changeByRange((r) => ({
        changes: { from: r.head, insert: ';' },
        range: EditorSelection.cursor(r.head + 1),
      })),
      { userEvent: 'input.type' },
    ).state;
    s = s.update(
      s.changeByRange((r) => ({
        changes: { from: r.head, insert: ';' },
        range: EditorSelection.cursor(r.head + 1),
      })),
      { userEvent: 'input.type' },
    ).state;
    expect(insertSession(s)).toBeNull();
    // Undo then redo of a typed `;;` doesn't reopen it.
    s = type(make('a '), ';;x ');
    s = run(run(s, undo), redo);
    expect(insertSession(s)).toBeNull();
  });

  it('the filter follows the trigger; a space or leaving ends the session', () => {
    let s = type(make('a '), ';;tab');
    expect(insertSession(s)).toMatchObject({ from: 2, len: 2 });
    s = type(s, ' ');
    expect(insertSession(s)).toBeNull();
    s = type(make('a '), ';;');
    s = s.update({ selection: { anchor: 0 } }).state;
    expect(insertSession(s)).toBeNull();
  });

  it('another trigger, or none', () => {
    expect(opens('a ¦', '//')).toBe(true);
    expect(opens('see https:¦', '//')).toBe(false);
    expect(insertSession(type(make('a '), ';;'))).not.toBeNull();
    expect(insertSession(type(make('a ', ''), ';;'))).toBeNull();
  });
});

describe('insert picker list', () => {
  it('lists every item on an empty filter, in order', () => {
    expect(filterItems('').map((r) => r.item.id)).toEqual(ITEMS.map((i) => i.id));
  });

  it('filters fuzzily, best first', () => {
    expect(filterItems('tab')[0]?.item.id).toBe('table');
    expect(filterItems('code')[0]?.item.id).toBe('code');
    expect(filterItems('h2')[0]?.item.id).toBe('h2');
    expect(filterItems('warn')[0]?.item.id).toBe('alert-warning');
    expect(filterItems('ol')[0]?.item.id).toBe('numbered');
    expect(filterItems('xyz')).toEqual([]);
  });
});

describe('insert picker snippets', () => {
  it('table: formatted 3 × 2, first header cell selected, one undo restores', () => {
    let s = type(make('Text '), ';;tab');
    s = accept(s, 'table');
    expect(show(s)).toBe(
      'Text\n\n| «Column 1» | Column 2 | Column 3 |\n| -------- | -------- | -------- |\n|          |          |          |\n|          |          |          |',
    );
    expect(insertSession(s)).toBeNull();
    s = run(s, undo);
    expect(show(s)).toBe('Text ¦');
  });

  it('table with a typed size: 4x2 → 4 columns × 2 rows, first header cell selected', () => {
    const rows = filterItems('4x2');
    expect(rows[0]?.item.label).toBe('Table 4 × 2');
    expect(filterItems('t2×1')[0]?.item.label).toBe('Table 2 × 1');
    expect(filterItems('table3*5')[0]?.item.label).toBe('Table 3 × 5');
    expect(filterItems('0x2')).toEqual([]);
    expect(filterItems('21x2')).toEqual([]);
    expect(sizedTable('4x51')).toBeNull();
    let s = type(make('Text '), ';;4x2');
    const sized = sizedTable('4x2');
    if (!sized) throw new Error('no item');
    s = (insertTransactions(s, sized).at(-1) as Transaction).state;
    expect(show(s)).toBe(
      'Text\n\n| «Column 1» | Column 2 | Column 3 | Column 4 |\n| -------- | -------- | -------- | -------- |\n|          |          |          |          |\n|          |          |          |          |',
    );
    expect(show(run(s, undo))).toBe('Text ¦');
  });

  it('one undo step even when the trigger was typed after other text', () => {
    let s = make('');
    s = type(s, 'Hello ;;co');
    s = accept(s, 'code');
    expect(show(s)).toBe('Hello\n\n```¦\n\n```');
    expect(show(run(s, undo))).toBe('Hello ¦');
    expect(show(run(run(s, undo), undo))).toBe('¦');
  });

  it('code block: cursor in the language slot, Tab-able body', () => {
    const s = accept(type(make(''), ';;'), 'code');
    expect(show(s)).toBe('```¦\n\n```');
  });

  it('link and image: fields selected in turn', () => {
    expect(show(accept(type(make('See '), ';;'), 'link'))).toBe('See [«text»](url)');
    expect(show(accept(type(make(''), ';;'), 'image'))).toBe('![«alt text»](path)');
  });

  it('block snippets get their own lines and blank lines around', () => {
    expect(show(accept(type(make('before ¦ after'), ';;'), 'quote'))).toBe(
      'before\n\n> ¦\n\nafter',
    );
    expect(show(accept(type(make('para\n¦\nnext'), ';;'), 'hr'))).toBe('para\n\n---\n\n¦\n\nnext');
    expect(show(accept(type(make('para\n\n¦'), ';;'), 'h2'))).toBe('para\n\n## ¦');
    expect(show(accept(type(make(''), ';;'), 'alert-tip'))).toBe('> [!TIP]\n> ¦');
    expect(show(accept(type(make(''), ';;'), 'math'))).toBe('$$\n¦\n$$');
    expect(show(accept(type(make(''), ';;'), 'details'))).toBe(
      '<details>\n<summary>«Summary»</summary>\n\n\n\n</details>',
    );
  });

  it('a list item after a list line stays in the list', () => {
    expect(show(accept(type(make('- [ ] one\n'), ';;ta'), 'task'))).toBe('- [ ] one\n- [ ] ¦');
    expect(show(accept(type(make('para\n'), ';;'), 'bullet'))).toBe('para\n\n- ¦');
  });

  it('footnote: next number, definition at the end', () => {
    let s = accept(type(make('A claim¦ here.\n'), ';;'), 'footnote');
    expect(show(s)).toBe('A claim[^1] here.\n\n[^1]: ¦\n');
    s = make('One[^1] two¦.\n\n[^1]: first\n');
    s = accept(type(s, ';;fo'), 'footnote');
    expect(show(s)).toBe('One[^1] two[^2].\n\n[^1]: first\n[^2]: ¦\n');
    expect(show(run(s, undo))).toBe('One[^1] two¦.\n\n[^1]: first\n');
  });

  it('from the palette: at the cursor, the filter replaced', () => {
    let s = make('a ');
    s = s.update({ effects: startInsertSession.of({ from: 2, len: 0, depth: null }) }).state;
    s = type(s, 'h1');
    expect(insertSession(s)).toMatchObject({ from: 2, len: 0 });
    s = accept(s, 'h1');
    expect(show(s)).toBe('a\n\n# ¦');
  });
});

describe('slash menu (RICH_SPEC §7)', () => {
  const slashOpens = (marked: string, state = rich(marked)): boolean => {
    const s = type(state, '/');
    const session = insertSession(s);
    return !!session && !insertExcluded(s, session.from);
  };

  it('opens at the start of an empty line, list item or quote line', () => {
    expect(slashOpens('¦')).toBe(true);
    expect(slashOpens('para\n\n¦')).toBe(true);
    expect(slashOpens('- ¦')).toBe(true);
    expect(slashOpens('  1. ¦')).toBe(true);
    expect(slashOpens('- [ ] ¦')).toBe(true);
    expect(slashOpens('> ¦')).toBe(true);
    expect(slashOpens('> - ¦')).toBe(true);
  });

  it('stays text mid-line, before text, in code, with several cursors, in the Editor, off', () => {
    expect(slashOpens('see ¦')).toBe(false);
    expect(slashOpens('- item ¦')).toBe(false);
    expect(slashOpens('¦usr')).toBe(false);
    expect(slashOpens('```\n¦\n```')).toBe(false);
    const multi = rich('\n').update({
      selection: EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(1)]),
    }).state;
    const typed = multi.update(
      multi.changeByRange((r) => ({
        changes: { from: r.head, insert: '/' },
        range: EditorSelection.cursor(r.head + 1),
      })),
      { userEvent: 'input.type' },
    ).state;
    expect(typed.doc.toString()).toBe('/\n/');
    expect(insertSession(typed)).toBeNull();
    // The Editor (no `slashMenu`), `rich.slashMenu: false`: a plain `/`.
    expect(slashOpens('¦', make(''))).toBe(false);
  });

  it('/usr/bin at a line start stays text; a space or Esc-like end leaves it', () => {
    let s = type(rich(''), '/usr');
    expect(insertSession(s)).not.toBeNull();
    expect(filterItems('usr')).toEqual([]);
    s = type(s, '/bin');
    expect(show(s)).toBe('/usr/bin¦');
    expect(insertSession(type(rich(''), '/ '))).toBeNull();
  });

  it('/tab inserts a table, one undo restores the line', () => {
    let s = type(rich('Intro\n\n'), '/tab');
    expect(insertSession(s)).toMatchObject({ from: 7, len: 1 });
    s = accept(s, 'table');
    expect(show(s)).toBe(
      'Intro\n\n| «Column 1» | Column 2 | Column 3 |\n| -------- | -------- | -------- |\n|          |          |          |\n|          |          |          |',
    );
    expect(show(run(s, undo))).toBe('Intro\n\n¦');
    expect(show(run(run(s, undo), redo))).toContain('| Column 2 |');
  });

  it('an empty list item or quote line turns into the block', () => {
    expect(show(accept(type(rich('- a\n- ¦'), '/h2'), 'h2'))).toBe('- a\n\n## ¦');
    expect(show(accept(type(rich('> ¦'), '/co'), 'code'))).toBe('```¦\n\n```');
    expect(show(accept(type(rich('- a\n- ¦'), '/todo'), 'task'))).toBe('- a\n- [ ] ¦');
    expect(show(accept(type(rich('> ¦'), '/bul'), 'bullet'))).toBe('> - ¦');
    expect(show(accept(type(rich('- a\n  - ¦'), '/num'), 'numbered'))).toBe('- a\n  1. ¦');
    // The `;;` trigger in an empty item too.
    expect(show(accept(type(make('- ¦'), ';;'), 'quote'))).toBe('> ¦');
  });

  it('Notion aliases find their item first', () => {
    const first = (q: string): string | undefined => filterItems(q)[0]?.item.id;
    expect(first('h1')).toBe('h1');
    expect(first('h3')).toBe('h3');
    expect(first('todo')).toBe('task');
    expect(first('quote')).toBe('quote');
    expect(first('code')).toBe('code');
    expect(first('math')).toBe('math');
    expect(first('table')).toBe('table');
    expect(first('callout')).toBe('alert-note');
    expect(first('note')).toBe('alert-note');
    expect(first('divider')).toBe('hr');
    expect(first('toggle')).toBe('details');
  });
});

describe('picker rows (gate G4, Compact)', () => {
  it('every row has a glyph and its markdown pill; alerts carry their tone', () => {
    const rows = pickerOptions('');
    expect(rows).toHaveLength(ITEMS.length);
    for (const r of rows) {
      expect(r.insertGlyph).toMatch(/^(?:<svg [^>]*aria-hidden="true">.*<\/svg>|H[1-3]|∑|¹|1\.)$/);
      expect(r.insertIcon).not.toBe('');
      expect(r.detail).toBeUndefined();
    }
    expect(rows.filter((r) => r.insertTone).map((r) => r.insertTone)).toEqual([
      'note',
      'tip',
      'important',
      'warning',
      'caution',
    ]);
    expect(pickerOptions('4x3')[0]).toMatchObject({ label: 'Table 4 × 3', insertIcon: '|-|' });
  });
});
