// @vitest-environment happy-dom
import {
  acceptCompletion,
  completionStatus,
  currentCompletions,
  startCompletion,
} from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settingsCompletions, type Choices, type Font } from './settings-complete';
import { settingsLanguage, type SettingsSchema } from './settings-editor';
import { validate } from './settings-validate';
import { THEMES } from './theme';

const schema = JSON.parse(
  readFileSync(resolve('src-tauri/tests/settings-schema.json'), 'utf8'),
) as SettingsSchema;

const fonts: Font[] = [
  { name: 'Arial', mono: false },
  { name: 'iA Writer Duo S', mono: true },
  { name: 'Menlo', mono: true },
];
vi.mock('@tauri-apps/api/core', () => ({ invoke: () => Promise.resolve(fonts) }));

const choices: Choices = { fonts, language: 'fr-BE' };

/** Completions with the cursor at `|`. */
function at(marked: string) {
  const pos = marked.indexOf('|');
  return settingsCompletions(marked.replace('|', ''), pos, schema, choices);
}

const labels = (marked: string) => at(marked)?.options.map((o) => o.label);

/** The text once `label` is picked, what it selects between `‹ ›`. */
function pick(marked: string, label: string): string {
  const r = at(marked);
  const o = r?.options.find((x) => x.label === label);
  if (!r || !o) throw new Error(`no ${label} for ${marked}`);
  const { insert, select: s } = o;
  const shown = s
    ? `${insert.slice(0, s.from)}‹${insert.slice(s.from, s.to)}›${insert.slice(s.to)}`
    : insert;
  const text = marked.replace('|', '');
  return text.slice(0, r.replace.from) + shown + text.slice(r.replace.to);
}

describe('settings.json: keys', () => {
  it('written with the default, the value selected', () => {
    expect(pick('{ "the|" }', 'theme')).toBe('{ "theme": "‹system›" }');
    expect(pick('{ the| }', 'theme')).toBe('{ "theme": "‹system›" }');
    expect(pick('{ "|', 'editor.softWrap')).toBe('{ "editor.softWrap": ‹true›');
    expect(pick('{ "|" }', 'editor.fontSize')).toBe('{ "editor.fontSize": ‹14› }');
    expect(pick('{ "|" }', 'editor.rulers')).toBe('{ "editor.rulers": [‹›] }');
    expect(pick('{ "|" }', 'cycleViews')).toBe('{ "cycleViews": [‹"rich","preview"›] }');
  });

  it('a comma only when another member follows', () => {
    expect(pick('{\n  "the|"\n  "tabBar": "auto"\n}', 'theme')).toContain('"‹system›",\n');
    expect(pick('{ "|"tabBar": "auto" }', 'theme')).toBe(
      '{ "theme": "‹system›","tabBar": "auto" }',
    );
    expect(pick('{ "the|" // x\n /* y */ "tabBar": "auto" }', 'theme')).toContain('›", // x');
    expect(pick('{ "the|", "tabBar": "auto" }', 'theme')).toContain('‹system›", "tabBar"');
    expect(pick('{ "the|" // "tabBar": "auto"\n}', 'theme')).toContain('›" //');
  });

  it('a value already there is kept', () => {
    expect(pick('{ "the|": "github-dark" }', 'theme')).toBe('{ "theme": "github-dark" }');
  });

  it('grouped by section, those of the file apart', () => {
    const option = (key: string) =>
      at('{ "theme": "system", "|", "editor": { "tabSize": 4 } }')?.options.find(
        (o) => o.label === key,
      );
    expect(option('editor.fontSize')).toMatchObject({
      section: { name: 'Editor' },
      detail: 'number',
      description: 'Editor font size, in px.',
    });
    expect(option('tabBar')).toMatchObject({ section: { name: 'General' } });
    for (const key of ['theme', 'editor.tabSize'])
      expect(option(key)).toMatchObject({ section: { name: 'Already set' } });
    expect(option('$schema')).toBeUndefined();
  });

  it('the rest of the key in a nested object', () => {
    expect(labels('{ "zen": { "|" } }')).toEqual(['columnHint']);
    expect(pick('{ "zen": { "|" } }', 'columnHint')).toBe('{ "zen": { "columnHint": ‹true› } }');
  });
});

