/**
 * How the source editor looks (EDITOR_SPEC §5.4): font, soft wrap at a
 * column with hanging indents for list items and quotes, line numbers,
 * rulers, indentation guides, whitespace marks, scroll past end, cursor
 * style, heading sizes, and Zen mode's centered column (§4.1). Everything
 * here is one compartment's content (`editor.ts`), rebuilt from the settings
 * on a change; per-line work is viewport-only.
 */
import { foldGutter, HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { Facet, RangeSetBuilder, type EditorState, type Extension } from '@codemirror/state';
import {
  crosshairCursor,
  Decoration,
  type DecorationSet,
  EditorView,
  highlightActiveLineGutter,
  layer,
  type LayerMarker,
  lineNumbers,
  rectangularSelection,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { slashMenu } from './insert-trigger';

export type WhitespaceMode = 'none' | 'boundary' | 'trailing' | 'all';
export type CursorBlinking = 'blink' | 'smooth' | 'solid';

/** The editor's display settings (§5.4), plus Zen mode (a window state, §4.1). */
export interface EditorDisplay {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  softWrap: boolean;
  /** Wrap column when narrower than the pane; `0` = the pane's width. */
  wrapColumn: number;
  headingSizes: boolean;
  lineNumbers: boolean;
  rulers: readonly number[];
  indentGuides: boolean;
  renderWhitespace: WhitespaceMode;
  scrollPastEnd: boolean;
  cursorBlinking: CursorBlinking;
  cursorWidth: number;
  /**
   * Zen mode (§4.1): no gutters, the text centered and wrapping at
   * `wrapColumn` even with soft wrap off (the setting itself unchanged).
   */
  zen: boolean;
  /** Zen's faint background outside the column (`zen.columnHint`). */
  zenHint: boolean;
  /**
   * The Rich view (RICH_SPEC §8, §9): the Preview's column and type, no
   * gutters, rulers, guides, whitespace marks or column selection; the
   * decorations themselves come from the Rich extension (`rich/`).
   */
  rich: boolean;
  /** Rich: `/` opens the insert picker (`rich.slashMenu`, RICH_SPEC §7). */
  slashMenu: boolean;
  /** Rich: every marker shown (`rich.revealAll`, RICH_SPEC §10). */
  revealAll: boolean;
}

/** Rich shows every marker (`rich.revealAll`): read by the Rich decorations. */
export const revealAll = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) });

/** Display defaults of §5.4 (the settings' defaults, `settings.rs`). */
export const DEFAULT_DISPLAY: EditorDisplay = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
  fontSize: 14,
  lineHeight: 1.6,
  softWrap: true,
  wrapColumn: 100,
  headingSizes: false,
  lineNumbers: true,
  rulers: [],
  indentGuides: true,
  renderWhitespace: 'trailing',
  scrollPastEnd: true,
  cursorBlinking: 'blink',
  cursorWidth: 2,
  zen: false,
  zenHint: true,
  rich: false,
  slashMenu: true,
  revealAll: false,
};

/** The Preview's body font (RENDERING_SPEC §2, `github-markdown.css`), for Rich. */
export const RICH_FONT =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji"';
/** The Preview's size, line height and text width (`mdv.css`: 17 px, 1.7, `--measure` 52em). */
export const RICH_SIZE = { fontSize: 17, lineHeight: 1.7, measure: '52em' } as const;
/** Rich's side padding (the text keeps it in a narrow pane). */
const RICH_PAD = '24px';

/** `.cm-line`'s horizontal padding (CodeMirror's base theme: 6 px left, 2 px right). */
const LINE_PAD_LEFT = 6;
const LINE_PAD = LINE_PAD_LEFT + 2;

/** Columns of a run of whitespace starting at column `col` (tabs to the next stop). */
function advance(ws: string, col: number, tabSize: number): number {
  for (const ch of ws) col = ch === '\t' ? col + tabSize - (col % tabSize) : col + 1;
  return col;
}

const LIST_PREFIX = /^[ \t]*(?:>[ \t]?)*(?:(?:[-+*]|\d{1,9}[.)])(?:[ \t]+(?:\[[ xX]\][ \t]+)?|$))?/;

