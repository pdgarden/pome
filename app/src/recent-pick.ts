/** Open Recent (`Mod+R`, EDITOR_SPEC §4.2). Loaded on first use. */
import { quickPick } from './quick-pick';

/** `~/x` for a path under `home`. */
export function tilde(path: string, home: string): string {
  const h = home.replace(/\/$/, '');
  if (!h) return path;
  return path === h ? '~' : path.startsWith(`${h}/`) ? `~${path.slice(h.length)}` : path;
}

/**
 * The recent files (most recent first), the name then its folder relative to
 * home; `Mod+Enter` = a new window.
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
      className: 'recent-pick',
      mac: o.mac,
      modEnter: (v) => ({ ...v, newWindow: true }),
      restoreFocus: o.restoreFocus,
    },
  );
}
