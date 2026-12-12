/**
 * App-wide color theme (EDITOR_SPEC §10, RENDERING_SPEC §3): one list,
 * `system` (GitHub light or dark, following the OS) and four fixed themes,
 * for the window chrome, the editor and the preview. An entry resolves to
 * an appearance and a palette: the shell's colors are CSS variables keyed on
 * `<html data-theme data-palette>`; the preview applies the same theme
 * inside its iframe (`preview/theme.ts`).
 */

export type ThemeName =
  'system' | 'github-light' | 'github-dark' | 'solarized-light' | 'solarized-dark';
export type Appearance = 'light' | 'dark';
export type Palette = 'github' | 'solarized';
/**
 * How the preview's stylesheets take the theme (`preview/theme.ts`): `auto`
 * keeps their `prefers-color-scheme` rules (`system`), `light` / `dark`
 * force one side.
 */
export type ThemeMode = 'auto' | Appearance;

/** The list, in the order `theme.cycle` steps through (§10). */
export const THEMES: readonly ThemeName[] = [
  'system',
  'github-light',
  'github-dark',
  'solarized-light',
  'solarized-dark',
];

export const THEME_LABEL: Record<ThemeName, string> = {
  system: 'System',
  'github-light': 'GitHub Light',
  'github-dark': 'GitHub Dark',
  'solarized-light': 'Solarized Light',
  'solarized-dark': 'Solarized Dark',
};

/** Command ids choosing one entry (palette, status bar menu). */
export const THEME_COMMAND: Record<ThemeName, string> = {
  system: 'theme.system',
  'github-light': 'theme.githubLight',
  'github-dark': 'theme.githubDark',
  'solarized-light': 'theme.solarizedLight',
  'solarized-dark': 'theme.solarizedDark',
};

export function isThemeName(v: unknown): v is ThemeName {
  return typeof v === 'string' && (THEMES as readonly string[]).includes(v);
}

/** Cycle order of §10: system → GitHub light / dark → Solarized light / dark → system. */
export function nextTheme(name: ThemeName): ThemeName {
  return THEMES[(THEMES.indexOf(name) + 1) % THEMES.length] as ThemeName;
}

/** An entry's appearance and palette; `system` with the OS side. */
export function resolveTheme(
  name: ThemeName,
  osDark: boolean,
): { appearance: Appearance; palette: Palette; mode: ThemeMode } {
  if (name === 'system') {
    const appearance = osDark ? 'dark' : 'light';
    return { appearance, palette: 'github', mode: 'auto' };
  }
  const [palette, appearance] = name.split('-') as [Palette, Appearance];
  return { appearance, palette, mode: appearance };
}

export type ThemeListener = (mode: ThemeMode, appearance: Appearance, palette: Palette) => void;

export class Theme {
  private readonly os = matchMedia('(prefers-color-scheme: dark)');
  private readonly listeners: ThemeListener[] = [];

  /** `name` = the `theme` setting, set again once the settings arrive. */
  constructor(public name: ThemeName = 'system') {
    // Live OS changes for `system` (§3).
    this.os.addEventListener('change', () => {
      if (this.name === 'system') this.apply();
    });
    this.apply();
  }

  private get resolved(): ReturnType<typeof resolveTheme> {
    return resolveTheme(this.name, this.os.matches);
  }

  get appearance(): Appearance {
    return this.resolved.appearance;
  }

  get palette(): Palette {
    return this.resolved.palette;
  }

  /** `auto` for `system` (the stylesheets' own media rules), else the appearance. */
  get mode(): ThemeMode {
    return this.resolved.mode;
  }

  /** Applies an entry (from the `theme` setting, or a toggle that also writes it). */
  set(name: ThemeName): void {
    if (name === this.name) return;
    this.name = name;
    this.apply();
  }

  /** Called now and on every change. */
  subscribe(f: ThemeListener): void {
    this.listeners.push(f);
    f(this.mode, this.appearance, this.palette);
  }

  private apply(): void {
    const { appearance: a, palette: p, mode } = this.resolved;
    const root = document.documentElement;
    root.dataset.theme = a;
    root.dataset.palette = p;
    root.style.colorScheme = a;
    for (const f of this.listeners) f(mode, a, p);
  }
}