/**
 * Hanging indent of a line, in columns: wrapped lines of a list item or a
 * quote start under its text (after the indentation, quote markers, list
 * marker and task box); other indented lines under their first character.
 * With a tab in the prefix, rounded down to a tab stop: the indent shifts
 * CSS tab stops, which then stay aligned.
 */
export function hangingIndent(text: string, tabSize: number): number {
  const prefix = LIST_PREFIX.exec(text)?.[0] ?? '';
  if (!prefix || prefix.length === text.length) return 0;
  const cols = advance(prefix, 0, tabSize);
  const w = prefix.includes('\t') ? cols - (cols % tabSize) : cols;
  return Math.min(w, 40);
}

export interface WsRange {
  /** Offsets in the line. */
  from: number;
  to: number;
  tab: boolean;
}

/**
 * Whitespace shown by `editor.renderWhitespace` in a line: `all` every
 * space and tab, `boundary` all but single spaces between words, `trailing`
 * only after the last non-blank character (a whitespace-only line counts).
 * Runs of spaces are one range; each tab is its own.
 */
export function whitespaceRanges(text: string, mode: WhitespaceMode): WsRange[] {
  if (mode === 'none') return [];
  const out: WsRange[] = [];
  const trailingFrom = text.length - (/[ \t]*$/.exec(text)?.[0].length ?? 0);
  const re = /[ \t]+/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const from = m.index;
    const to = from + m[0].length;
    const edge = from === 0 || to === text.length;
    if (mode === 'trailing' && to !== text.length) continue;
    if (mode === 'boundary' && !edge && m[0] === ' ') continue;
    const start = mode === 'trailing' ? Math.max(from, trailingFrom) : from;
    let i = start;
    for (let j = start; j <= to; j++) {
      if (j === to || text[j] === '\t') {
        if (j > i) out.push({ from: i, to: j, tab: false });
        if (j < to) out.push({ from: j, to: j + 1, tab: true });
        i = j + 1;
      }
    }
  }
  return out;
}

/** Width of the leading whitespace of a line, in characters (not columns). */
function leadingLength(text: string): number {
  return /^[ \t]*/.exec(text)?.[0].length ?? 0;
}

const wsSpace = Decoration.mark({ class: 'cm-ws' });
const wsTab = Decoration.mark({ class: 'cm-ws-tab' });

interface LineOptions {
  hanging: boolean;
  guides: boolean;
  whitespace: WhitespaceMode;
}

/** Hanging indents, indentation guides and whitespace marks of the visible lines. */
function lineDecorations(o: LineOptions): Extension {
  const hanging = new Map<number, Decoration>();
  const hangingDeco = (w: number): Decoration => {
    let d = hanging.get(w);
    if (!d) {
      d = Decoration.line({
        attributes: {
          style: `padding-left: calc(${w}ch + ${LINE_PAD_LEFT}px); text-indent: -${w}ch`,
        },
      });
      hanging.set(w, d);
    }
    return d;
  };
  const guide = new Map<number, Decoration>();
  const guideDeco = (unit: number): Decoration => {
    let d = guide.get(unit);
    if (!d) {
      d = Decoration.mark({
        class: 'cm-indent-guide',
        attributes: { style: `background-size: ${unit}ch 100%` },
      });
      guide.set(unit, d);
    }
    return d;
  };
  const build = (view: EditorView): DecorationSet => {
    const b = new RangeSetBuilder<Decoration>();
    const { state } = view;
    const tabSize = state.tabSize;
    const unit = Math.max(1, guideUnit(state));
    for (const { from, to } of view.visibleRanges) {
      for (let pos = from; pos <= to;) {
        const line = state.doc.lineAt(pos);
        const text = line.text;
        if (o.hanging) {
          const w = hangingIndent(text, tabSize);
          if (w > 0) b.add(line.from, line.from, hangingDeco(w));
        }
        const marks: [number, number, Decoration][] = [];
        if (o.guides) {
          const lead = leadingLength(text);
          if (lead > 0 && lead < text.length && advance(text.slice(0, lead), 0, tabSize) > unit)
            marks.push([line.from, line.from + lead, guideDeco(unit)]);
        }
        for (const r of whitespaceRanges(text, o.whitespace))
          marks.push([line.from + r.from, line.from + r.to, r.tab ? wsTab : wsSpace]);
        marks.sort((a, z) => a[0] - z[0] || z[1] - a[1]);
        for (const [f, e, d] of marks) b.add(f, e, d);
        pos = line.to + 1;
      }
    }
    return b.finish();
  };
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(u: ViewUpdate): void {
        if (
          u.docChanged ||
          u.viewportChanged ||
          u.startState.tabSize !== u.state.tabSize ||
          guideUnit(u.startState) !== guideUnit(u.state)
        )
          this.decorations = build(u.view);
      }
    },
    { decorations: (p) => p.decorations },
  );
}

