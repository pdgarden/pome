/**
 * Mermaid's `base` theme with a theme's colors (RENDERING_SPEC §3): the
 * variables the flowchart, sequence, class, state and gantt diagrams read
 * (`base` derives the rest from them). In Mermaid's lazy chunk.
 */
import type { Appearance } from '../theme';
import { COLORS, type CustomPalette } from './colors';
import { themeTokens } from './tokens';

export function mermaidVariables(
  palette: CustomPalette,
  appearance: Appearance,
): Record<string, string | boolean> {
  const c = COLORS[palette][appearance];
  const m = themeTokens(c, appearance).mermaid;
  return {
    darkMode: appearance === 'dark',
    background: c.bg,
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    primaryColor: c.ui,
    primaryTextColor: c.fg,
    primaryBorderColor: c.faint,
    secondaryColor: m.box2,
    secondaryTextColor: c.fg,
    secondaryBorderColor: c.faint,
    tertiaryColor: c.bg,
    tertiaryTextColor: c.fg,
    tertiaryBorderColor: c.faint,
    lineColor: c.muted,
    textColor: c.fg,
    mainBkg: c.ui,
    nodeBorder: c.faint,
    clusterBkg: m.cluster,
    clusterBorder: c.faint,
    titleColor: c.fg,
    edgeLabelBackground: c.bg,
    noteBkgColor: m.note,
    noteTextColor: c.fg,
    noteBorderColor: c.yellow,
    // Sequence diagrams.
    actorBkg: c.ui,
    actorBorder: c.faint,
    actorTextColor: c.fg,
    actorLineColor: c.muted,
    signalColor: c.fg,
    signalTextColor: c.fg,
    labelBoxBkgColor: c.ui,
    labelBoxBorderColor: c.faint,
    labelTextColor: c.fg,
    loopTextColor: c.fg,
    activationBkgColor: m.box2,
    activationBorderColor: c.faint,
    sequenceNumberColor: c.bg,
    // Gantt.
    sectionBkgColor: c.ui,
    altSectionBkgColor: c.bg,
    sectionBkgColor2: m.box2,
    taskBkgColor: c.blue,
    taskBorderColor: m.taskBorder,
    taskTextColor: m.onColor,
    taskTextLightColor: m.onColor,
    taskTextOutsideColor: c.fg,
    taskTextDarkColor: c.fg,
    activeTaskBkgColor: m.active,
    activeTaskBorderColor: m.activeBorder,
    doneTaskBkgColor: m.done,
    doneTaskBorderColor: c.muted,
    critBkgColor: c.red,
    critBorderColor: m.critBorder,
    gridColor: c.faint,
    todayLineColor: c.orange,
    // Pie, class / state and git.
    pie1: c.blue,
    pie2: c.green,
    pie3: c.yellow,
    pie4: c.orange,
    pie5: c.red,
    pie6: c.pink,
    pie7: c.purple,
    pie8: c.cyan,
    pieTitleTextColor: c.fg,
    pieSectionTextColor: m.onColor,
    pieLegendTextColor: c.fg,
    pieStrokeColor: c.bg,
    git0: c.blue,
    git1: c.green,
    git2: c.yellow,
    git3: c.orange,
    git4: c.red,
    git5: c.pink,
    git6: c.purple,
    git7: c.cyan,
  };
}
