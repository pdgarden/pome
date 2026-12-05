/**
 * Quick Open (`Mod+P`, EDITOR_SPEC §4.3): the markdown files under the
 * window's root, streamed from the Rust walk (`quick_open.rs`, cached per
 * root), fuzzy matched on the relative path (`path-fuzzy.ts`). Empty query:
 * open tabs, then recently opened files, then the rest. `name:42[:7]` opens
 * at a line; `@` lists the current file's headings (go to heading, §5.6).
 * `Enter` opens in a tab (§4.2), `Mod+Enter` in a new window; the footer
 * entry "Open Other Folder…" changes the root. Loaded on first use.
 */
import { type PathHit, PathFilter } from './path-fuzzy';
import { rank } from './fuzzy';
import { perfLog } from './perf';
import { headingItems } from './goto';
import type { SourceHeading } from './headings';
import { quickPick, type QuickPickItem } from './quick-pick';

/** Rows drawn at most (the list scrolls; more is typing). */
export const SHOWN = 100;

export type Choice =
  | { kind: 'file'; rel: string; line: number | null; col: number | null; newWindow: boolean }
  | { kind: 'heading'; heading: SourceHeading }
  | { kind: 'folder' }
  | { kind: 'none' };

export interface ParsedQuery {
  mode: 'file' | 'heading';
  text: string;
  line: number | null;
  col: number | null;
}

/** `name`, `name:42`, `name:42:7`, `:42` (the active file), `@heading`. */
export function parseQuery(query: string): ParsedQuery {
  if (query.startsWith('@'))
    return { mode: 'heading', text: query.slice(1), line: null, col: null };
  const m = /^(.*?):(\d+)(?::(\d+))?\s*$/.exec(query);
  if (!m) return { mode: 'file', text: query, line: null, col: null };
  return {
    mode: 'file',
    text: m[1] ?? '',
    line: Number(m[2]),
    col: m[3] === undefined ? null : Number(m[3]),
  };
}

/** `docs/a.md` → [`a.md`, `docs`]. */
function split(rel: string): [name: string, dir: string] {
  const at = rel.lastIndexOf('/');
  return at < 0 ? [rel, ''] : [rel.slice(at + 1), rel.slice(0, at)];
}

export interface FileRows {
  /** Relative paths of the open tabs under the root. */
  open: ReadonlySet<string>;
  /** Relative paths of recent files under the root, most recent first. */
  recent: readonly string[];
}

function fileItem(
  rel: string,
  q: ParsedQuery,
  rows: FileRows,
  positions: readonly number[] = [],
): QuickPickItem<Choice> {
  const [name, dir] = split(rel);
  const nameStart = rel.length - name.length;
  return {
    label: name,
    description: dir,
    highlights: positions.filter((p) => p >= nameStart).map((p) => p - nameStart),
    descriptionHighlights: positions.filter((p) => p < nameStart - 1),
    tag: rows.open.has(rel) ? 'open' : undefined,
    value: { kind: 'file', rel, line: q.line, col: q.col, newWindow: false },
  };
}

/**
 * The rows for an empty query: open tabs, recent files, then the walk's
 * order; at most `limit`.
 */
export function emptyQueryRows(
  all: readonly string[],
  rows: FileRows,
  q: ParsedQuery,
  limit: number,
): QuickPickItem<Choice>[] {
  const out: QuickPickItem<Choice>[] = [];
  const seen = new Set<string>();
  const push = (rel: string, tag?: string): void => {
    if (seen.has(rel) || out.length >= limit) return;
    seen.add(rel);
    const item = fileItem(rel, q, rows);
    if (tag && !item.tag) item.tag = tag;
    out.push(item);
  };
  for (const rel of rows.open) push(rel);
  for (const rel of rows.recent) push(rel, 'recent');
  for (const rel of all) {
    if (out.length >= limit) break;
    push(rel);
  }
  return out;
}

/** Rows for a query: best matches first. */
export function queryRows(
  hits: readonly PathHit[],
  rows: FileRows,
  q: ParsedQuery,
): QuickPickItem<Choice>[] {
  return hits.map((h) => fileItem(h.entry.path, q, rows, h.match.positions));
}

export interface QuickOpenHost {
  mac: boolean;
  /**
   * Starts the stream of the root's files; returns the root. `onMsg` gets
   * `reset` / `files` / `done`.
   */
  list: (onMsg: (m: StreamMsg) => void) => Promise<string>;
  stop: () => void;
  /** Absolute paths of the window's tabs. */
  openPaths: () => string[];
  /** Absolute paths of recently opened files. */
  recent: () => Promise<string[]>;
  /** The active document's headings (`@`), or `null` without an editor. */
  headings: () => SourceHeading[] | null;
  restoreFocus: () => void;
}

