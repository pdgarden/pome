/**
 * `keybindings.json` (EDITOR_SPEC §11, §12) merged with the default keymap,
 * VS Code's way: entries apply in order after the defaults (the last
 * matching binding wins, decision 06);
 * - `{ key, command }` adds a binding (`when` optional);
 * - `{ key, command: "-id" }` removes the bindings of `id` on that key (and
 *   that `when`, if given);
 * - `{ key, command: "" }` unbinds the key (every command, that `when` if given).
 *
 * Keys are VS Code strings (`cmd+shift+p`, chords `ctrl+k ctrl+s`), parsed to
 * pome's form (`Cmd+Shift+P`). An editing command (CodeMirror's keymap,
 * `editor-keys.ts`) bound to a single key stays an editing key; bound to a
 * chord it goes through the dispatcher (chords only exist there). Problems
 * come back with their line; the bad entries are skipped.
 */
import { formatKeybinding, parseKeybinding, type Keybinding } from './keybindings';

/** One entry of the file, shape checked by Rust (`keybindings.rs`). */
export interface UserEntry {
  key: string;
  command: string;
  when?: string | null;
  line: number;
}

const MODIFIERS: Record<string, string> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  option: 'Alt',
  opt: 'Alt',
  cmd: 'Cmd',
  command: 'Cmd',
  meta: 'Cmd',
  win: 'Cmd',
  super: 'Cmd',
  mod: 'Mod',
  cmdorctrl: 'Mod',
};

/**
 * A VS Code key string as pome writes it: `cmd+shift+p` → `Cmd+Shift+P`,
 * `ctrl+k ctrl+s` → `Ctrl+K Ctrl+S`. Throws on an unknown key or modifier.
 */
export function fromVsCodeKey(text: string, mac: boolean): string {
  const strokes = text.trim().split(/\s+/);
  if (!strokes[0]) throw new Error('empty key');
  if (strokes.length > 2) throw new Error('at most two keys in a chord');
  const out = strokes.map((stroke) => {
    const tokens = stroke.endsWith('++')
      ? [...stroke.slice(0, -2).split('+'), '+']
      : stroke.split('+');
    const key = tokens.pop() ?? '';
    if (!key) throw new Error(`no key in "${stroke}"`);
    const mods = tokens.map((m) => {
      const name = MODIFIERS[m.toLowerCase()];
      if (!name) throw new Error(`unknown modifier "${m}"`);
      return name;
    });
    const k = key.length === 1 ? key.toUpperCase() : key;
    return [...mods, k].join('+');
  });
  const joined = out.join(' ');
  parseKeybinding(joined, mac); // throws on an unknown key name
  return joined;
}

/** Same key on this platform (`Mod+S` = `Cmd+S` on macOS). */
function sameKey(a: string, b: string, mac: boolean): boolean {
  try {
    return formatKeybinding(a, mac) === formatKeybinding(b, mac);
  } catch {
    return false;
  }
}

const sameWhen = (a: string | undefined, b: string | undefined): boolean =>
  (a ?? '').replace(/\s+/g, '') === (b ?? '').replace(/\s+/g, '');