/** Indentation step in columns: the indent unit's width (a tab = the tab size). */
function guideUnit(state: EditorState): number {
  const unit = state.facet(indentUnit);
  return unit.includes('\t') ? state.tabSize : unit.length;
}

class Ruler implements LayerMarker {
  constructor(
    readonly left: number,
    readonly height: number,
  ) {}
  draw(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'cm-ruler';
    this.adjust(el);
    return el;
  }
  update(el: HTMLElement, prev: LayerMarker): boolean {
    if (!(prev instanceof Ruler)) return false;
    this.adjust(el);
    return true;
  }
  eq(other: Ruler): boolean {
    return other.left === this.left && other.height === this.height;
  }
  private adjust(el: HTMLElement): void {
    el.style.left = `${this.left}px`;
    el.style.height = `${this.height}px`;
  }
}

/** Vertical rulers at text columns, over the text (VS Code draws them on top). */
function rulers(columns: readonly number[]): Extension {
  if (!columns.length) return [];
  return layer({
    above: true,
    class: 'cm-rulers',
    update: (u) => u.geometryChanged || u.viewportChanged,
    markers(view) {
      const scroller = view.scrollDOM.getBoundingClientRect();
      const content = view.contentDOM.getBoundingClientRect();
      const left = content.left - scroller.left + view.scrollDOM.scrollLeft + LINE_PAD_LEFT;
      const w = view.defaultCharacterWidth;
      const height = Math.max(view.contentHeight, view.scrollDOM.clientHeight);
      return columns.map((c) => new Ruler(Math.round(left + c * w), height));
    },
  });
}

const headingSizes = HighlightStyle.define([
  { tag: t.heading1, fontSize: '1.4em' },
  { tag: t.heading2, fontSize: '1.25em' },
  { tag: t.heading3, fontSize: '1.12em' },
]);

/** Fold markers (§5.4): shown when hovering the gutter, folded ones always. */
const folds = foldGutter({
  markerDOM(open) {
    const s = document.createElement('span');
    s.className = open ? 'cm-fold-marker cm-fold-open' : 'cm-fold-marker cm-fold-closed';
    s.title = open ? 'Fold' : 'Unfold';
    return s;
  },
});

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Soft wrap as shown: the setting, or Zen mode (which always wraps, §4.1). */
export function wraps(d: Pick<EditorDisplay, 'softWrap' | 'zen'>): boolean {
  return d.softWrap || d.zen;
}

/**
 * Zen's column hint (§4.1): the scroller's background a shade off outside
 * the centered column, drawn as a gradient (an opaque `.cm-content` would
 * hide the selection layer, which sits behind it). `ch` is the scroller's
 * font, the same as the content's. The clear band is `ZEN_HINT_MARGIN` wider
 * than the text on each side, so the shade never touches it; the shade fades in
 * over `ZEN_HINT_FADE`.
 */
