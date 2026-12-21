/**
 * Tab labels (EDITOR_SPEC §4.1): the file name, disambiguated by the shortest
 * distinct parent path when tabs share a name (`a/README.md`, `b/README.md`);
 * `Untitled-N` for new buffers; `name (on disk)` for a disk version (§4.4);
 * its title for a text made by pome (§11).
 */

export interface LabelSource {
  id: string;
  path: string | null;
  /** N of `Untitled-N` (untitled tabs). */
  untitled: number;
  /** A disk version's file (§4.4). */
  diskOf?: string | null;
  /** The name of a text made by pome (`Default Settings`, §11). */
  title?: string | null;
}

const segments = (path: string): string[] => path.split(/[/\\]/).filter(Boolean);

export const baseName = (path: string): string => segments(path).at(-1) ?? path;

/** Label of every tab, by id. */
export function tabLabels(tabs: readonly LabelSource[]): Map<string, string> {
  const labels = new Map<string, string>();
  const byName = new Map<string, { id: string; parts: string[] }[]>();
  for (const t of tabs) {
    if (t.title) labels.set(t.id, t.title);
    else if (t.diskOf) labels.set(t.id, `${baseName(t.diskOf)} (on disk)`);
    else if (!t.path) labels.set(t.id, `Untitled-${t.untitled}`);
    else {
      const parts = segments(t.path);
      const name = parts.at(-1) ?? t.path;
      const group = byName.get(name) ?? [];
      group.push({ id: t.id, parts });
      byName.set(name, group);
    }
  }
  for (const [name, group] of byName) {
    for (const t of group) {
      const others = group.filter((o) => o !== t && o.parts.join('/') !== t.parts.join('/'));
      if (!others.length) {
        labels.set(t.id, name);
        continue;
      }
      // The fewest parent folders that no other tab of that name ends with.
      let depth = 1;
      const suffix = (parts: string[], d: number): string => parts.slice(-1 - d, -1).join('/');
      while (
        depth < t.parts.length - 1 &&
        others.some((o) => suffix(o.parts, depth) === suffix(t.parts, depth))
      )
        depth++;
      const parent = suffix(t.parts, depth);
      labels.set(t.id, parent ? `${parent}/${name}` : name);
    }
  }
  return labels;
}

/** The smallest N ≥ 1 not used by an open untitled tab. */
export function nextUntitled(used: Iterable<number>): number {
  const taken = new Set(used);
  let n = 1;
  while (taken.has(n)) n++;
  return n;
}

/** `path` relative to `root` when inside it (window root, §4.1), else its file name. */
export function relativeTo(root: string, path: string): string {
  const r = root.replace(/[\\/]+$/, '');
  if (r && (path.startsWith(`${r}/`) || path.startsWith(`${r}\\`))) return path.slice(r.length + 1);
  return baseName(path);
}
