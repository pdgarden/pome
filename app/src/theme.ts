/**
 * App-wide color theme (EDITOR_SPEC §10, RENDERING_SPEC §3): one list,
 * `system` (GitHub light or dark, following the OS) and fixed themes,
 * for the window chrome, the editor and the preview. An entry resolves to
 * an appearance and a palette: the shell's colors are CSS variables keyed on
 * `<html data-theme data-palette>`; the preview applies the same theme
 * inside its iframe (`preview/theme.ts`).
 */

export type Appearance = 'light' | 'dark';
/** A theme's family: `<html data-palette>`, with colors for each appearance. */
export type Palette = 'github' | 'solarized' | 'catppuccin' | 'flexoki' | 'gruvbox';

interface ThemeEntry {
  name: string;
  label: string;
  palette: Palette;
  appearance: Appearance;
  /** Id of the command choosing it. */
  command: string;
}

/**
 * The fixed themes, in the order of the list. Their colors: `themes/colors.ts`
 * (GitHub's: the stylesheets' defaults); the values allowed in the settings:
 * `THEMES` in `settings.rs`.
 */
const FIXED = [
  {
    name: 'github-light',
    label: 'GitHub Light',
    palette: 'github',
    appearance: 'light',
    command: 'theme.githubLight',
  },
  {
    name: 'github-dark',
    label: 'GitHub Dark',
    palette: 'github',
    appearance: 'dark',
    command: 'theme.githubDark',
  },
  {
    name: 'solarized-light',
    label: 'Solarized Light',
    palette: 'solarized',
    appearance: 'light',
    command: 'theme.solarizedLight',
  },
  {
    name: 'solarized-dark',
    label: 'Solarized Dark',
    palette: 'solarized',
    appearance: 'dark',
    command: 'theme.solarizedDark',
  },
  {
    name: 'catppuccin-latte',
    label: 'Catppuccin Latte',
    palette: 'catppuccin',
    appearance: 'light',
    command: 'theme.catppuccinLatte',
  },
  {
    name: 'catppuccin-mocha',
    label: 'Catppuccin Mocha',
    palette: 'catppuccin',
    appearance: 'dark',
    command: 'theme.catppuccinMocha',
  },
  {
    name: 'flexoki-light',
    label: 'Flexoki Light',
    palette: 'flexoki',
    appearance: 'light',
    command: 'theme.flexokiLight',
  },
  {
    name: 'flexoki-dark',
    label: 'Flexoki Dark',
    palette: 'flexoki',
    appearance: 'dark',
    command: 'theme.flexokiDark',
  },
  {
    name: 'gruvbox-light',
    label: 'Gruvbox Light',
    palette: 'gruvbox',
    appearance: 'light',
    command: 'theme.gruvboxLight',
  },
  {
    name: 'gruvbox-dark',
    label: 'Gruvbox Dark',
    palette: 'gruvbox',
    appearance: 'dark',
    command: 'theme.gruvboxDark',
  },
] as const satisfies readonly ThemeEntry[];

export type FixedTheme = (typeof FIXED)[number]['name'];
export type ThemeName = 'system' | FixedTheme;

/**
 * How the preview's stylesheets take the theme (`preview/theme.ts`): `auto`
 * keeps their `prefers-color-scheme` rules (`system`), `light` / `dark`
 * force one side.
 */
export type ThemeMode = 'auto' | Appearance;

/** Every entry, in the order of the settings' list (§10). */
export const THEMES: readonly ThemeName[] = ['system', ...FIXED.map((t) => t.name)];

const ENTRY = Object.fromEntries(FIXED.map((t) => [t.name, t])) as unknown as Record<
  FixedTheme,
  ThemeEntry
>;

export const themeLabel = (name: ThemeName): string =>
  name === 'system' ? 'System' : ENTRY[name].label;

/** Id of the command choosing an entry. */
export const themeCommand = (name: ThemeName): string =>
  name === 'system' ? 'theme.system' : ENTRY[name].command;

export function isThemeName(v: unknown): v is ThemeName {
  return typeof v === 'string' && (THEMES as readonly string[]).includes(v);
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
  const { palette, appearance } = ENTRY[name];
  return { appearance, palette, mode: appearance };
}

/** The other side of an entry's family; of GitHub, from the side shown, for `system` (§10). */
export function otherSide(name: ThemeName, osDark: boolean): FixedTheme {
  const { palette, appearance } = resolveTheme(name, osDark);
  const other = FIXED.find((t) => t.palette === palette && t.appearance !== appearance);
  return (other ?? FIXED[0]).name;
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

  /** The theme `theme.cycle` switches to. */
  get otherSide(): FixedTheme {
    return otherSide(this.name, this.os.matches);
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
