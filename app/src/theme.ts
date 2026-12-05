/**
 * App-wide theme (EDITOR_SPEC §10, RENDERING_SPEC §3): one mode, `auto` /
 * `light` / `dark`, for the window chrome, the editor and the preview, and a
 * color palette per appearance (`theme.light` / `theme.dark`: GitHub or
 * Solarized). The shell's colors are CSS variables keyed on
 * `<html data-theme data-palette>`; the preview applies the same theme
 * inside its iframe (`preview/theme.ts`).
 */

export type ThemeMode = 'auto' | 'light' | 'dark';
export type Appearance = 'light' | 'dark';
export type Palette = 'github' | 'solarized';

export const PALETTES: readonly Palette[] = ['github', 'solarized'];
export const PALETTE_LABEL: Record<Palette, string> = { github: 'GitHub', solarized: 'Solarized' };

/** The palette chosen for each appearance (settings `theme.light` / `theme.dark`). */
export interface Palettes {
  light: Palette;
  dark: Palette;
}

export function isPalette(v: unknown): v is Palette {
  return typeof v === 'string' && (PALETTES as readonly string[]).includes(v);
}

const MODES: readonly ThemeMode[] = ['auto', 'light', 'dark'];
/** Cycle order of §3: auto → light → dark. */
export function nextMode(mode: ThemeMode): ThemeMode {
  return MODES[(MODES.indexOf(mode) + 1) % MODES.length] as ThemeMode;
}

export function appearance(mode: ThemeMode, osDark: boolean): Appearance {
  return mode === 'auto' ? (osDark ? 'dark' : 'light') : mode;
}

export function isThemeMode(v: unknown): v is ThemeMode {
  return typeof v === 'string' && (MODES as readonly string[]).includes(v);
}

export type ThemeListener = (mode: ThemeMode, appearance: Appearance, palette: Palette) => void;

export class Theme {
  private readonly os = matchMedia('(prefers-color-scheme: dark)');
  private readonly listeners: ThemeListener[] = [];
  private palettes: Palettes = { light: 'github', dark: 'github' };

  /** `mode` = the `theme` setting, set again once the settings arrive. */
  constructor(public mode: ThemeMode = 'auto') {
    // Live OS changes in auto mode (§3).
    this.os.addEventListener('change', () => {
      if (this.mode === 'auto') this.apply();
    });
    this.apply();
  }

  get appearance(): Appearance {
    return appearance(this.mode, this.os.matches);
  }

  /** The palette shown now (the current appearance's). */
  get palette(): Palette {
    return this.palettes[this.appearance];
  }

  /** Applies a mode (from the `theme` setting, or a toggle that also writes it). */
  set(mode: ThemeMode, palettes: Palettes = this.palettes): void {
    if (
      mode === this.mode &&
      palettes.light === this.palettes.light &&
      palettes.dark === this.palettes.dark
    )
      return;
    this.mode = mode;
    this.palettes = { ...palettes };
    this.apply();
  }

  /** Called now and on every change. */
  subscribe(f: ThemeListener): void {
    this.listeners.push(f);
    f(this.mode, this.appearance, this.palette);
  }

  private apply(): void {
    const a = this.appearance;
    const p = this.palette;
    const root = document.documentElement;
    root.dataset.theme = a;
    root.dataset.palette = p;
    root.style.colorScheme = a;
    for (const f of this.listeners) f(this.mode, a, p);
  }
}
