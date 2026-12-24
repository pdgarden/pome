/**
 * The colors of each theme (EDITOR_SPEC §10, RENDERING_SPEC §3): the one
 * place where a theme other than GitHub is defined. `tokens.ts` derives every
 * token from them; `npm run gen:themes` writes the stylesheets. GitHub is the
 * stylesheets' own default (`shell.css`, `rich.css`, `github-markdown.css`,
 * `mdv.css`, `hljs-github.css`): `system` relies on their media rules.
 *
 * Never imported by the main bundle: Mermaid's chunk and the generator only.
 */
import type { Appearance, Palette } from '../theme';
import type { TokenOverrides } from './tokens';

export type CustomPalette = Exclude<Palette, 'github'>;

/** Every color is `#rrggbb`. */
export interface ThemeColors {
  bg: string;
  /** Bars, code blocks, table stripes. */
  ui: string;
  fg: string;
  /** Muted text: 4.5:1 or more on `bg`, as `fg` (`themes.test.ts`). */
  muted: string;
  /** Line numbers, decorations: not for text that must be read. */
  faint: string;
  /** Comments in code; `faint` when absent. */
  comment?: string;
  border: string;
  /** Links, focus. */
  accent: string;
  red: string;
  orange: string;
  yellow: string;
  green: string;
  cyan: string;
  blue: string;
  purple: string;
  pink: string;
  /** Tokens that aren't the ones `tokens.ts` derives. */
  overrides?: TokenOverrides;
}

/** Ethan Schoonover's Solarized (MIT). */
const SOLARIZED = {
  accent: '#268bd2',
  red: '#dc322f',
  orange: '#cb4b16',
  yellow: '#b58900',
  green: '#859900',
  cyan: '#2aa198',
  blue: '#268bd2',
  purple: '#6c71c4',
  pink: '#d33682',
};
const SOLARIZED_SYNTAX = {
  'syn-keyword': SOLARIZED.green,
  'syn-string': SOLARIZED.cyan,
  'syn-constant': SOLARIZED.pink,
};

