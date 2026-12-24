/**
 * Every token of a theme from its colors (`colors.ts`): the shell and the
 * editor, Rich, the preview's page and article, code blocks, Mermaid. A
 * theme's `overrides` win over what is derived here.
 */
import type { Appearance } from '../theme';
import type { ThemeColors } from './colors';

type Tokens = Record<string, string>;

/** Colors of highlight.js's base16 roles (`css.ts`). */
export interface CodeColors {
  fg: string;
  comment: string;
  tag: string;
  /** Selected code; the page's own selection when `null`. */
  selection: { bg: string; fg: string } | null;
}

/** What Mermaid needs besides the theme's colors (`mermaid.ts`). */
export interface MermaidColors {
  /** A second box color, next to `ui` (activations, gantt sections). */
  box2: string;
  cluster: string;
  note: string;
  /** Text on a colored task or pie slice. */
  onColor: string;
  taskBorder: string;
  /** Active and done tasks: Mermaid writes on them in the text color. */
  active: string;
  done: string;
  activeBorder: string;
  critBorder: string;
}

export interface TokenOverrides {
  shell?: Tokens;
  rich?: Tokens;
  page?: Tokens;
  code?: Partial<CodeColors>;
  mermaid?: Partial<MermaidColors>;
}

export interface ThemeTokens {
  /** `shell.css`: `<html>` of the app. */
  shell: Tokens;
  /** `rich.css`: `.cm-rich`. */
  rich: Tokens;
  /** `mdv.css`: `<html>` of the preview. */
  page: Tokens;
  /** `github-markdown.css`: `.markdown-body`. */
  body: Tokens;
  code: CodeColors;
  mermaid: MermaidColors;
}

const channels = (hex: string): number[] =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

/** `#rrggbb` with an opacity. */
export const alpha = (hex: string, opacity: number): string =>
  `rgba(${channels(hex).join(', ')}, ${opacity})`;

