/** Open Recent Folder (`Mod+R`, EDITOR_SPEC §4.2). Loaded on first use. */
import { quickPick, type QuickPickItem } from './quick-pick';

/** `~/x` for a path under `home`. */
export function tilde(path: string, home: string): string {
  const h = home.replace(/\/$/, '');
  if (!h) return path;
  return path === h ? '~' : path.startsWith(`${h}/`) ? `~${path.slice(h.length)}` : path;
}

/** `recent_folders` (`recent.rs`): a folder whose window was closed. */
export interface RecentFolder {
  path: string;
  /** The tabs it reopens with. */
  tabs: number;
}

/** The name, then where it is, relative to home. */
export function recentRows(
  folders: readonly RecentFolder[],
  home: string,
): QuickPickItem<string>[] {
  return folders.map(({ path, tabs }) => {
    const at = path.lastIndexOf('/');
    return {
      label: path.slice(at + 1),
      description: tilde(path.slice(0, at) || '/', home),
      tag: tabs ? `${tabs} tab${tabs === 1 ? '' : 's'}` : undefined,
      value: path,
    };
  });
}

/** The closed folders, the last one selected: the path picked. */
export function recentPick(
  folders: readonly RecentFolder[],
  o: { home: string; mac: boolean; restoreFocus: () => void },
): Promise<string | undefined> {
  return quickPick(recentRows(folders, o.home), {
    placeholder: 'Open a recent folder',
    title: 'Open Recent Folder',
    matchOn: 'all',
    className: 'recent-pick',
    mac: o.mac,
    restoreFocus: o.restoreFocus,
  });
}