export const COLORS: Record<CustomPalette, Record<Appearance, ThemeColors>> = {
  solarized: {
    light: {
      ...SOLARIZED,
      bg: '#fdf6e3',
      ui: '#eee8d5',
      fg: '#073642',
      muted: '#586e75',
      faint: '#93a1a1',
      border: '#ddd6c1',
      overrides: {
        shell: {
          ...SOLARIZED_SYNTAX,
          'syn-mark': '#839496',
          'active-line': 'rgba(60, 50, 20, 0.06)',
          selection: 'rgba(38, 139, 210, 0.28)',
          'zen-hint': '#f8f1dd',
        },
        rich: { 'rich-code-bg': 'rgba(147, 161, 161, 0.22)' },
        page: {
          'hover-bg': 'rgba(147, 161, 161, 0.2)',
          shadow: '0 6px 24px rgba(0, 43, 54, 0.14)',
        },
        code: {
          fg: '#586e75',
          comment: '#839496',
          tag: '#657b83',
          selection: { bg: '#93a1a1', fg: '#586e75' },
        },
        mermaid: {
          box2: '#e6dfc8',
          cluster: '#f5efdc',
          note: '#f6ecc4',
          taskBorder: '#1f6fa8',
          active: SOLARIZED.cyan,
          done: '#93a1a1',
          activeBorder: '#1f7f78',
          critBorder: '#b02825',
        },
      },
    },
    dark: {
      ...SOLARIZED,
      bg: '#002b36',
      ui: '#073642',
      fg: '#93a1a1',
      muted: '#839496',
      faint: '#586e75',
      border: '#1c4752',
      overrides: {
        shell: {
          ...SOLARIZED_SYNTAX,
          selection: 'rgba(38, 139, 210, 0.4)',
          'zen-hint': '#00252f',
        },
        rich: { 'rich-code-bg': 'rgba(147, 161, 161, 0.16)' },
        code: {
          comment: '#657b83',
          tag: '#839496',
          selection: { bg: '#586e75', fg: '#93a1a1' },
        },
        mermaid: {
          box2: '#0b3c48',
          cluster: '#04313d',
          note: '#2f3a1b',
          onColor: '#fdf6e3',
          taskBorder: '#1f6fa8',
          active: SOLARIZED.cyan,
          done: '#586e75',
          activeBorder: '#1f7f78',
          critBorder: '#b02825',
        },
      },
    },
  },
  /** Catppuccin (MIT, github.com/catppuccin/palette): base, mantle, text, subtext, overlay, surface. */
  catppuccin: {
    light: {
      bg: '#eff1f5',
      ui: '#e6e9ef',
      fg: '#4c4f69',
      muted: '#5c5f77',
      faint: '#8c8fa1',
      comment: '#7c7f93',
      border: '#ccd0da',
      accent: '#1e66f5',
      red: '#d20f39',
      orange: '#fe640b',
      yellow: '#df8e1d',
      green: '#40a02b',
      cyan: '#179299',
      blue: '#1e66f5',
      purple: '#8839ef',
      pink: '#ea76cb',
    },
    dark: {
      bg: '#1e1e2e',
      ui: '#181825',
      fg: '#cdd6f4',
      muted: '#a6adc8',
      faint: '#7f849c',
      comment: '#9399b2',
      border: '#313244',
      accent: '#89b4fa',
      red: '#f38ba8',
      orange: '#fab387',
      yellow: '#f9e2af',
      green: '#a6e3a1',
      cyan: '#94e2d5',
      blue: '#89b4fa',
      purple: '#cba6f7',
      pink: '#f5c2e7',
    },
  },
  /**
   * Flexoki (MIT, github.com/kepano/flexoki): paper / black, base, the 600 and 400 accents. `faint`
   * is one or two steps stronger than its own faint text (base-300 / 700), too pale for comments.
   */
  flexoki: {
    light: {
      bg: '#fffcf0',
      ui: '#f2f0e5',
      fg: '#100f0f',
      muted: '#6f6e69',
      faint: '#878580',
      border: '#dad8ce',
      accent: '#205ea6',
      red: '#af3029',
      orange: '#bc5215',
      yellow: '#ad8301',
      green: '#66800b',
      cyan: '#24837b',
      blue: '#205ea6',
      purple: '#5e409d',
      pink: '#a02f6f',
    },
    dark: {
      bg: '#100f0f',
      ui: '#1c1b1a',
      fg: '#cecdc3',
      muted: '#878580',
      faint: '#6f6e69',
      border: '#343331',
      accent: '#4385be',
      red: '#d14d41',
      orange: '#da702c',
      yellow: '#d0a215',
      green: '#879a39',
      cyan: '#3aa99f',
      blue: '#4385be',
      purple: '#8b7ec8',
      pink: '#ce5d97',
    },
  },
  /**
   * Gruvbox (MIT/X11, github.com/morhetz/gruvbox), medium contrast: faded accents on light, bright
   * ones on dark. It has no pink: purple.
   */
  gruvbox: {
    light: {
      bg: '#fbf1c7',
      ui: '#ebdbb2',
      fg: '#3c3836',
      muted: '#665c54',
      faint: '#928374',
      border: '#d5c4a1',
      accent: '#076678',
      red: '#9d0006',
      orange: '#af3a03',
      yellow: '#b57614',
      green: '#79740e',
      cyan: '#427b58',
      blue: '#076678',
      purple: '#8f3f71',
      pink: '#8f3f71',
    },
    dark: {
      bg: '#282828',
      ui: '#3c3836',
      fg: '#ebdbb2',
      muted: '#a89984',
      faint: '#928374',
      border: '#504945',
      accent: '#83a598',
      red: '#fb4934',
      orange: '#fe8019',
      yellow: '#fabd2f',
      green: '#b8bb26',
      cyan: '#8ec07c',
      blue: '#83a598',
      purple: '#d3869b',
      pink: '#d3869b',
    },
  },
};
