/**
 * The finder's pure parts (FINDER_SPEC §4, §9): reading and editing the
 * query, its keys, completion, highlighting. Paths are resolved in Rust only.
 */
import { eventStroke, isAltGrText, type KeyEventLike } from '../keybindings';

export type Mode = 'recent' | 'headings' | 'path' | 'fuzzy';

export interface ParsedQuery {
  mode: Mode;
  /**
   * The query without its line suffix; without the `@` for headings, without a
   * leading `/` or `./` for a search.
   */
  text: string;
  line: number | null;
  col: number | null;
}

/**
 * Reads a query (§4): `search` everywhere, or browsing. Cuts a trailing `:42`
 * or `:42:7`, except from headings.
 */
export function parseQuery(query: string, search: boolean): ParsedQuery {
  if (query.startsWith('@'))
    return { mode: 'headings', text: query.slice(1), line: null, col: null };
  const m = /^(.*?):(\d+)(?::(\d+))?\s*$/.exec(query);
  const typed = m ? (m[1] ?? '') : query;
  const text = search ? typed.replace(/^\.?\/+/, '') : typed;
  return {
    mode: !search ? 'path' : text === '' ? 'recent' : 'fuzzy',
    text,
    line: m ? Number(m[2]) : null,
    col: m?.[3] === undefined ? null : Number(m[3]),
  };
}

/** The folder of a relative path (`''` at the top). */
export function parentOf(rel: string): string {
  return rel.slice(0, Math.max(rel.lastIndexOf('/'), 0));
}

/** A path as a query: `@x` alone would list headings. */
const asQuery = (path: string): string => (path.startsWith('@') ? `/${path}` : path);

/** The query showing folder `rel`, `''` for the root. */
export function folderQuery(rel: string): string {
  return rel === '' ? '' : asQuery(`${rel}/`);
}

/** Where a query being browsed is cut: its folder, then its filter (§4.1). */
function splitFolder(query: string): [folder: string, filter: string] {
  if (/(^|\/)\.\.?$/.test(query)) return [`${query}/`, ''];
  const at = query.lastIndexOf('/') + 1;
  return [query.slice(0, at), query.slice(at)];
}

/**
 * `Mod+U` (§4): the query in the other mode, and the folder to come back to.
 * The filter is searched everywhere, what was searched filters `folder`; a
 * part of a path starts at the root.
 */
export function switchMode(
  query: string,
  search: boolean,
  folder: string,
): { query: string; folder: string } {
  const headings = query.startsWith('@');
  if (search) {
    if (headings) return { query: folder, folder };
    return { query: query.includes('/') ? query : folder + query, folder };
  }
  if (headings) return { query: '', folder };
  const [from, filter] = splitFolder(query);
  return { query: asQuery(filter), folder: from };
}

/** The query showing a file in its folder, or the folder alone. */
export function placeQuery(p: { dir: string; file: string | null; listed: boolean }): string {
  const folder = folderQuery(p.dir);
  // Hidden by the rules: only its whole path shows it (§4.1).
  if (p.file === null || p.listed) return folder;
  return asQuery(folder + p.file.slice(p.file.lastIndexOf('/') + 1));
}

/**
 * What the most recent past query of the same mode starting with `query` adds
 * to it (§9.2); `''`: nothing to suggest. Paths browsed are kept with a
 * leading `/`, searches without.
 */
export function suggest(history: readonly string[], query: string, search: boolean): string {
  const typed = query.replace(/^\.?\/+/, '');
  if (typed === '' || query.startsWith('@')) return '';
  const start = search ? typed : `/${typed}`;
  const n = start.length;
  const found = history.find(
    (h) => h.length > n && h.slice(0, n).toLowerCase() === start.toLowerCase(),
  );
  return found?.slice(n) ?? '';
}