export type StreamMsg =
  | { kind: 'reset' }
  | { kind: 'files'; files: string[] }
  | { kind: 'done'; truncated: boolean; count: number };

/** `path` relative to `root` (`/`-separated), or `null` outside it. */
export function relativeTo(root: string, path: string): string | null {
  const r = root.endsWith('/') ? root : `${root}/`;
  return path.startsWith(r) ? path.slice(r.length) : null;
}

/** Shows Quick Open; the choice (the focus is back), or `none`. */
export async function quickOpen(
  host: QuickOpenHost,
  initialQuery = '',
): Promise<{ choice: Choice; root: string }> {
  const filter = new PathFilter();
  const order: string[] = [];
  let done = false;
  let truncated = false;
  let refresh: () => void = () => undefined;
  let root = '';
  let rows: FileRows = { open: new Set(), recent: [] };
  const onMsg = (m: StreamMsg): void => {
    if (m.kind === 'reset') {
      filter.set([]);
      order.length = 0;
      done = false;
    } else if (m.kind === 'files') {
      filter.add(m.files);
      for (const f of m.files) order.push(f);
    } else {
      done = true;
      truncated = m.truncated;
    }
    refresh();
  };
  const [listedRoot, recent] = await Promise.all([host.list(onMsg), host.recent()]);
  root = listedRoot;
  const rel = (paths: readonly string[]): string[] =>
    paths.flatMap((p) => relativeTo(root, p) ?? []);
  rows = { open: new Set(rel(host.openPaths())), recent: rel(recent) };

  const footer = (): QuickPickItem<Choice> => ({
    label: 'Open Other Folder…',
    description: truncated
      ? `${root} · first ${filter.size.toLocaleString('en')} files only`
      : root,
    tag: done ? undefined : 'loading…',
    value: { kind: 'folder' },
  });

  const source = (query: string): QuickPickItem<Choice>[] => {
    const q = parseQuery(query);
    if (q.mode === 'heading') {
      const hs = host.headings();
      if (!hs?.length)
        return [{ label: 'No headings in the current file', value: { kind: 'none' } }];
      const items = headingItems(hs);
      return rank(items, q.text, (i) => i.label).map(({ item, match }) => ({
        ...item,
        highlights: match.positions,
        value: { kind: 'heading', heading: item.value },
      }));
    }
    const t0 = performance.now();
    const files = q.text.trim()
      ? queryRows(filter.filter(q.text, SHOWN), rows, q)
      : emptyQueryRows(order, rows, q, SHOWN);
    const ms = performance.now() - t0;
    if (ms > 16) console.warn(`quick open filter ${ms.toFixed(1)} ms (${filter.size} files)`);
    if (q.text)
      perfLog(`quick open · filter ${ms.toFixed(1)} ms · ${filter.size} files · "${q.text}"`);
    return [...files, footer()];
  };

  const choice = await quickPick<Choice>(source, {
    placeholder: 'Search files by name (append :line, or start with @ for headings)',
    title: 'Quick Open',
    className: 'quick-open',
    mac: host.mac,
    restoreFocus: host.restoreFocus,
    modEnter: (v) => (v.kind === 'file' ? { ...v, newWindow: true } : v),
    onShow: (c) => {
      refresh = c.refresh;
      // Files may have streamed in while the module and the pick loaded.
      c.refresh();
    },
    initialQuery,
  });
  host.stop();
  return { choice: choice ?? { kind: 'none' }, root };
}

/** `~/x` for a path under `home`. */
export function tilde(path: string, home: string): string {
  const h = home.replace(/\/$/, '');
  return h && path.startsWith(`${h}/`) ? `~${path.slice(h.length)}` : path;
}

/**
 * Open Recent (`Mod+R`, §4.2): the recent files (most recent first), the
 * name then its folder relative to home; `Mod+Enter` = a new window.
 */
export function recentPick(
  files: readonly string[],
  o: { home: string; open: ReadonlySet<string>; mac: boolean; restoreFocus: () => void },
): Promise<{ path: string; newWindow: boolean } | undefined> {
  return quickPick(
    files.map((path) => {
      const at = path.lastIndexOf('/');
      return {
        label: path.slice(at + 1),
        description: tilde(path.slice(0, Math.max(at, 0)), o.home),
        tag: o.open.has(path) ? 'open' : undefined,
        value: { path, newWindow: false as boolean },
      };
    }),
    {
      placeholder: `Open a recent file (${o.mac ? '⌘↩' : 'Ctrl+Enter'}: in a new window)`,
      title: 'Open Recent',
      matchOn: 'all',
      className: 'quick-open',
      mac: o.mac,
      modEnter: (v) => ({ ...v, newWindow: true }),
      restoreFocus: o.restoreFocus,
    },
  );
}
