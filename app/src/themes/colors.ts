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
          activeBorder: '#1f7f78',
          critBorder: '#b02825',
        },
      },
    },
  },
};
