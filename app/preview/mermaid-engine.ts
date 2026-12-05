/**
 * Mermaid, behind the `MermaidEngine` interface (lazy chunk, see
 * `mermaid.ts`). `render` returns the SVG as a string (cached by the
 * feature); Mermaid lays it out in a temporary node of its own, so the
 * preview's boxes don't need to be visible.
 *
 * `securityLevel: 'strict'` (EDITOR_SPEC §7): no HTML labels, no click
 * callbacks, and Mermaid sanitizes the SVG; a diagram's `%%{init}%%`
 * directive can't change it (Mermaid's `secure` keys).
 */
import mermaid from 'mermaid';
import type { MermaidEngine, MermaidTheme } from './mermaid';

let current: MermaidTheme | null = null;

/** Ethan Schoonover's Solarized values. */
const SOL = {
  base03: '#002b36',
  base02: '#073642',
  base01: '#586e75',
  base00: '#657b83',
  base0: '#839496',
  base1: '#93a1a1',
  base2: '#eee8d5',
  base3: '#fdf6e3',
  yellow: '#b58900',
  orange: '#cb4b16',
  red: '#dc322f',
  magenta: '#d33682',
  violet: '#6c71c4',
  blue: '#268bd2',
  cyan: '#2aa198',
  green: '#859900',
};

/**
 * Mermaid's `base` theme with Solarized `themeVariables` (RENDERING_SPEC §3):
 * the variables the flowchart, sequence, class, state and gantt diagrams read
 * (`base` derives the rest from them).
 */
export function solarizedVariables(dark: boolean): Record<string, string | boolean> {
  const bg = dark ? SOL.base03 : SOL.base3;
  const box = dark ? SOL.base02 : SOL.base2;
  const text = dark ? SOL.base1 : SOL.base02;
  const line = dark ? SOL.base0 : SOL.base01;
  const border = dark ? SOL.base01 : SOL.base1;
  return {
    darkMode: dark,
    background: bg,
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    primaryColor: box,
    primaryTextColor: text,
    primaryBorderColor: border,
    secondaryColor: dark ? '#0b3c48' : '#e6dfc8',
    secondaryTextColor: text,
    secondaryBorderColor: border,
    tertiaryColor: bg,
    tertiaryTextColor: text,
    tertiaryBorderColor: border,
    lineColor: line,
    textColor: text,
    mainBkg: box,
    nodeBorder: border,
    clusterBkg: dark ? '#04313d' : '#f5efdc',
    clusterBorder: border,
    titleColor: text,
    edgeLabelBackground: bg,
    noteBkgColor: dark ? '#2f3a1b' : '#f6ecc4',
    noteTextColor: text,
    noteBorderColor: SOL.yellow,
    // Sequence diagrams.
    actorBkg: box,
    actorBorder: border,
    actorTextColor: text,
    actorLineColor: line,
    signalColor: text,
    signalTextColor: text,
    labelBoxBkgColor: box,
    labelBoxBorderColor: border,
    labelTextColor: text,
    loopTextColor: text,
    activationBkgColor: dark ? '#0b3c48' : '#e6dfc8',
    activationBorderColor: border,
    sequenceNumberColor: bg,
    // Gantt.
    sectionBkgColor: dark ? '#073642' : '#eee8d5',
    altSectionBkgColor: bg,
    sectionBkgColor2: dark ? '#0b3c48' : '#e6dfc8',
    taskBkgColor: SOL.blue,
    taskBorderColor: '#1f6fa8',
    taskTextColor: SOL.base3,
    taskTextLightColor: SOL.base3,
    taskTextOutsideColor: text,
    taskTextDarkColor: text,
    activeTaskBkgColor: SOL.cyan,
    activeTaskBorderColor: '#1f7f78',
    doneTaskBkgColor: border,
    doneTaskBorderColor: line,
    critBkgColor: SOL.red,
    critBorderColor: '#b02825',
    gridColor: border,
    todayLineColor: SOL.orange,
    // Pie, class / state and git.
    pie1: SOL.blue,
    pie2: SOL.green,
    pie3: SOL.yellow,
    pie4: SOL.orange,
    pie5: SOL.red,
    pie6: SOL.magenta,
    pie7: SOL.violet,
    pie8: SOL.cyan,
    pieTitleTextColor: text,
    pieSectionTextColor: SOL.base3,
    pieLegendTextColor: text,
    pieStrokeColor: bg,
    git0: SOL.blue,
    git1: SOL.green,
    git2: SOL.yellow,
    git3: SOL.orange,
    git4: SOL.red,
    git5: SOL.magenta,
    git6: SOL.violet,
    git7: SOL.cyan,
  };
}

function configure(theme: MermaidTheme): void {
  if (theme === current) return;
  const solarized = theme === 'solarized-light' || theme === 'solarized-dark';
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: solarized ? 'base' : theme,
    ...(solarized ? { themeVariables: solarizedVariables(theme === 'solarized-dark') } : {}),
    // Errors are shown by the preview (source + tooltip), not as Mermaid's
    // "bomb" diagram left in the page.
    suppressErrorRendering: true,
  });
  current = theme;
}

export const engine: MermaidEngine = {
  async render(id, source, theme) {
    configure(theme);
    try {
      const { svg } = await mermaid.render(id, source);
      return svg;
    } finally {
      // Mermaid's temporary nodes (left behind on some errors).
      for (const stale of [id, `d${id}`, `i${id}`]) document.getElementById(stale)?.remove();
    }
  },
};
