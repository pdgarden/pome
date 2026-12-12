/**
 * Window bar (EDITOR_SPEC §4.1, §10): one status bar item per window of the
 * process, in opening order, named by its root folder (disambiguated like tab
 * labels); `Mod+3` / `Mod+4` walk it. Pure helpers; the status bar draws it.
 */
import { baseName, tabLabels } from './tab-labels';

/** One window, as Rust's `window_bar` / `windows-changed` send it. */
export interface WindowItem {
  label: string;
  /** Absolute; `''` = none. */
  root: string;
  /** The window's title (tooltip). */
  title: string;
  /** Its active tab's file (a window without a root is named by it). */
  file: string | null;
}

/** Name of every window, by label: its root folder, else its active file. */
export function windowNames(items: readonly WindowItem[]): Map<string, string> {
  const rooted = items.filter((w) => w.root);
  const labels = tabLabels(rooted.map((w) => ({ id: w.label, path: w.root, untitled: 0 })));
  const names = new Map<string, string>();
  for (const w of items)
    names.set(w.label, labels.get(w.label) ?? (w.file ? baseName(w.file) : 'Untitled'));
  return names;
}

/** The window after (`1`) or before (`-1`) `current`, wrapping; `null` with one window. */
export function stepWindow(
  items: readonly WindowItem[],
  current: string,
  step: 1 | -1,
): string | null {
  if (items.length < 2) return null;
  const at = items.findIndex((w) => w.label === current);
  if (at < 0) return null;
  return items[(at + step + items.length) % items.length]?.label ?? null;
}

/**
 * The items shown when only `capacity` fit (§10): a run of them around the
 * current one (`at`), which is always in it. `[start, end)`.
 */
export function visibleRange(n: number, at: number, capacity: number): [number, number] {
  const cap = Math.max(1, Math.floor(capacity));
  if (cap >= n) return [0, n];
  const start = Math.min(Math.max(0, at - Math.floor((cap - 1) / 2)), n - cap);
  return [start, start + cap];
}
