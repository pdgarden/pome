/**
 * "Theme: Change Color Theme…" (EDITOR_SPEC §10): the list by side, the
 * highlighted theme shown on the window itself. Nothing is written before
 * `Enter`; `Esc`, a click outside or losing the focus brings the saved theme
 * back. Loaded on first use.
 */
import { Debouncer } from './debounce';
import { quickPick, type QuickPickItem } from './quick-pick';
import { resolveTheme, themeLabel, THEMES, type ThemeName } from './theme';

/**
 * A theme is shown once the highlight rests on it: a held arrow key doesn't
 * restyle the window (and redraw every diagram) at each row.
 */
export const PREVIEW_DELAY_MS = 60;

export interface ThemePickOptions {
  /** The setting, asked again at the end: it may change while the list is open. */
  saved: () => ThemeName;
  /** Applies a theme to this window, without writing it. */
  show: (name: ThemeName) => void;
  restoreFocus: () => void;
  mac: boolean;
}

/** System, then the light themes, then the dark ones. */
export function themeRows(): QuickPickItem<ThemeName>[] {
  const side = (appearance: 'light' | 'dark', section: string): QuickPickItem<ThemeName>[] =>
    THEMES.filter((t) => t !== 'system' && resolveTheme(t, false).appearance === appearance).map(
      (t) => ({
        label: themeLabel(t),
        // Names that don't say it (Catppuccin Latte): found by typing "light".
        description: themeLabel(t).toLowerCase().includes(appearance) ? undefined : appearance,
        section,
        value: t,
      }),
    );
  return [
    {
      label: themeLabel('system'),
      description: 'GitHub, following the OS',
      section: 'System',
      value: 'system',
    },
    ...side('light', 'Light'),
    ...side('dark', 'Dark'),
  ];
}

/** The theme to save, or `undefined`: nothing to write, the saved one is shown again. */
export async function pickTheme(o: ThemePickOptions): Promise<ThemeName | undefined> {
  let next = o.saved();
  const preview = new Debouncer(() => o.show(next), PREVIEW_DELAY_MS);
  const choice = await quickPick(themeRows(), {
    placeholder: 'Color theme',
    matchOn: 'all',
    active: o.saved(),
    restoreFocus: o.restoreFocus,
    mac: o.mac,
    onActive: (item) => {
      next = item?.value ?? o.saved();
      preview.trigger();
    },
  });
  preview.cancel();
  if (choice !== undefined && choice !== o.saved()) return choice;
  o.show(o.saved());
  return undefined;
}
