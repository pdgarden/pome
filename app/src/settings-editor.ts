/**
 * Editing `settings.json` in pome (EDITOR_SPEC §11): JSON highlighting and
 * completion of keys and values from the settings' JSON schema (generated
 * by `settings.rs`). Loaded on first use (§13.1). Validation is reported by
 * the Rust side when the file is saved (toast); inline diagnostics: later.
 */
import { autocompletion, type CompletionContext } from '@codemirror/autocomplete';
import { json } from '@codemirror/lang-json';
import type { Extension } from '@codemirror/state';

/** One setting in the schema (`schema` in `settings.rs`). */
export interface SchemaProperty {
  type?: string;
  enum?: string[];
  /** A short label for each value of `enum`. */
  enumDescriptions?: string[];
  default?: unknown;
  description?: string;
  /** Id of its section in `SettingsSchema.sections`. */
  section?: string;
  /** What it takes, in words: `a number from 6 to 72`. */
  'x-expected'?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  pattern?: string;
  items?: SchemaProperty;
  minItems?: number;
  uniqueItems?: boolean;
}

export interface SettingsSchema {
  /** The sections, in display order. */
  sections?: { id: string; title: string }[];
  properties: Record<string, SchemaProperty>;
}

export interface Suggestion {
  label: string;
  apply: string;
  detail?: string;
  info?: string;
}

/** What to insert, and what it replaces around the cursor. */
export interface Completions {
  /** Index in `before` where the replaced text starts. */
  from: number;
  /** Characters after the cursor replaced too: up to the closing quote. */
  over: number;
  options: Suggestion[];
}

/**
 * The rest of the string being typed (`typed` starts with its opening quote)
 * with its closing quote, on this line; 0 without one. A quote right before a
 * word opens the next string instead.
 */