describe('settings.json: values', () => {
  it('an enum with its labels, the default marked', () => {
    expect(at('{ "theme": "|" }')?.options.slice(0, 2)).toMatchObject([
      { label: 'system', detail: 'GitHub light or dark, following the OS · default' },
      { label: 'github-light', detail: 'GitHub light' },
    ]);
    expect(labels('{ "editor": { "softWrap": | } }')).toEqual(['true', 'false']);
  });

  it('a closing quote or a whole value replaced, never doubled', () => {
    const dark = (marked: string) => pick(marked, 'github-dark');
    expect(dark('{ "theme": "da|" }')).toBe('{ "theme": "github-dark" }');
    expect(dark('{ "theme": "da|\n}')).toBe('{ "theme": "github-dark"\n}');
    expect(dark('{ "theme": "li|ght", // x\n}')).toBe('{ "theme": "github-dark", // x\n}');
    expect(dark('{ "theme": |"light" }')).toBe('{ "theme": "github-dark" }');
    expect(dark('{ "theme": |"tabBar": "auto" }')).toBe(
      '{ "theme": "github-dark""tabBar": "auto" }',
    );
    expect(dark('{ "theme": "da|, "tabBar": "auto" }')).toBe(
      '{ "theme": "github-dark", "tabBar": "auto" }',
    );
    expect(pick('{ "editor.softWrap": "|" }', 'false')).toBe('{ "editor.softWrap": false }');
    expect(pick('{ "editor.softWrap": t|rue }', 'false')).toBe('{ "editor.softWrap": false }');
  });

  it('a number or a text: its default, while nothing is typed', () => {
    expect(at('{ "editor.fontSize": | }')).toMatchObject({
      implicit: false,
      options: [{ label: '14', detail: '6 to 72 · default' }],
    });
    expect(at('{ "editor.fontSize": 1| }')).toBeNull();
    expect(labels('{ "editor.imagesFolder": "|" }')).toEqual(['images']);
    expect(at('{ "editor.imagesFolder": "im|" }')).toBeNull();
  });

  it('fonts: valid CSS, monospace ones first', () => {
    const line = '{ "editor.fontFamily": "|ui-monospace, \\"Liberation Mono\\", monospace" }';
    expect(at(line)?.options.map((o) => [o.label, o.section])).toEqual([
      ['default', undefined],
      ['Arial', { name: 'Other fonts', rank: 2 }],
      ['iA Writer Duo S', { name: 'Monospace', rank: 1 }],
      ['Menlo', { name: 'Monospace', rank: 1 }],
    ]);
    expect(pick(line, 'Menlo')).toBe('{ "editor.fontFamily": "Menlo, monospace" }');
    expect(pick(line, 'iA Writer Duo S')).toBe(
      `{ "editor.fontFamily": "'iA Writer Duo S', monospace" }`,
    );
    // Not listed (Linux, an error): the default.
    const none = settingsCompletions('{ "editor.fontFamily": ', 23, schema, {
      ...choices,
      fonts: [],
    });
    expect(none?.options).toHaveLength(1);
  });

  it('languages: the system one first, then common ones with their names', () => {
    const options = at('{ "preview.language": "|" }')?.options ?? [];
    expect(options[0]).toMatchObject({
      insert: '"fr-BE"',
      detail: 'French (Belgium) · system language',
    });
    expect(options.find((o) => o.displayLabel === 'de-CH')?.detail).toBe('German (Switzerland)');
    expect(options.find((o) => o.displayLabel === 'en')?.detail).toBe('English · default');
    // Every tag has a name.
    for (const o of options) expect(o.detail).not.toBe(o.displayLabel);
  });

  it('cycleViews: the views not listed yet', () => {
    expect(labels('{ "cycleViews": ["rich", "|"] }')).toEqual(['editor', 'split', 'preview']);
    expect(labels('{ "cycleViews": [|, "split"] }')).toEqual(['editor', 'rich', 'preview']);
    expect(pick('{ "cycleViews": ["rich", | "split"] }', 'editor')).toContain('"editor",  "split"');
    expect(pick('{ "cycleViews": [|] }', 'rich, preview')).toBe(
      '{ "cycleViews": ["rich", "preview"] }',
    );
    expect(at('{ "editor.rulers": [|] }')).toBeNull();
  });

  it('nothing in a comment, after a value, for an unknown key, outside the object', () => {
    for (const text of [
      '{ // "the|\n}',
      '{ /* "|" */ }',
      '{ // "theme": "|"\n}',
      '{ "theme": "system"| }',
      '{ "theme": "system" | }',
      '{ "theme" |',
      '{ "nope": "|" }',
      '"|',
      '{ } |',
    ])
      expect(at(text), text).toBeNull();
    // `//` in a string isn't a comment.
    expect(labels('{ "$schema": "https://x", "zen": { "|" } }')).toEqual(['columnHint']);
  });
});