/** `Alt+→`: the part of a suggestion up to its next `/`, included. */
export function nextSegment(suggestion: string): string {
  return /^\/*[^/]*\/?/.exec(suggestion)?.[0] ?? '';
}

/** What a file opened or created leaves in the past queries; `''`: nothing. */
export function pastQuery(q: ParsedQuery, path: string): string {
  if (q.mode === 'path') return `/${path}`;
  return q.mode === 'fuzzy' ? q.text.trim() : '';
}

/** `Ctrl+W`: without the last path segment or word, as in a shell. */
export function deleteSegment(text: string): string {
  return text.replace(/[^/ ]*[/ ]*$/, '');
}

const nfc = (s: string): string => s.normalize('NFC');

/** The longest common prefix, ignoring case, spelled as in the first name. */
export function commonPrefix(names: readonly string[]): string {
  // Composed: file names may hold `é` as two characters (macOS).
  const [first = [], ...others] = names.map((n) => Array.from(nfc(n)));
  let n = first.length;
  for (const other of others) {
    let k = 0;
    while (k < n && first[k]?.toLowerCase() === other[k]?.toLowerCase()) k++;
    n = k;
  }
  return first.slice(0, n).join('');
}

interface Named {
  name: string;
  isDir: boolean;
}

/**
 * `Tab` in Path mode (§9.1): the filter extended to what the entries share, a
 * single folder entered, else the selected entry completed. `null`: nothing.
 */
export function complete(
  text: string,
  filter: string,
  entries: readonly Named[],
  selected: Named | null,
): string | null {
  const [folder] = splitFolder(text);
  const only = entries.length === 1 ? entries[0] : undefined;
  if (only?.isDir) return asQuery(`${folder}${only.name}/`);
  const shared = commonPrefix(entries.map((e) => e.name));
  const typed = nfc(filter);
  if (shared.length > typed.length && shared.toLowerCase().startsWith(typed.toLowerCase()))
    return asQuery(folder + shared);
  if (!selected) return null;
  return asQuery(`${folder}${selected.name}${selected.isDir ? '/' : ''}`);
}

/** A stretch of a text, `[start, end)` in UTF-16 units. */
export type Span = readonly [number, number];

export interface Piece {
  text: string;
  hit: boolean;
}

/** `at` moved past what can't be cut off: combining marks, half a pair. */
function boundary(text: string, at: number): number {
  let i = at;
  while (i > 0 && i < text.length && /^[\p{M}\u{dc00}-\u{dfff}]/u.test(text.slice(i))) i++;
  return i;
}

/** `text.slice(from, to)` cut into matched and plain pieces (sorted `spans`). */
export function pieces(text: string, spans: readonly Span[], from = 0, to = text.length): Piece[] {
  const out: Piece[] = [];
  const push = (a: number, b: number, hit: boolean): void => {
    if (b > a) out.push({ text: text.slice(a, b), hit });
  };
  let at = from;
  for (const [start, end] of spans) {
    const a = Math.min(Math.max(start, at), to);
    const b = Math.min(Math.max(boundary(text, end), a), to);
    push(at, a, false);
    push(a, b, true);
    at = Math.max(at, b);
  }
  push(at, to, false);
  return out;
}

/**
 * Where a folder path is cut in its middle when it doesn't fit: the last
 * folder stays whole, what is before it gets the `…` (`finder.css`).
 */
export function middleCut(path: string): number {
  const at = path.lastIndexOf('/');
  return at > 0 ? at : path.length;
}

export type IconKind = 'folder' | 'markdown' | 'text' | 'code' | 'image' | 'other';

const ICONS: Partial<Record<string, IconKind>> = {};
for (const [kind, exts] of [
  ['markdown', 'md markdown mdown mkd mdx'],
  ['text', 'txt log csv tsv rst org tex'],
  ['image', 'png jpg jpeg gif svg webp avif heic bmp ico tiff'],
  [
    'code',
    'js mjs cjs ts tsx jsx json jsonc css scss html xml vue svelte py rb rs go java kt swift ' +
      'c h cc cpp hpp cs php sh bash zsh fish sql toml yaml yml ini lua r',
  ],
] as const)
  for (const ext of exts.split(' ')) ICONS[ext] = kind;

export function iconKind(name: string, isDir: boolean): IconKind {
  if (isDir) return 'folder';
  const ext = /[^.].*\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
  return (Object.hasOwn(ICONS, ext) && ICONS[ext]) || 'other';
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  let v = bytes / 1024;
  let unit = 0;
  while (v >= 1024 && unit < 3) {
    v /= 1024;
    unit++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${['KB', 'MB', 'GB', 'TB'][unit]}`;
}

export type Action =
  | 'next'
  | 'previous'
  | 'jumpDown'
  | 'jumpUp'
  | 'pageDown'
  | 'pageUp'
  | 'open'
  | 'openWindow'
  | 'create'
  | 'complete'
  | 'into'
  | 'up'
  /** Arrows: an action only with the caret at the end of the field. */
  | 'right'
  | 'left'
  | 'deleteSegment'
  /** Browse ↔ search. */
  | 'switchMode'
  | 'toggleAll'
  | 'openFolder'
  | 'currentFolder'
  /** The suggestion (§9.2), whole or up to its next `/`. */
  | 'lineEnd'
  | 'acceptSegment'
  | 'close'
  /** Taken from everyone else, does nothing. */
  | 'nothing';

const CTRL: Partial<Record<string, Action>> = {
  j: 'next',
  n: 'next',
  k: 'previous',
  p: 'previous',
  l: 'into',
  h: 'up',
  w: 'deleteSegment',
  u: 'switchMode',
  g: 'currentFolder',
  e: 'lineEnd',
};

const PLAIN: Partial<Record<string, Action>> = {
  ArrowDown: 'next',
  ArrowUp: 'previous',
  PageDown: 'pageDown',
  PageUp: 'pageUp',
  Enter: 'open',
  Tab: 'complete',
  ArrowRight: 'right',
  ArrowLeft: 'left',
  End: 'lineEnd',
  Escape: 'close',
};

/** The finder's key (§9) an event stands for; `null`: not one of them. */
export function keyAction(e: KeyEventLike, mac: boolean): Action | null {
  const s = eventStroke(e, mac);
  if (!s || isAltGrText(e, mac)) return null;
  if (s.alt)
    return s.key === 'ArrowRight' && !s.ctrl && !s.meta && !s.shift ? 'acceptSegment' : null;
  if (s.ctrl && !s.meta) {
    // The character, whatever `Shift` it takes (AZERTY).
    if (s.char === '.') return 'toggleAll';
    if (s.kind === 'letter' && !s.shift && CTRL[s.key]) return CTRL[s.key] ?? null;
  }
  if (!s.ctrl && !s.meta) {
    if (!s.shift) return (s.kind === 'named' && PLAIN[s.key]) || null;
    return s.key === 'Tab' ? 'nothing' : null; // the focus stays in the field
  }
  if (mac ? s.ctrl : s.meta) return null;
  // `Mod` from here.
  if (s.key === 'Enter') return s.shift ? 'openWindow' : 'create';
  if (s.shift) return null;
  if (s.key === 'ArrowDown') return 'jumpDown';
  if (s.key === 'ArrowUp') return 'jumpUp';
  if (s.kind !== 'letter') return null;
  if (s.key === 'o') return 'openFolder';
  if (s.key === 'u') return 'switchMode';
  // `Mod+P` again: the current file's folder (`Ctrl+P` is `previous` off macOS).
  return mac && s.key === 'p' ? 'currentFolder' : null;
}
