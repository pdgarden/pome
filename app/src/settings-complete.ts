/**
 * Completion in `settings.json` (EDITOR_SPEC §11), from the settings' JSON
 * schema, part of its lazy language (`settings-editor.ts`). A key is inserted
 * with its default value, which is left selected with its choices open.
 */
import {
  pickedCompletion,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import { invoke } from '@tauri-apps/api/core';
import { describe } from './config-lint';
import type { SchemaProperty, SettingsSchema } from './settings-editor';

/** An installed font family (`list_fonts` in `fonts.rs`). */
export interface Font {
  name: string;
  /** Monospace or "duospace": tables and lists line up. */
  mono: boolean;
}

/** What the schema doesn't say. */
export interface Choices {
  fonts: readonly Font[];
  /** The OS language, a BCP 47 tag. */
  language: string;
}

/** The installed fonts; none if they can't be listed. */
export const installedFonts = (): Promise<Font[]> => invoke<Font[]>('list_fonts').catch(() => []);

export interface Suggestion extends Completion {
  /** The text written, quotes included. */
  insert: string;
  /** What a setting does, shown beside the list. */
  description?: string;
  /** The part of `insert` selected once written, its choices then offered. */
  select?: { from: number; to: number };
}

export interface Completions {
  /** What is typed so far, without its opening quote: what filters the options. */
  from: number;
  /** What a pick replaces. */
  replace: { from: number; to: number };
  /** `false`: only on demand (`Ctrl+Space`, a key just picked). */
  implicit: boolean;
  options: Suggestion[];
}

// Where the cursor is ---------------------------------------------------------

interface Frame {
  open: '{' | '[';
  /** Dotted path of the object or list: `editor.` in `{"editor": {`. */
  path: string;
  /** The key whose value comes next. */
  key: string;
  /** Strings of a list. */
  items: string[];
}

interface Scan {
  frames: Frame[];
  /** Dotted path of every key met. */
  keys: Set<string>;
  /** The last token: a punctuation character, or `v` for a string or a word. */
  last: string;
  /** Start of the string or word the text ends in. */
  open: number | null;
  comment: boolean;
}

const TOKEN =
  /\s+|\/\/[^\n]*|\/\*[^]*?(?:\*\/|$)|"(?:[^"\\\n]|\\.)*(?:"|\\?$|(?=\n))|[{}[\]:,]|[^\s{}[\]:,"/]+|\//gy;

/** Reads `text` on from `s`; tolerant: the file is being typed. */
function scan(text: string, s: Scan): Scan {
  for (const { 0: t, index } of text.matchAll(TOKEN)) {
    const atEnd = index + t.length === text.length;
    if (!t.trim()) continue;
    if (t.startsWith('//') || t.startsWith('/*')) {
      s.comment = atEnd && !(t.length > 3 && t.startsWith('/*') && t.endsWith('*/'));
      continue;
    }
    const frame = s.frames.at(-1);
    if (/^[{}[\]:,]$/.test(t)) {
      if (t === '{' || t === '[') {
        const parent = frame ? frame.path + frame.key : '';
        const path = parent && t === '{' ? `${parent}.` : parent;
        s.frames.push({ open: t, path, key: '', items: [] });
      } else if (t === '}' || t === ']') s.frames.pop();
      s.last = t;
      continue;
    }
    if (atEnd && !/^"(?:[^"\\]|\\.)*"$/.test(t)) {
      s.open = index;
      return s;
    }
    if (frame && s.last !== ':') {
      const word = t.replace(/^"|"$/g, '');
      if (frame.open === '[') frame.items.push(word);
      else {
        frame.key = word;
        s.keys.add(frame.path + word);
      }
    }
    s.last = 'v';
  }
  return s;
}

/** Length of the rest of the string or word after the cursor, `typed` before it. */
function restOf(typed: string, after: string): number {
  const line = after.split('\n', 1)[0] ?? '';
  if (!typed.startsWith('"')) return /^[\w.+-]*/.exec(line)?.[0].length ?? 0;
  // A quote right before a word opens the next string instead.
  const rest =
    /^[\w.-]*"(?!\w)/.exec(line) ?? /^(?:[^"\\]|\\.)*"(?=\s*(?:[:,}\]]|\/[/*]|$))/.exec(line);
  return rest?.[0].length ?? 0;
}

/** `text` goes on with another key or list item: a comma is needed before it. */
const memberFollows = (text: string): boolean =>
  /^(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[^]*?\*\/)*[^\s,}\]/]/.test(text);

// What is offered ---------------------------------------------------------------

/**
 * Completions at `pos`: a key of an object, the value of a known key, an item
 * of its list. `selectedTo` = the end of the selection starting at `pos`.
 */