/** A `when` the dispatcher understands (decision 06 subset), else a message. */
export function checkWhen(when: string): string | null {
  if (/[()]/.test(when)) return 'parentheses aren’t supported in "when"';
  if (/=~|\bin\b|\bnot in\b|[<>]/.test(when))
    return 'only !, ==, !=, && and || are supported in "when"';
  for (const alt of when.split('||'))
    for (const term of alt.split('&&'))
      if (!/^\s*!?\s*[\w.]+\s*(?:(?:==|!=)\s*'?[^'&|]*'?)?\s*$/.test(term))
        return `can't read "${term.trim()}" in "when"`;
  return null;
}

/** The context keys of a readable `when` that don't exist (never true). */
function unknownWhenKeys(when: string, known: readonly string[]): string[] {
  return when
    .split(/\|\||&&/)
    .map((term) => /[\w.]+/.exec(term)?.[0] ?? '')
    .filter((key) => key !== 'true' && key !== 'false' && !known.includes(key));
}

/** What is wrong with one field of an entry. */
export interface EntryProblem {
  field: 'key' | 'command' | 'when';
  message: string;
  /** The entry applies anyway. */
  kept?: boolean;
}

/**
 * Every problem of one entry by itself, for the merge and for the squiggles
 * of the file's tab (`keybindings-lint.ts`): both give the same answers.
 */
export function entryProblems(
  e: { key?: string; command?: string; when?: string },
  o: MergeOptions,
): EntryProblem[] {
  const out: EntryProblem[] = [];
  if (e.key !== undefined)
    try {
      fromVsCodeKey(e.key, o.mac);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      out.push({ field: 'key', message: `key "${e.key}": ${why}` });
    }
  const when = e.when?.trim();
  if (when) {
    const bad = checkWhen(when);
    if (bad) out.push({ field: 'when', message: bad });
    else
      for (const key of unknownWhenKeys(when, o.whenKeys))
        out.push({ field: 'when', message: `unknown context key "${key}" in "when"`, kept: true });
  }
  const id = e.command?.replace(/^-/, '');
  if (e.command && !o.known(id ?? ''))
    out.push({ field: 'command', message: `unknown command "${id}"` });
  return out;
}

export interface MergeOptions {
  mac: boolean;
  /** The context keys a `when` can test. */
  whenKeys: readonly string[];
  /** A registered command. */
  known: (id: string) => boolean;
  /** An editing command (CodeMirror's keymap, `EDIT_COMMANDS`). */
  editing: (id: string) => boolean;
}

export interface Merged {
  /** Defaults with the user's entries applied. */
  keymap: Keybinding[];
  /** Default bindings removed by `-id` / `""` entries (for the reference). */
  removed: Keybinding[];
  /** `line N: …` problems; those entries were skipped (but for an unknown `when` key). */
  warnings: string[];
  /** Entries that remove a binding that isn't there. */
  unbound: { entry: UserEntry; message: string }[];
}

export function mergeKeymap(
  defaults: readonly Keybinding[],
  entries: readonly UserEntry[],
  o: MergeOptions,
): Merged {
  let keymap = [...defaults];
  const removed: Keybinding[] = [];
  const warnings: string[] = [];
  const unbound: Merged['unbound'] = [];
  for (const e of entries) {
    const problems = entryProblems({ ...e, when: e.when ?? undefined }, o);
    const fatal = problems.find((p) => !p.kept);
    for (const p of fatal ? [fatal] : problems) warnings.push(`line ${e.line}: ${p.message}`);
    if (fatal) continue;
    const missing = (message: string): void => {
      unbound.push({ entry: e, message });
      warnings.push(`line ${e.line}: ${message}`);
    };
    const key = fromVsCodeKey(e.key, o.mac);
    const when = e.when?.trim() || undefined;
    const remove = (match: (b: Keybinding) => boolean): number => {
      const keep: Keybinding[] = [];
      let n = 0;
      for (const b of keymap) {
        if (match(b)) {
          n++;
          if (!b.user) removed.push(b);
        } else keep.push(b);
      }
      keymap = keep;
      return n;
    };
    const matchesKey = (b: Keybinding): boolean =>
      sameKey(b.key, key, o.mac) && (!when || sameWhen(b.when, when));
    if (e.command === '') {
      if (!remove(matchesKey)) missing(`nothing is bound to "${e.key}"`);
      continue;
    }
    if (e.command.startsWith('-')) {
      const id = e.command.slice(1);
      if (!remove((b) => b.command === id && matchesKey(b)))
        missing(`"${id}" isn't bound to "${e.key}"${when ? ` when "${when}"` : ''}`);
      continue;
    }
    const chord = /\s/.test(key);
    const binding: Keybinding = { key, command: e.command, user: { line: e.line } };
    if (o.editing(e.command) && !chord) binding.editor = true;
    if (when) binding.when = when;
    else if (o.editing(e.command) && chord) binding.when = 'editorFocus';
    keymap.push(binding);
  }
  return { keymap, removed, warnings, unbound };
}
