/**
 * The keyboard shortcuts sheet (`docs/shortcuts.md`, step 31), generated from
 * the default keymap and the command titles so it never drifts: a test fails
 * when the file is stale (`npm run docs:shortcuts` rewrites it). Grouped like
 * the `F1` reference (`shortcuts.ts`); macOS keys (the first release is macOS only).
 * Not loaded by the app.
 */
import type { Keybinding } from './keybindings';
import { formatKeybinding } from './keybindings';
import { areaOf } from './shortcuts';

const ORDER = ['General', 'File', 'Tabs', 'Edit', 'Selection', 'View', 'Go', 'Preview', 'Other'];

/** Numbered series shown as one row (keys as a range). */
const SERIES: { re: RegExp; title: string }[] = [
  { re: /^tab\.goto\d$/, title: 'Open Tab 1–8 (9: the last tab)' },
  { re: /^edit\.foldLevel\d$/, title: 'Fold to Heading Level 1–6' },
  { re: /^edit\.heading\d$/, title: 'Heading Level 1–6 (0: paragraph)' },
];

interface Row {
  area: string;
  title: string;
  keys: string[];
}

const code = (s: string): string => `\`${s}\``;

/** Rows by area, keymap order; one row per command (its keys joined). */
export function sheetRows(
  bindings: readonly Keybinding[],
  title: (command: string) => string,
): Row[] {
  const rows: Row[] = [];
  const byId = new Map<string, Row>();
  for (const b of bindings) {
    const series = SERIES.find((s) => s.re.test(b.command));
    // Per area: a preview single key gets its own row under Preview.
    const area = areaOf(b);
    const id = `${area} ${series ? series.re.source : b.command}`;
    const keys = formatKeybinding(b.key, true);
    const row = byId.get(id);
    if (row) {
      if (!row.keys.includes(keys)) row.keys.push(keys);
      continue;
    }
    const r: Row = { area, title: series?.title ?? title(b.command), keys: [keys] };
    byId.set(id, r);
    rows.push(r);
  }
  for (const r of rows) {
    // A series' keys as a range: first … last.
    if (SERIES.some((s) => s.title === r.title) && r.keys.length > 2)
      r.keys = [`${r.keys[0]} … ${r.keys[r.keys.length - 1]}`];
  }
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => ORDER.indexOf(a.r.area) - ORDER.indexOf(b.r.area) || a.i - b.i)
    .map(({ r }) => r);
}

const SYNTAX = `## Markdown syntax

| Write | Get |
|---|---|
| \`# Title\` … \`###### Title\` | headings 1–6 |
| \`**bold**\` · \`*italic*\` · \`~~strike~~\` · \`\` \`code\` \`\` | inline styles |
| \`[text](https://…)\` · \`![alt](image.png)\` | link · image |
| \`- item\` · \`1. item\` · \`- [ ] task\` | lists · task list |
| \`> quote\` · \`> [!NOTE]\` | quote · alert (NOTE, TIP, IMPORTANT, WARNING, CAUTION) |
| \` \`\`\`lang \` … \` \`\`\` \` | code block (highlighted) · \` \`\`\`mermaid \` diagram |
| \`$x^2$\` · \`$$…$$\` | math, inline · block |
| \`text[^1]\` · \`[^1]: note\` | footnote |
| \`\\| a \\| b \\|\` + \`\\|---\\|---\\|\` | table |
| \`---\` | horizontal rule |

Type \`;;\` in the editor to insert a table, a link, a code block and more.
`;

/** The whole sheet (markdown). */
export function shortcutsSheet(
  bindings: readonly Keybinding[],
  title: (command: string) => string,
): string {
  const out = [
    '# pome keyboard shortcuts',
    '',
    '<!-- Generated from the keymap by `npm run docs:shortcuts`: do not edit by hand. -->',
    '',
    'Default shortcuts on macOS. `F1` in the app shows the same list, searchable, with your own',
    'bindings from `keybindings.json` (see the [guide](guide.md#keyboard-shortcuts)). Keys in the',
    'Preview section work with the preview focused.',
    '',
    '`⌘` Command · `⌥` Option · `⌃` Control · `⇧` Shift. Two strokes (`⌥⌘K T`): press the first,',
    'release, then the second.',
    '',
  ];
  let area = '';
  for (const r of sheetRows(bindings, title)) {
    if (r.area !== area) {
      // A blank line ends the previous table.
      if (area) out.push('');
      area = r.area;
      out.push(`## ${area}`, '', '| Keys | Command |', '|---|---|');
    }
    out.push(`| ${r.keys.map(code).join(' · ')} | ${r.title} |`);
  }
  return `${out.join('\n')}\n\n${SYNTAX}`;
}