export function settingsCompletions(
  text: string,
  pos: number,
  schema: SettingsSchema,
  choices: Choices,
  selectedTo = pos,
): Completions | null {
  const s = scan(text.slice(0, pos), {
    frames: [],
    keys: new Set(),
    last: '',
    open: null,
    comment: false,
  });
  const frame = s.frames.at(-1);
  if (!frame || s.comment) return null;
  const start = s.open ?? pos;
  const typed = text.slice(start, pos);
  const quoted = typed.startsWith('"');
  const after = text.slice(pos);
  const separated = s.last === frame.open || s.last === ',';
  const at = (to: number) => ({
    from: start + (quoted ? 1 : 0),
    replace: { from: start, to: Math.max(to, selectedTo) },
  });

  if (frame.open === '{' && separated) {
    const to = pos + (typed ? restOf(typed, after) : 0);
    const rest = text.slice(to);
    const inserts = { value: !/^\s*:/.test(rest), comma: memberFollows(rest) };
    const { keys } = scan(rest, { ...s, open: null, last: 'v' });
    // Not after `{` or `,` alone: `Enter` there is a new line.
    return {
      ...at(to),
      implicit: typed !== '',
      options: keyOptions(schema, frame.path, keys, inserts),
    };
  }

  const p = schema.properties[frame.path + (frame.open === '{' ? frame.key : '')];
  if (!p) return null;
  if (frame.open === '{') {
    if (s.last !== ':') return null;
    let to = pos + restOf(typed, after);
    // Right before a string: it is the value, unless it is the next key.
    if (!typed && after.startsWith('"')) {
      const whole = 1 + restOf('"', after.slice(1));
      if (whole > 1 && !/^\s*:/.test(after.slice(whole))) to = pos + whole;
    }
    const options = valueOptions(frame.path + frame.key, p, choices);
    if (options.length) return { ...at(to), implicit: true, options };
    // Only the default to offer: not over what is being typed.
    return typed.replace('"', '') || p.type === 'array'
      ? null
      : { ...at(to), implicit: false, options: [defaultOption(p)] };
  }

  if (!separated || !p.items?.enum) return null;
  const to = Math.max(pos + (typed ? restOf(typed, after) : 0), selectedTo);
  const rest = text.slice(to);
  const others = [...frame.items];
  const list = { ...frame, items: others };
  scan(rest.split(']', 1)[0] ?? '', { ...s, frames: [list], open: null, last: 'v' });
  const comma = memberFollows(rest) ? ', ' : '';
  const options = enumOptions(p.items)
    .filter((o) => !others.includes(o.label))
    .map((o) => ({ ...o, insert: o.insert + comma }));
  if (!others.length && Array.isArray(p.default) && !quoted)
    options.unshift({
      label: p.default.join(', '),
      insert: p.default.map((v) => JSON.stringify(v)).join(', '),
      detail: 'default',
      boost: 1,
    });
  return { ...at(to), implicit: true, options };
}

/** After every other section, whatever is typed (`dynamic` counts as 1e9). */
const ALREADY_SET = { name: 'Already set', rank: 1e10 };

