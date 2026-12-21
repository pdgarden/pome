/**
 * Squiggles and hover of `keybindings.json` (EDITOR_SPEC §11). The shape of
 * an entry is checked here with the words of `keybindings.rs`; its key,
 * command and `when` by the merge itself (`user-keys.ts`), so the file's tab
 * and the shortcuts that apply never disagree.
 */
import {
  isBlankText,
  parseJsonc,
  type JsonObject,
  type Member,
  type Node,
  type Problem,
} from './jsonc';
import type { Keybinding } from './keybindings';
import { entryProblems, mergeKeymap, type MergeOptions, type UserEntry } from './user-keys';

/** What the entries are checked against: the app's keymap, commands, context. */
export interface KeybindingsRules extends MergeOptions {
  /** The running platform's `"os"` value. */
  os: 'mac' | 'windows' | 'linux';
  defaults: readonly Keybinding[];
}

const OSES = ['mac', 'windows', 'linux'];
const FIELDS = ['key', 'command', 'when', 'args', 'os'];

/** Every problem in `text`, in the order of the text. */
export function validateKeybindings(text: string, rules: KeybindingsRules): Problem[] {
  if (isBlankText(text)) return [];
  const parsed = parseJsonc(text);
  if ('message' in parsed) return [parsed];
  const { root, at } = parsed;
  const problems: Problem[] = [];
  const add = (
    range: { from: number; to: number },
    message: string,
    severity: Problem['severity'] = 'error',
  ): void => {
    problems.push({ ...at(range), severity, message });
  };
  if (!Array.isArray(root.value)) {
    add(root, 'the file must hold a JSON array `[ … ]`');
    return problems;
  }

  /** The entries that apply here, as the merge takes them. */
  const applied = new Map<UserEntry, Member>();
  for (const node of root.value) {
    const fields = node.value;
    if (!(fields instanceof Map)) {
      add(node, 'an entry must be an object { … }');
      continue;
    }
    // Something missing: on the entry's `{`.
    const brace = { from: node.from, to: node.from + 1 };
    const key = stringField(fields, 'key');
    const command = stringField(fields, 'command');
    const when = stringField(fields, 'when');
    let ok = true;
    const bad = (range: { from: number; to: number }, message: string): void => {
      ok = false;
      add(range, message);
    };
    if (!key?.trim()) bad(fields.get('key') ?? brace, '"key" must be a non-empty string');
    if (command === undefined) bad(fields.get('command') ?? brace, '"command" must be a string');
    const whenField = fields.get('when');
    if (whenField && when === undefined) bad(whenField, '"when" must be a string');
    const os = fields.get('os');
    if (os && !(typeof os.value === 'string' && OSES.includes(os.value)))
      bad(os, '"os" must be "mac", "windows" or "linux"');
    for (const p of entryProblems({ key: key?.trim() ? key : undefined, command, when }, rules)) {
      const field = fields.get(p.field);
      if (!field) continue;
      if (p.kept) add(field, p.message, 'warning');
      else bad(field, p.message);
    }
    for (const [name, m] of fields) {
      const range = { from: m.keyFrom, to: m.keyTo };
      if (name === 'args')
        add(range, '"args" ignored (no pome command takes arguments)', 'warning');
      else if (!FIELDS.includes(name)) add(range, `unknown field "${name}" ignored`, 'warning');
    }
    const target = fields.get('command');
    if (ok && key !== undefined && command !== undefined && target)
      if (!os || os.value === rules.os) applied.set({ key, command, when, line: 0 }, target);
  }

  for (const { entry, message } of mergeKeymap(rules.defaults, [...applied.keys()], rules)
    .unbound) {
    const target = applied.get(entry);
    if (target) add(target, message, 'warning');
  }
  return problems.sort((a, b) => a.from - b.from);
}

/** A field's string; `undefined` when missing or something else. */
function stringField(fields: JsonObject, name: string): string | undefined {
  const value = fields.get(name)?.value;
  return typeof value === 'string' ? value : undefined;
}

/** The command id at `pos` in the file (hover), without its `-`. */
export function commandAt(
  text: string,
  pos: number,
): { id: string; from: number; to: number } | null {
  const parsed = parseJsonc(text);
  if ('message' in parsed || !Array.isArray(parsed.root.value)) return null;
  const byte = parsed.byteAt(pos);
  const inside = (n: Node | undefined): boolean => !!n && byte >= n.from && byte <= n.to;
  const entry = parsed.root.value.find(inside)?.value;
  const command = entry instanceof Map ? entry.get('command') : undefined;
  if (!command || !inside(command) || typeof command.value !== 'string') return null;
  return { id: command.value.replace(/^-/, ''), ...parsed.at(command) };
}