const ZEN_HINT_MARGIN = '4ch';
/** The shade fades in over this width, outward from the clear band. */
const ZEN_HINT_FADE = '8ch';
function zenHint(columnWidth: string): string {
  const half = `(${columnWidth}) / 2 + ${ZEN_HINT_MARGIN}`;
  const stops = [
    `var(--zen-hint) calc(50% - ${half} - ${ZEN_HINT_FADE})`,
    `transparent calc(50% - ${half})`,
    `transparent calc(50% + ${half})`,
    `var(--zen-hint) calc(50% + ${half} + ${ZEN_HINT_FADE})`,
  ];
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

/**
 * `Alt+Shift+Drag` or a middle drag selects a column (§5.1); not in Rich,
 * where proportional text has no columns (RICH_SPEC §9).
 */
const columnSelection = [
  rectangularSelection({
    eventFilter: (e) => (e.altKey && e.shiftKey && e.button === 0) || e.button === 1,
  }),
  crosshairCursor({ key: 'Alt' }),
];

/** Rich's display (RICH_SPEC §3, §8, §9): the Preview's centered column and type. */
function richDisplay(d: EditorDisplay): Extension[] {
  const blinking = reducedMotion() ? 'solid' : d.cursorBlinking;
  const column = `${RICH_SIZE.measure} + 2 * ${RICH_PAD}`;
  const scroller: Record<string, string> = {
    fontFamily: RICH_FONT,
    lineHeight: String(RICH_SIZE.lineHeight),
  };
  if (d.zen && d.zenHint) scroller.backgroundImage = zenHint(column);
  return [
    EditorView.theme({
      '&': { fontSize: `${RICH_SIZE.fontSize}px` },
      '.cm-scroller': scroller,
      '.cm-content': {
        maxWidth: `calc(${column})`,
        margin: '0 auto',
        padding: `32px ${RICH_PAD} ${d.scrollPastEnd ? 'calc(50cqh - 4px)' : '32px'}`,
      },
      '.cm-cursor, .cm-dropCursor': { borderLeftWidth: `${d.cursorWidth}px` },
      '&.cm-focused > .cm-scroller > .cm-cursorLayer':
        blinking === 'smooth'
          ? { animationTimingFunction: 'ease-in-out' }
          : blinking === 'solid'
            ? { animationName: 'none !important' }
            : {},
    }),
    EditorView.lineWrapping,
    d.slashMenu ? slashMenu.of(true) : [],
    d.revealAll ? revealAll.of(true) : [],
  ];
}

export function displayExtensions(d: EditorDisplay): Extension[] {
  if (d.rich) return richDisplay(d);
  const softWrap = wraps(d);
  const wrapColumn = softWrap && d.wrapColumn > 0 ? Math.round(d.wrapColumn) : 0;
  const blinking = reducedMotion() ? 'solid' : d.cursorBlinking;
  const content: Record<string, string> = {};
  const scroller: Record<string, string> = {
    fontFamily: d.fontFamily,
    lineHeight: String(d.lineHeight),
  };
  const columnWidth = `${wrapColumn}ch + ${LINE_PAD}px`;
  if (wrapColumn) content.maxWidth = `calc(${columnWidth})`;
  // Zen: the text column centered (auto margins take the free space).
  if (d.zen && wrapColumn) {
    content.margin = '0 auto';
    if (d.zenHint) scroller.backgroundImage = zenHint(columnWidth);
  }
  // Half a screen past the end (§5.4): `cqh` of the pane (`#editor-pane` is
  // a size container); CodeMirror reads the padding into `documentPadding`.
  if (d.scrollPastEnd) content.paddingBottom = 'calc(50cqh - 4px)';
  return [
    EditorView.theme({
      '&': { fontSize: `${d.fontSize}px` },
      '.cm-scroller': scroller,
      '.cm-content': content,
      '.cm-cursor, .cm-dropCursor': { borderLeftWidth: `${d.cursorWidth}px` },
      // CodeMirror blinks with `steps(1)` and sets the animation name inline.
      '&.cm-focused > .cm-scroller > .cm-cursorLayer':
        blinking === 'smooth'
          ? { animationTimingFunction: 'ease-in-out' }
          : blinking === 'solid'
            ? { animationName: 'none !important' }
            : {},
    }),
    softWrap ? EditorView.lineWrapping : [],
    d.zen ? [] : d.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
    d.zen ? [] : folds,
    d.headingSizes ? syntaxHighlighting(headingSizes) : [],
    rulers(d.zen ? [] : d.rulers),
    columnSelection,
    lineDecorations({
      hanging: softWrap,
      guides: d.indentGuides,
      whitespace: d.renderWhitespace,
    }),
  ];
}
