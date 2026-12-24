/**
 * The generated stylesheets (`npm run gen:themes`), from `colors.ts`: every
 * theme but GitHub, under `<html data-palette data-theme>`. Used by
 * `themes.test.ts` only, which writes them and fails when they are stale.
 */
import type { Appearance } from '../theme';
import { COLORS, type CustomPalette, type ThemeColors } from './colors';
import { alpha, themeTokens, type ThemeTokens } from './tokens';

const HEADER =
  '/* Generated from app/src/themes/colors.ts by `npm run gen:themes`: do not edit. */\n';

const block = (selector: string, lines: string[]): string =>
  `${selector} {\n${lines.map((l) => `  ${l};\n`).join('')}}\n`;

const vars = (tokens: Record<string, string>): string[] =>
  Object.entries(tokens).map(([k, v]) => `--${k}: ${v}`);

function each(f: (root: string, t: ThemeTokens, c: ThemeColors, a: Appearance) => string): string {
  const out: string[] = [];
  for (const [palette, sides] of Object.entries(COLORS) as [
    CustomPalette,
    Record<Appearance, ThemeColors>,
  ][])
    for (const a of ['light', 'dark'] as const)
      out.push(
        f(
          `:root[data-palette='${palette}'][data-theme='${a}']`,
          themeTokens(sides[a], a),
          sides[a],
          a,
        ),
      );
  return HEADER + out.join('');
}

/**
 * Code blocks: the roles of highlight.js's base16 themes. In `:where()`: the
 * preview's own rules (`mdv.css`) win, as over `hljs-github.css`.
 */
function code(root: string, { fg, comment, tag, selection }: ThemeTokens['code'], c: ThemeColors) {
  const rule = (classes: string, ...lines: string[]): string =>
    block(
      classes
        .split(', ')
        .map((x) => `:where(${root}) ${x}`)
        .join(',\n'),
      lines,
    );
  return [
    rule('pre code.hljs', 'display: block', 'overflow-x: auto', 'padding: 1em'),
    rule('code.hljs', 'padding: 3px 5px'),
    rule('.hljs', `color: ${fg}`, `background: ${c.bg}`),
    selection
      ? rule(
          '.hljs::selection, .hljs ::selection',
          `background-color: ${selection.bg}`,
          `color: ${selection.fg}`,
        )
      : '',
    rule('.hljs-comment', `color: ${comment}`),
    rule('.hljs-tag', `color: ${tag}`),
    rule('.hljs-subst, .hljs-punctuation, .hljs-operator', `color: ${fg}`),
    rule('.hljs-operator', 'opacity: 0.7'),
    rule(
      '.hljs-bullet, .hljs-variable, .hljs-template-variable, .hljs-selector-tag, .hljs-name, .hljs-deletion',
      `color: ${c.red}`,
    ),
    rule(
      '.hljs-symbol, .hljs-number, .hljs-link, .hljs-attr, .hljs-variable.constant_, .hljs-literal',
      `color: ${c.orange}`,
    ),
    rule('.hljs-title, .hljs-class .hljs-title, .hljs-title.class_', `color: ${c.yellow}`),
    rule('.hljs-strong', 'font-weight: bold', `color: ${c.yellow}`),
    rule(
      '.hljs-code, .hljs-addition, .hljs-title.class_.inherited__, .hljs-string',
      `color: ${c.green}`,
    ),
    rule(
      '.hljs-built_in, .hljs-doctag, .hljs-quote, .hljs-keyword.hljs-atrule, .hljs-regexp',
      `color: ${c.cyan}`,
    ),
    rule(
      '.hljs-function .hljs-title, .hljs-attribute, .ruby .hljs-property, .hljs-title.function_, .hljs-section',
      `color: ${c.blue}`,
    ),
    rule('.hljs-type, .hljs-template-tag, .diff .hljs-meta, .hljs-keyword', `color: ${c.purple}`),
    rule('.hljs-emphasis', `color: ${c.purple}`, 'font-style: italic'),
    rule('.hljs-meta, .hljs-meta .hljs-keyword, .hljs-meta .hljs-string', `color: ${c.pink}`),
    rule('.hljs-meta .hljs-keyword, .hljs-meta-keyword', 'font-weight: bold'),
  ].join('');
}

/** Path from the repository's root → contents. */
export function stylesheets(): Record<string, string> {
  return {
    'app/src/themes/shell.gen.css': each((root, t) => block(root, vars(t.shell))),
    'app/src/themes/rich.gen.css': each((root, t) => block(`${root} .cm-rich`, vars(t.rich))),
    'app/preview/css/themes.gen.css': each((root, t, c, a) =>
      [
        block(root, vars(t.page)),
        block(`${root} .markdown-body`, [`color-scheme: ${a}`, ...vars(t.body)]),
        block(`${root} .markdown-body ::selection`, [`background-color: ${alpha(c.accent, 0.25)}`]),
        code(root, t.code, c),
      ].join(''),
    ),
  };
}