describe('settings.json: with the keyboard', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  let view: EditorView;
  afterEach(() => view.destroy());

  function open(marked: string): void {
    view = new EditorView({
      state: EditorState.create({
        doc: marked.replace('|', ''),
        selection: { anchor: marked.indexOf('|') },
        extensions: settingsLanguage(schema, () => undefined),
      }),
      parent: document.body,
    });
  }
  const wait = () => vi.advanceTimersByTimeAsync(300);
  async function type(text: string): Promise<void> {
    for (const c of text) {
      view.dispatch(view.state.replaceSelection(c), { userEvent: 'input.type' });
      await wait();
    }
  }
  async function enter(): Promise<void> {
    expect(acceptCompletion(view)).toBe(true);
    await wait();
  }
  const text = () => view.state.doc.toString();
  const shown = () => currentCompletions(view.state).map((o) => o.label);

  it.each([
    ['theme', '"theme": "system"'],
    ['defaultView', '"defaultView": "rich"'],
    ['softWrap', '"editor.softWrap": true'],
    ['fontSize', '"editor.fontSize": 14'],
    ['imagesFolder', '"editor.imagesFolder": "images"'],
    ['cycleViews', '"cycleViews": ["rich", "preview"]'],
  ])('%s, Enter twice: the default, valid', async (typed, member) => {
    open('{\n  |\n}\n');
    await type(`"${typed}`);
    await enter();
    await enter();
    expect(text()).toBe(`{\n  ${member}\n}\n`);
    expect(validate(text(), schema)).toEqual([]);
    expect(completionStatus(view.state)).toBeNull();
    expect(view.state.selection.main.empty).toBe(true);
  });

  it('a key, then another choice typed over the default', async () => {
    open('{\n  |\n  "tabBar": "auto"\n}\n');
    await type('"theme');
    await enter();
    expect(shown()).toHaveLength(THEMES.length);
    await type('github-d');
    expect(shown()).toEqual(['github-dark']);
    await enter();
    expect(text()).toBe('{\n  "theme": "github-dark",\n  "tabBar": "auto"\n}\n');
  });

  it('a number typed over the default: no suggestion in the way', async () => {
    open('{ | }');
    await type('"fontSize');
    await enter();
    expect(shown()).toEqual(['14']);
    await type('1');
    expect(completionStatus(view.state)).toBeNull();
    await type('6');
    expect(text()).toBe('{ "editor.fontSize": 16 }');
  });

  it('fonts: the default, monospace, the others', async () => {
    open('{ "editor.fontFamily": "|" }');
    startCompletion(view);
    await wait();
    expect(shown()).toEqual(['default', 'iA Writer Duo S', 'Menlo', 'Arial']);
    await type('men');
    await enter();
    expect(text()).toBe('{ "editor.fontFamily": "Menlo, monospace" }');
  });

  it('a language found by its name', async () => {
    open('{ "preview.language": "|" }');
    await type('germ');
    await enter();
    expect(text()).toBe('{ "preview.language": "de" }');
  });

  it('keys by section, then the best match first', async () => {
    open('{ "theme": "system", | }');
    startCompletion(view);
    await wait();
    expect(shown().slice(0, 2)).toEqual(['defaultView', 'cycleViews']);
    expect(shown().at(-1)).toBe('theme');
    await type('"editor.tab');
    expect(shown()[0]).toBe('editor.tabSize');
  });

  it('Enter after a comma stays a new line', async () => {
    open('{ "theme": "system"| }');
    await type(',');
    expect(completionStatus(view.state)).toBeNull();
  });
});