/** The settings under `path`, by section: the schema's order, then the best match's first. */
function keyOptions(
  schema: SettingsSchema,
  path: string,
  present: ReadonlySet<string>,
  inserts: { value: boolean; comma: boolean },
): Suggestion[] {
  const sections = schema.sections ?? [];
  return Object.entries(schema.properties)
    .filter(([key]) => key !== '$schema' && key.startsWith(path))
    .map(([key, p], i) => {
      const label = key.slice(path.length);
      const section = sections.findIndex((x) => x.id === p.section);
      const name = sections[section]?.title;
      const head = `${JSON.stringify(label)}: `;
      const value = JSON.stringify(p.default);
      // Inside the quotes, inside the brackets, or the whole number.
      const inner = /^["[]/.test(value) ? 1 : 0;
      return {
        label,
        detail: p.enum ? p.enum.join(' | ') : p.type,
        description: p.description,
        section: present.has(key) ? ALREADY_SET : name && { name, rank: 'dynamic' as const },
        boost: -section / 10 - i / 1000,
        ...(inserts.value
          ? {
              insert: head + value + (inserts.comma ? ',' : ''),
              select: { from: head.length + inner, to: head.length + value.length - inner },
            }
          : { insert: JSON.stringify(label) }),
      };
    });
}

/** The choices for the value of `key`; none for a free number or text. */
function valueOptions(key: string, p: SchemaProperty, choices: Choices): Suggestion[] {
  if (p.enum) return enumOptions(p);
  if (p.type === 'boolean')
    return [true, false].map((v) => ({
      label: String(v),
      insert: String(v),
      ...marked(undefined, v === p.default),
    }));
  if (key === 'editor.fontFamily') return fontOptions(p, choices.fonts);
  if (key === 'preview.language') return languageOptions(p, choices.language);
  return [];
}

/** The detail, and the default first: `Enter` on a key just picked keeps it. */
const marked = (detail: string | undefined, isDefault: boolean) => ({
  detail: [detail, isDefault && 'default'].filter(Boolean).join(' · '),
  ...(isDefault && { boost: 1 }),
});

const enumOptions = (p: SchemaProperty): Suggestion[] =>
  (p.enum ?? []).map((v, i) => ({
    label: v,
    insert: JSON.stringify(v),
    boost: -i / 100,
    ...marked(p.enumDescriptions?.[i], v === p.default),
  }));

function defaultOption(p: SchemaProperty): Suggestion {
  const range = p.type === 'number' ? `${p.minimum} to ${p.maximum}` : undefined;
  return {
    label: typeof p.default === 'string' ? p.default : JSON.stringify(p.default),
    insert: JSON.stringify(p.default),
    ...marked(range, true),
  };
}

const MONOSPACE = { name: 'Monospace', rank: 1 };
const OTHER_FONTS = { name: 'Other fonts', rank: 2 };

function fontOptions(p: SchemaProperty, fonts: readonly Font[]): Suggestion[] {
  if (!fonts.length) return [];
  return [
    { label: 'default', insert: JSON.stringify(p.default), detail: "the system's monospace font" },
    ...fonts.map(({ name, mono }) => ({
      label: name,
      insert: JSON.stringify(`${cssFamily(name)}, monospace`),
      section: mono ? MONOSPACE : OTHER_FONTS,
    })),
  ];
}

/** A family name in CSS: quoted unless it is a plain identifier. */
const cssFamily = (name: string): string =>
  /^[a-z][\w-]*$/i.test(name) ? name : `'${name.replace(/[\\']/g, '\\$&')}'`;

/** Common languages of documents; any other tag can be typed. */
const LANGUAGES =
  'en en-GB en-US fr fr-CA fr-CH de de-AT de-CH es es-419 es-MX it it-CH pt pt-BR pt-PT nl nl-BE ' +
  'da nb nn sv fi is et lv lt pl cs sk sl hr sr bg mk ro hu el sq uk be ru tr az ka hy he ar fa ' +
  'ur hi bn ta te mr th vi id ms ja ko zh-Hans zh-Hant ca eu gl oc cy ga af eo la';

function languageOptions(p: SchemaProperty, system: string): Suggestion[] {
  const names = new Intl.DisplayNames(['en'], { type: 'language', languageDisplay: 'standard' });
  const tags = [...new Set([system, ...LANGUAGES.split(' ')])].filter(Boolean);
  return tags.map((tag, i) => {
    const name = names.of(tag) ?? tag;
    return {
      // Found by its name too.
      label: `${tag} ${name}`,
      displayLabel: tag,
      insert: JSON.stringify(tag),
      boost: -i / 100,
      detail: [name, tag === system && 'system language', tag === p.default && 'default']
        .filter(Boolean)
        .join(' · '),
    };
  });
}

// In the editor -----------------------------------------------------------------

/** The completion source of `settings.json`. */
export function settingsSource(schema: SettingsSchema, fonts: Promise<Font[]>) {
  return async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const choices = { fonts: await fonts, language: navigator.language };
    const { doc, selection } = ctx.state;
    const { main } = selection;
    const selectedTo = main.from === ctx.pos ? main.to : ctx.pos;
    const r = settingsCompletions(doc.toString(), ctx.pos, schema, choices, selectedTo);
    if (!r || !(r.implicit || ctx.explicit)) return null;
    // `to` ends the text that filters the options; a pick replaces more.
    const before = r.from - r.replace.from;
    const beyond = r.replace.to - ctx.pos;
    return {
      from: r.from,
      options: r.options.map((o) => ({
        ...o,
        ...(o.description && { info: () => describe(o.description ?? '') }),
        apply: (view, picked, from, to) => {
          const start = from - before;
          const { select, insert } = o;
          view.dispatch({
            changes: { from: start, to: to + beyond, insert },
            selection: select
              ? // The cursor before the value: nothing typed yet, every choice shows.
                { anchor: start + select.to, head: start + select.from }
              : { anchor: start + insert.length },
            annotations: pickedCompletion.of(picked),
            userEvent: 'input.complete',
            scrollIntoView: true,
          });
          if (select) startCompletion(view);
        },
      })),
      validFor: r.implicit ? /^[^"\\\n,:{}[\]]*$/ : /^$/,
    };
  };
}

/** Section titles and the description beside the list, in the theme's colors. */
export const settingsPopupStyles = EditorView.theme({
  // `shell.css` clips the popup, and the description with it.
  '.cm-tooltip.cm-tooltip-autocomplete': { overflow: 'visible !important' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > completion-section': {
    display: 'block',
    padding: '6px 10px 2px',
    borderBottom: 'none',
    color: 'var(--muted-fg)',
    fontSize: '11px',
    fontWeight: '600',
    lineHeight: '16px',
    opacity: '1',
  },
  // No room beside the list: it would cover the line being typed.
  '.cm-completionInfo-left-narrow, .cm-completionInfo-right-narrow': { visibility: 'hidden' },
  '.cm-tooltip.cm-completionInfo': {
    padding: '0',
    margin: '0 4px',
    border: '1px solid var(--divider)',
    borderRadius: '7px',
    background: 'var(--ui-bg)',
    color: 'var(--fg)',
    boxShadow: 'var(--popup-shadow)',
    font: "13px / 19px -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
});