function closingQuote(typed: string, after: string): number {
  return typed.startsWith('"') ? (/^[\w.-]*"(?!\w)/.exec(after)?.[0].length ?? 0) : 0;
}

/** The key being completed already has its `:`: only the key is replaced. */
const hasValue = (after: string, over: number): boolean => /^\s*:/.test(after.slice(over));

/**
 * Completions for the text before the cursor: a key being typed (after `{`
 * or `,`, in quotes or not), or the value of a known key after its `:`.
 * `after` = the rest of the cursor's line.
 */
export function settingsCompletions(
  before: string,
  schema: SettingsSchema,
  after = '',
): Completions | null {
  const value = /"([\w.$]+)"\s*:\s*("?[\w.-]*)$/.exec(before);
  if (value) {
    const [, key = '', typed = ''] = value;
    const p = schema.properties[key];
    if (!p) return null;
    const values: unknown[] = p.enum ?? (p.type === 'boolean' ? [true, false] : []);
    const def = p.default;
    if (!values.length && def !== undefined) values.push(def);
    return {
      from: before.length - typed.length,
      over: closingQuote(typed, after),
      options: values.map((v) => ({
        label: JSON.stringify(v),
        apply: JSON.stringify(v),
        detail: v === def ? 'default' : undefined,
      })),
    };
  }
  const key = /(^|[{,\s])("?[\w.]*)$/.exec(before);
  if (!key) return null;
  const typed = key[2] ?? '';
  // Inside an object member position only: the last structural character.
  const prev = before.slice(0, before.length - typed.length).replace(/\/\/[^\n]*$/gm, '');
  const last = prev.trimEnd().at(-1);
  if (last !== '{' && last !== ',') return null;
  const over = closingQuote(typed, after);
  const keyOnly = hasValue(after, over);
  return {
    from: before.length - typed.length,
    over,
    options: Object.entries(schema.properties)
      .filter(([k]) => k !== '$schema')
      .map(([k, p]) => ({
        label: k,
        apply: keyOnly ? `"${k}"` : `"${k}": ${JSON.stringify(p.default)}`,
        detail: p.enum ? p.enum.join(' | ') : p.type,
        info: p.description,
      })),
  };
}

/** The `settings.json` editor language: JSON + completion. */
export function settingsLanguage(schema: SettingsSchema): Extension {
  const source = (ctx: CompletionContext) => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    // Enough context for "after `{` or `,`": the text from the line before.
    const start = line.number > 1 ? ctx.state.doc.line(line.number - 1).from : line.from;
    const before = ctx.state.sliceDoc(start, ctx.pos);
    const r = settingsCompletions(before, schema, ctx.state.sliceDoc(ctx.pos, line.to));
    if (!r || (!ctx.explicit && r.from === before.length && !/[:,{]\s*$/.test(before))) return null;
    return {
      from: start + r.from,
      to: ctx.pos + r.over,
      options: r.options,
      validFor: /^"?[\w.]*"?$/,
    };
  };
  return [json(), autocompletion({ override: [source] })];
}

/** What `keybindings.json` completion offers (§11). */
export interface KeybindingsVocabulary {
  commands: { id: string; title: string }[];
  /** Context keys a `when` can test, with their values when known. */
  whenKeys: string[];
}

const FIELDS: Suggestion[] = [
  { label: 'key', apply: '"key": ""', detail: 'cmd+shift+p, ctrl+k ctrl+s…' },
  { label: 'command', apply: '"command": ""', detail: 'command id; "-id" removes, "" unbinds' },
  { label: 'when', apply: '"when": ""', detail: 'editorFocus, previewFocus, view == split…' },
];

/**
 * Completions in `keybindings.json`: a command id inside `"command": "…"`
 * (a leading `-` kept), a context key inside `"when": "…"`, a field name
 * inside an entry.
 */
export function keybindingsCompletions(
  before: string,
  v: KeybindingsVocabulary,
  after = '',
): Completions | null {
  const cmd = /"command"\s*:\s*"(-?)([\w.]*)$/.exec(before);
  if (cmd) {
    const typed = cmd[2] ?? '';
    return {
      from: before.length - typed.length,
      over: 0, // inside the quotes: they stay
      options: v.commands.map((c) => ({ label: c.id, apply: c.id, detail: c.title })),
    };
  }
  const when = /"when"\s*:\s*"[^"]*?(!?)([\w.]*)$/.exec(before);
  if (when) {
    const typed = when[2] ?? '';
    return {
      from: before.length - typed.length,
      over: 0,
      options: v.whenKeys.map((k) => ({ label: k, apply: k })),
    };
  }
  const key = /(^|[{,\s])("?\w*)$/.exec(before);
  if (!key) return null;
  const typed = key[2] ?? '';
  const prev = before.slice(0, before.length - typed.length).replace(/\/\/[^\n]*$/gm, '');
  const last = prev.trimEnd().at(-1);
  if (last !== '{' && last !== ',') return null;
  // Inside an object (after `{`, or `,` between members), not between entries.
  const open = prev.lastIndexOf('{');
  if (open < 0 || prev.lastIndexOf('}') > open) return null;
  const over = closingQuote(typed, after);
  const options = hasValue(after, over)
    ? FIELDS.map((f) => ({ ...f, apply: `"${f.label}"` }))
    : FIELDS;
  return { from: before.length - typed.length, over, options };
}

/** The `keybindings.json` editor language: JSON + completion. */
export function keybindingsLanguage(v: KeybindingsVocabulary): Extension {
  const source = (ctx: CompletionContext) => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const start = line.number > 1 ? ctx.state.doc.line(line.number - 1).from : line.from;
    const before = ctx.state.sliceDoc(start, ctx.pos);
    const r = keybindingsCompletions(before, v, ctx.state.sliceDoc(ctx.pos, line.to));
    if (!r) return null;
    if (!ctx.explicit && r.from === before.length && !/["{,]\s*$/.test(before)) return null;
    return {
      from: start + r.from,
      to: ctx.pos + r.over,
      options: r.options,
      validFor: /^[\w.]*$/,
    };
  };
  return [json(), autocompletion({ override: [source] })];
}

/** JSON only (another `.json` file). */
export function jsonLanguage(): Extension {
  return json();
}