/** `a` with a share `t` of `b`. */
export function mix(a: string, b: string, t: number): string {
  const to = channels(b);
  return `#${channels(a)
    .map((v, i) =>
      Math.round(v + ((to[i] as number) - v) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/**
 * The color that gives `over` once painted at 25 % on `under`: a code line's
 * band, translucent so the selection layer below shows through.
 */
function quarter(over: string, under: string): string {
  const base = channels(under);
  const full = channels(over).map((v, i) => {
    const b = base[i] as number;
    return Math.min(255, Math.max(0, b + (v - b) * 4));
  });
  return `rgba(${full.join(', ')}, 0.25)`;
}

export function themeTokens(c: ThemeColors, appearance: Appearance): ThemeTokens {
  const dark = appearance === 'dark';
  /** The light or the dark value. */
  const by = <T>(light: T, forDark: T): T => (dark ? forDark : light);
  const o = c.overrides ?? {};
  const border70 = alpha(c.border, 0.7);

  const shell: Tokens = {
    bg: c.bg,
    fg: c.fg,
    muted: c.faint,
    'muted-fg': c.muted,
    accent: c.accent,
    // Translucent: the active line paints over the selection layer, an
    // opaque tint would hide the selection.
    'active-line': alpha(c.fg, by(0.06, 0.07)),
    selection: alpha(c.accent, by(0.22, 0.32)),
    'bracket-match': alpha(c.green, by(0.3, 0.35)),
    divider: c.border,
    'ui-bg': c.ui,
    'ui-hover': dark ? alpha(c.fg, 0.12) : alpha(c.faint, 0.25),
    'ui-active': dark ? alpha(c.fg, 0.24) : alpha(c.faint, 0.45),
    'syn-heading': c.blue,
    'syn-link': c.purple,
    'syn-code': c.cyan,
    'syn-quote': c.green,
    'syn-list': c.orange,
    'syn-mark': c.muted,
    'syn-keyword': c.purple,
    'syn-string': c.green,
    'syn-comment': c.comment ?? c.faint,
    'syn-constant': c.orange,
    'syn-function': c.blue,
    'syn-variable': c.yellow,
    'syn-tag': c.blue,
    'syn-attribute': c.yellow,
    'syn-invalid': c.red,
    'warning-bg': alpha(c.yellow, by(0.14, 0.18)),
    'warning-border': alpha(c.yellow, by(0.4, 0.45)),
    'find-match': alpha(c.yellow, by(0.28, 0.35)),
    'find-match-border': alpha(c.yellow, by(0.6, 0.7)),
    'find-current': alpha(c.orange, by(0.4, 0.55)),
    'find-scope': alpha(c.accent, by(0.08, 0.12)),
    'find-mark': c.yellow,
    'indent-guide': dark ? alpha(c.fg, 0.14) : alpha(c.muted, 0.15),
    ruler: dark ? alpha(c.fg, 0.14) : alpha(c.muted, 0.15),
    whitespace: dark ? alpha(c.muted, 0.45) : alpha(c.faint, 0.7),
    'zen-hint': dark ? mix(c.bg, '#000000', 0.14) : mix(c.bg, c.ui, 0.35),
    'alert-note': c.blue,
    'alert-tip': c.green,
    'alert-important': c.purple,
    'alert-warning': c.yellow,
    'alert-caution': c.red,
    'popup-shadow': dark
      ? '0 8px 24px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(0, 0, 0, 0.2)'
      : `0 8px 24px ${alpha(c.muted, 0.22)}, 0 1px 3px ${alpha(c.fg, 0.12)}`,
    ...o.shell,
  };

  const rich: Tokens = {
    'rich-fg': c.fg,
    'rich-muted': c.muted,
    'rich-link': c.accent,
    'rich-border': c.border,
    'rich-border-muted': border70,
    'rich-code-bg': alpha(c.fg, by(0.09, 0.13)),
    'rich-block-bg': c.ui,
    'rich-code-line-bg': quarter(c.ui, c.bg),
    ...o.rich,
  };

  const page: Tokens = {
    'page-bg': c.bg,
    fg: c.fg,
    muted: c.muted,
    accent: c.accent,
    border: c.border,
    'ui-bg': c.ui,
    'hover-bg': alpha(c.fg, by(0.08, 0.12)),
    shadow: `0 6px 24px rgba(0, 0, 0, ${by(0.14, 0.5)})`,
    ruler: alpha(c.fg, by(0.1, 0.12)),
    hit: alpha(c.yellow, by(0.35, 0.45)),
    'hit-cur': alpha(c.orange, by(0.45, 0.65)),
    'mm-text': alpha(c.fg, 0.3),
    'mm-code-text': alpha(c.fg, 0.42),
    'mm-code-bg': alpha(c.fg, by(0.06, 0.07)),
    'mm-block': alpha(c.fg, by(0.09, 0.1)),
    'mm-hit': c.yellow,
    slider: dark ? alpha(c.fg, 0.12) : alpha(c.muted, 0.14),
    'slider-hover': dark ? alpha(c.fg, 0.22) : alpha(c.muted, 0.24),
    ...o.page,
  };

  const body: Tokens = {
    'bgColor-default': c.bg,
    'bgColor-muted': c.ui,
    'bgColor-neutral-muted': rich['rich-code-bg'] as string,
    'bgColor-attention-muted': shell['warning-bg'] as string,
    'bgColor-danger-muted': alpha(c.red, by(0.1, 0.15)),
    'fgColor-default': c.fg,
    'fgColor-muted': c.muted,
    'fgColor-accent': c.accent,
    'fgColor-attention': c.yellow,
    'fgColor-danger': c.red,
    'fgColor-done': c.purple,
    'fgColor-success': c.green,
    'borderColor-default': c.border,
    'borderColor-muted': border70,
    'borderColor-neutral-muted': border70,
    'borderColor-accent-emphasis': c.accent,
    'borderColor-attention-emphasis': c.yellow,
    'borderColor-danger-emphasis': c.red,
    'borderColor-done-emphasis': c.purple,
    'borderColor-success-emphasis': c.green,
    'focus-outlineColor': c.accent,
  };

  return {
    shell,
    rich,
    page,
    body,
    code: { fg: c.fg, comment: c.comment ?? c.faint, tag: c.fg, selection: null, ...o.code },
    mermaid: {
      box2: mix(c.ui, c.border, 0.4),
      cluster: mix(c.bg, c.ui, 0.5),
      note: mix(c.bg, c.yellow, 0.18),
      onColor: c.bg,
      taskBorder: mix(c.blue, '#000000', 0.2),
      active: mix(c.bg, c.cyan, 0.3),
      done: mix(c.bg, c.faint, 0.3),
      activeBorder: c.cyan,
      critBorder: mix(c.red, '#000000', 0.2),
      ...o.mermaid,
    },
  };
}
