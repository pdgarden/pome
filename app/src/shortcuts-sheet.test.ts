import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EDIT_COMMANDS } from './edit-commands';
import { defaultKeymapFor } from './keymap';
import { sheetRows, shortcutsSheet } from './shortcuts-sheet';

const root = resolve(import.meta.dirname, '../..');
const SHEET = resolve(root, 'docs/shortcuts.md');

/**
 * Command titles as `main.ts` registers them (`r('id', 'Title', …)`, the
 * transform table `['id', 'Title']`) plus `EDIT_COMMANDS`: read from the
 * source, since registering needs the whole app.
 */
function titles(): Map<string, string> {
  const src = readFileSync(resolve(import.meta.dirname, 'main.ts'), 'utf8');
  const map = new Map<string, string>();
  const str = String.raw`'((?:[^'\\]|\\.)*)'`;
  for (const m of src.matchAll(new RegExp(String.raw`\br\(\s*${str},\s*${str}`, 'g')))
    map.set(m[1] ?? '', m[2] ?? '');
  for (const m of src.matchAll(new RegExp(String.raw`\[${str}, ${str}\]`, 'g')))
    if (m[1]?.includes('.')) map.set(m[1], m[2] ?? '');
  // Titles built in code: a loop, a platform word.
  for (let n = 1; n <= 9; n++) map.set(`tab.goto${n}`, n === 9 ? 'Open Last Tab' : `Open Tab ${n}`);
  map.set('file.reveal', 'File: Reveal in Finder');
  for (const c of EDIT_COMMANDS) map.set(c.id, c.title);
  return map;
}

const bindings = defaultKeymapFor(true);

describe('shortcuts sheet', () => {
  it('has a title for every bound command', () => {
    const t = titles();
    const missing = [...new Set(bindings.map((b) => b.command))].filter((id) => !t.has(id));
    expect(missing).toEqual([]);
  });

  it('collapses numbered series into one row', () => {
    const rows = sheetRows(bindings, (id) => id);
    const tabs = rows.filter((r) => r.title.startsWith('Open Tab 1–8'));
    expect(tabs).toHaveLength(1);
    expect(tabs[0]?.keys).toEqual(['⌃1 … ⌃9']);
  });

  it('docs/shortcuts.md is up to date (npm run docs:shortcuts)', () => {
    const t = titles();
    const sheet = shortcutsSheet(bindings, (id) => t.get(id) ?? id);
    if (process.env.UPDATE_DOCS) writeFileSync(SHEET, sheet);
    expect(readFileSync(SHEET, 'utf8')).toBe(sheet);
  });
});
