/**
 * Pure helpers of the popup (no DOM, no IPC), unit-tested. Path parsing
 * itself stays in Rust (one parser, plan "risks"); these only edit queries.
 */

export type Mode = 'recent' | 'fuzzy' | 'path';

/** §5: the mode depends only on the query (mirrors Rust `mode_of`). */
export function modeOf(query: string): Mode {
  if (query === '') return 'recent';
  if (query.includes('/') || query === '.' || query === '..') return 'path';
  return 'fuzzy';
}

/** The parent of a relative path (`''` for a top-level entry). */
export function parentOf(rel: string): string {
  const i = rel.lastIndexOf('/');
  return i < 0 ? '' : rel.slice(0, i);
}

/** The query that shows folder `rel` in Path mode (§9.2); the root is `/`. */
export function dirQuery(rel: string): string {
  return rel === '' ? '/' : `${rel}/`;
}

/** The query's directory part as typed (up to and including the last `/`). */
export function typedDirPrefix(query: string): string {
  return query.slice(0, query.lastIndexOf('/') + 1);
}

/**
 * `Ctrl+W` (§9): deletes the previous path segment or word, like a shell:
 * `a/b/` → `a/`, `a/bc` → `a/`, `foo bar` → `foo `.
 */
export function deletePreviousSegment(query: string): string {
  let i = query.length;
  while (i > 0 && (query[i - 1] === '/' || query[i - 1] === ' ')) i--;
  while (i > 0 && query[i - 1] !== '/' && query[i - 1] !== ' ') i--;
  return query.slice(0, i);
}

/** The longest common prefix of `names`, case-insensitive, in the first name's case. */
export function commonPrefix(names: readonly string[]): string {
  const first = names[0];
  if (first === undefined) return '';
  const chars = Array.from(first);
  let n = chars.length;
  for (const name of names.slice(1)) {
    const other = Array.from(name);
    let k = 0;
    while (k < n && k < other.length && chars[k]!.toLowerCase() === other[k]!.toLowerCase()) k++;
    n = k;
  }
  return chars.slice(0, n).join('');
}

export interface Completion {
  /** The new query. */
  query: string;
  /** The entry to select once the results arrive. */
  select?: string;
}

/**
 * `Tab` in Path mode (§9.1): extends the filter to the longest common prefix
 * of the visible entries; a single folder left is entered. When the prefix
 * can't be extended, the selected entry is completed instead.
 */
export function completePath(
  query: string,
  filter: string,
  entries: readonly { name: string; path: string; isDir: boolean }[],
  selected: { name: string; path: string; isDir: boolean } | null,
): Completion | null {
  const prefix = typedDirPrefix(query);
  const only = entries.length === 1 ? entries[0] : undefined;
  if (only?.isDir) return { query: `${prefix}${only.name}/` };
  const lcp = commonPrefix(entries.map((e) => e.name));
  if (
    Array.from(lcp).length > Array.from(filter).length &&
    lcp.toLowerCase().startsWith(filter.toLowerCase())
  ) {
    return { query: prefix + lcp };
  }
  if (!selected) return null;
  if (selected.isDir) return { query: `${prefix}${selected.name}/` };
  return { query: prefix + selected.name, select: selected.path };
}

export interface Segment {
  text: string;
  hit: boolean;
}

/**
 * Splits `chars` into highlighted / plain runs. `hits` are char indices
 * relative to `chars[0]`.
 */
export function highlight(chars: readonly string[], hits: ReadonlySet<number>): Segment[] {
  const out: Segment[] = [];
  chars.forEach((c, i) => {
    const hit = hits.has(i);
    const last = out[out.length - 1];
    if (last && last.hit === hit) last.text += c;
    else out.push({ text: c, hit });
  });
  return out;
}

/**
 * Middle truncation (§15): at most `max` chars, `…` replacing the middle.
 * Returns the kept chars, each with its index in the original (`-1` = `…`).
 */
export function middleTruncate(chars: readonly string[], max: number): [string, number][] {
  if (chars.length <= max) return chars.map((c, i) => [c, i]);
  const head = Math.ceil((max - 1) / 2);
  const tail = max - 1 - head;
  return [
    ...chars.slice(0, head).map((c, i): [string, number] => [c, i]),
    ['…', -1],
    ...chars.slice(chars.length - tail).map((c, i): [string, number] => [c, chars.length - tail + i]),
  ];
}

export type IconKind = 'dir' | 'md' | 'text' | 'image' | 'code' | 'other';

const ICON_EXTS: readonly [IconKind, ReadonlySet<string>][] = [
  ['md', new Set(['md', 'markdown', 'mdx'])],
  ['text', new Set(['txt'])],
  ['image', new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'])],
  [
    'code',
    new Set(['json', 'js', 'ts', 'tsx', 'jsx', 'css', 'html', 'py', 'rs', 'sh', 'toml', 'yaml', 'yml']),
  ],
];

/**
 * The icon of an entry, from its extension. Not from `isMarkdown`, which means
 * "opens in the editor" and is also true for `.txt`.
 */
export function iconKind(name: string, isDir: boolean): IconKind {
  if (isDir) return 'dir';
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return 'other'; // no extension, or a dotfile such as `.gitignore`
  const ext = name.slice(dot + 1).toLowerCase();
  return ICON_EXTS.find(([, exts]) => exts.has(ext))?.[0] ?? 'other';
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[u]}`;
}

// ── Query history (zsh-autosuggestions style) ─────────────────────────────

/** Entries kept per workspace. */
export const HISTORY_MAX = 200;

/** Adds `query` as the most recent entry (deduplicated, capped). */
export function pushHistory(history: readonly string[], query: string): string[] {
  if (query === '' || query === '/') return [...history];
  return [query, ...history.filter((h) => h !== query)].slice(0, HISTORY_MAX);
}

/**
 * The most recent entry that extends `typed` (case-insensitive prefix,
 * strictly longer), or null. Nothing is suggested for `''` or `/`, the
 * queries the popup opens on.
 */
export function suggest(history: readonly string[], typed: string): string | null {
  if (typed === '' || typed === '/') return null;
  const t = typed.toLowerCase();
  return history.find((h) => h.length > typed.length && h.toLowerCase().startsWith(t)) ?? null;
}

/**
 * `Alt+→`: the part of `suggestion` to accept after `typed`, up to and
 * including the next `/` (or a word end), like zsh's `forward-word`.
 */
export function acceptNextSegment(typed: string, suggestion: string): string {
  const rest = suggestion.slice(typed.length);
  const m = /^[/ ]*[^/ ]*\/?/.exec(rest);
  return typed + (m && m[0] ? m[0] : rest);
}
