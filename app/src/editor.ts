import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { continueList, deleteListMarkup, renumberAfterLineEdits } from './md-lists';
import { tableEnter } from './md-table';
import { markdownPaste } from './md-paste';
import { history, standardKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import {
  bracketMatching,
  codeFolding,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import {
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
  type Extension,
  type StateEffect,
  type TransactionSpec,
} from '@codemirror/state';
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightSpecialChars,
  keymap,
  type KeyBinding,
  type ViewUpdate,
} from '@codemirror/view';
import { styleTags, tags as t } from '@lezer/highlight';
import type { MarkdownConfig } from '@lezer/markdown';
import { offsetAt } from './document';
import { selectAllScope, selectionMemo, wrapInput } from './edit-commands';
import { editorKeymap } from './editor-keys';
import { followOnModClick, type SourceLink } from './link-at';
import { navHistory } from './nav-history';
import { defaultKeymapFor } from './keymap';
import { isMac } from './webview-guard';
import { DEFAULT_DISPLAY, displayExtensions, type EditorDisplay } from './editor-display';
import { FENCE_LANGUAGES } from './fence-languages';
import { frontMatter } from './front-matter';
import { mathBlock } from './math-block';
import { markdownFolds } from './folding';
import { indentationExtension, type Indentation } from './indentation';
import { scrollContext } from './scroll-margin';
import { blockScope } from './select-block';

export { DEFAULT_DISPLAY };

/**
 * Where an editor state lives: the window's `EditorView` for the active tab,
 * or a background tab holding its state (step 22). The setters below take
 * either.
 */
export interface StateHost {
  readonly state: EditorState;
  dispatch(spec: TransactionSpec): void;
}

export interface EditorStateOptions {
  text: string;
  readOnly: boolean;
  /** Initial 1-based cursor position, scrolled into view (`pome file.md:42:7`). */
  line: number | null;
  col: number | null;
  dark: boolean;
  /** Font, wrap, gutters, whitespace… (settings, §5.4); defaults when absent. */
  display?: EditorDisplay;
  /** Tabs or spaces and the step (§5.4); two spaces when absent. */
  indentation?: Indentation;
  /** Undo history (default on); off for read-only viewers. */
  history?: boolean;
  /** Editing keys (`editorKeymap`); the default keymap's when absent. */
  keys?: readonly KeyBinding[];
  /** Document or selection changed. */
  onUpdate: (update: ViewUpdate) => void;
  /** `Mod+Click` on a link (§5.6); plain clicks only place the cursor when absent. */
  onFollowLink?: (view: EditorView, link: SourceLink) => void;
  /** Completion (§5.3), in its compartment (`setEditorCompletion`). */
  completion?: Extension;
}

export interface EditorOptions extends EditorStateOptions {
  parent: HTMLElement;
}

const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--bg)', color: 'var(--fg)' },
  // A hairline between the gutters and the text (§5.4).
  '.cm-gutters': {
    backgroundColor: 'var(--bg)',
    color: 'var(--muted)',
    border: 'none',
    borderRight: '1px solid var(--divider)',
  },
  '.cm-content': { caretColor: 'var(--fg)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--fg)' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--active-line)' },
  '.cm-activeLineGutter': { color: 'var(--fg)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
    { backgroundColor: 'var(--selection)' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
    backgroundColor: 'var(--bracket-match)',
    outline: 'none',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--active-line)',
    border: '1px solid var(--border-muted, var(--muted))',
    color: 'var(--muted-fg)',
    padding: '0 4px',
    margin: '0 2px',
  },
});

/**
 * Syntax colors (§10) through the shell's CSS variables (`shell.css`, GitHub
 * or Solarized, light or dark): a theme or palette switch only changes
 * `<html data-theme data-palette>`, no editor reconfiguration.
 */
const highlight = HighlightStyle.define([
  // Containers first: a later rule's color wins, so the inline spans inside
  // a heading or a quote keep their own (bold, code, links…).
  // Rich resets the weight on a paragraph the parser still reads as a heading (G2).
  { tag: t.heading, color: 'var(--syn-heading)', fontWeight: 'var(--syn-heading-weight, 600)' },
  { tag: t.quote, color: 'var(--syn-quote)' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: '600' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--syn-link)' },
  // Rich sets `--syn-link-decoration: none` (the Preview's links).
  { tag: t.link, textDecoration: 'var(--syn-link-decoration, underline)' },
  { tag: t.monospace, color: 'var(--syn-code)' },
  { tag: t.list, color: 'var(--syn-list)' },
  { tag: [t.processingInstruction, t.contentSeparator, t.meta], color: 'var(--syn-mark)' },
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'var(--syn-keyword)' },
  { tag: [t.string, t.regexp, t.special(t.string)], color: 'var(--syn-string)' },
  {
    tag: [t.comment, t.lineComment, t.blockComment],
    color: 'var(--syn-comment)',
    fontStyle: 'italic',
  },
  { tag: [t.number, t.bool, t.null, t.atom, t.constant(t.name)], color: 'var(--syn-constant)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--syn-function)' },
  { tag: [t.typeName, t.className, t.variableName, t.labelName], color: 'var(--syn-variable)' },
  { tag: [t.tagName, t.angleBracket], color: 'var(--syn-tag)' },
  { tag: [t.attributeName, t.propertyName], color: 'var(--syn-attribute)' },
  { tag: t.invalid, color: 'var(--syn-invalid)' },
]);

/** `EditorView.darkTheme` drives CodeMirror's own panels / tooltips colors. */
const appearance = new Compartment();

export function setEditorDark(view: StateHost, dark: boolean): void {
  view.dispatch({ effects: appearance.reconfigure(EditorView.darkTheme.of(dark)) });
}

/** Everything of `editor-display.ts`, from the settings and Zen mode (live). */
const display = new Compartment();

export function setEditorDisplay(view: StateHost, d: EditorDisplay): void {
  view.dispatch({ effects: display.reconfigure(displayExtensions(d)) });
}

/**
 * The Rich view's decorations (RICH_SPEC §2): the lazy `rich/` extension, or
 * nothing in the other views. Switched with the display (`setEditorMode`),
 * the state (text, selections, history, folds) untouched.
 */
const rich = new Compartment();

/** The Rich extension in a state's configuration (`[]` / `undefined`: not Rich). */
export function richOf(state: EditorState): Extension | undefined {
  return rich.get(state);
}

/** Display and Rich decorations in one transaction (a view switch Editor ↔ Rich). */
export function setEditorMode(view: StateHost, d: EditorDisplay, richExt: Extension): void {
  view.dispatch({
    effects: [display.reconfigure(displayExtensions(d)), rich.reconfigure(richExt)],
  });
}

/** Markdown, or another language (`settings.json`), switched in place. */
const language = new Compartment();

export function setEditorLanguage(view: StateHost, ext: Extension): void {
  view.dispatch({ effects: language.reconfigure(ext) });
}

/** Read-only state (invalid encoding, unreadable file), switched in place. */
const readOnly = new Compartment();

export function setEditorReadOnly(view: StateHost, ro: boolean): void {
  if (view.state.readOnly !== ro)
    view.dispatch({ effects: readOnly.reconfigure(EditorState.readOnly.of(ro)) });
}

/** Completion popup (§5.3, setting `editor.suggest`), switched in place. */
const completion = new Compartment();

export function setEditorCompletion(view: StateHost, ext: Extension): void {
  view.dispatch({ effects: completion.reconfigure(ext) });
}

/**
 * Markdown `Enter` / `Backspace` (§5.3): a row at the end of a table, list
 * and quote continuation, a bare marker removed; other cases fall through
 * to `standardKeymap`.
 */
const markdownKeys = Prec.high(
  keymap.of([
    { key: 'Enter', run: (v) => tableEnter(v) || continueList(v) },
    { key: 'Backspace', run: deleteListMarkup },
  ]),
);

/**
 * CodeMirror's navigation keys without the ones pome's keymap takes over:
 * `Cmd+↑/↓` moves by block (§5.1), document start / end stay on `Mod+Home/End`.
 */
const NAVIGATION_KEYS = standardKeymap.filter(
  (b) => b.mac !== 'Cmd-ArrowUp' && b.mac !== 'Cmd-ArrowDown',
);

/** Editing keys built from the keymap (`editor-keys.ts`), replaced by `keybindings.json` (24). */
const keys = new Compartment();

export function setEditorKeys(view: StateHost, k: readonly KeyBinding[]): void {
  view.dispatch({ effects: keys.reconfigure(keymap.of(k)) });
}

/** Window-level configuration of an editor state (theme, display, completion, keys). */
export interface WindowConfig {
  dark: boolean;
  display: EditorDisplay;
  completion: Extension;
  keys: readonly KeyBinding[];
}

/**
 * Effects bringing a background tab's state up to the window's
 * configuration when it is activated (settings changed meanwhile, step 22).
 */
export function windowConfigEffects(c: WindowConfig): StateEffect<unknown>[] {
  return [
    appearance.reconfigure(EditorView.darkTheme.of(c.dark)),
    display.reconfigure(displayExtensions(c.display)),
    completion.reconfigure(c.completion),
    keys.reconfigure(keymap.of(c.keys)),
  ];
}

/**
 * Undo depth (§5.2 "unlimited for the session"): CodeMirror keeps at least
 * this many events, more if they are recent; bounded so memory stays finite.
 */
export const HISTORY_DEPTH = 10_000;

/** Auto-closing pairs (§5.2): no `'` (apostrophes in prose). */
const PAIRS = EditorState.languageData.of(() => [
  { closeBrackets: { brackets: ['(', '[', '{', '"', '`'] } },
]);

/**
 * A list item reads like a paragraph: only its marker (`-`, `1.`, `[ ]`)
 * takes the list color. `@lezer/markdown` tags whole lists (`BulletList/...`)
 * and task items `t.list`, which covered the colors of the spans inside.
 * These rules come later, so they win over the base ones (same node).
 */
const listMarkers: MarkdownConfig = {
  props: [
    styleTags({
      'BulletList OrderedList Task': t.content,
      'ListMark TaskMarker': t.list,
    }),
  ],
};

/**
 * Shortcodes with a sign, `:+1:` `:-1:` `:t-rex:` (§5.3): `@lezer/markdown`'s
 * `Emoji` takes letters, digits and `_` only. This rule runs first and makes
 * the same `Emoji` node when the name has a `+` or `-` (and a letter or digit,
 * so `:-:` in a table cell stays text).
 */
export const SIGNED_EMOJI = /^(?=[\w+-]*[+-])(?=[\w+-]*[a-zA-Z0-9])[\w+-]+:/;
const signedEmoji: MarkdownConfig = {
  parseInline: [
    {
      name: 'SignedEmoji',
      before: 'Emoji',
      parse(cx, next, pos) {
        if (next !== 58 /* : */) return -1;
        const m = SIGNED_EMOJI.exec(cx.slice(pos + 1, cx.end));
        return m ? cx.addElement(cx.elt('Emoji', pos, pos + 1 + m[0].length)) : -1;
      },
    },
  ],
};

/**
 * GFM + front matter; fenced code in its language, each grammar loaded the
 * first time a fence names it (§13.1). Its keys and URL paste are replaced
 * by pome's (`markdownKeys`, `markdownPaste`).
 */
export function markdownSupport(): Extension {
  return [
    markdown({
      base: markdownLanguage,
      codeLanguages: FENCE_LANGUAGES,
      extensions: [frontMatter, mathBlock, markdownFolds, listMarkers, signedEmoji],
      addKeymap: false,
      pasteURLAsLink: false,
    }),
    // `low`: after the Rich grid's cell scope.
    Prec.low(selectAllScope.of(blockScope)),
  ];
}

/** CodeMirror's basic setup trimmed to what §5 needs now. */
function extensions(o: EditorStateOptions): Extension[] {
  return [
    highlightSpecialChars(),
    ...(o.history === false ? [] : [history({ minDepth: HISTORY_DEPTH })]),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    selectionMemo,
    // Back / forward stops (§5.6).
    navHistory,
    ...(o.onFollowLink ? [followOnModClick(isMac(), o.onFollowLink)] : []),
    // §5.1: `Alt+Click` adds a cursor (`Mod+Click` is "follow link", §5.6);
    // column selection is in the display compartment (not in Rich).
    EditorView.clickAddsSelectionRange.of((e) => e.altKey && !e.shiftKey),
    indentOnInput(),
    syntaxHighlighting(highlight),
    bracketMatching(),
    PAIRS,
    closeBrackets(),
    wrapInput,
    highlightActiveLine(),
    // Lines of context around the cursor near the edges (§5.4).
    scrollContext(),
    // Folds (§5.4), remembered per file (§11); markers in the display compartment.
    codeFolding(),
    display.of(displayExtensions(o.display ?? DEFAULT_DISPLAY)),
    rich.of([]),
    indentationExtension(o.indentation ?? { insertSpaces: true, size: 2 }),
    language.of(markdownSupport()),
    markdownKeys,
    markdownPaste,
    renumberAfterLineEdits,
    completion.of(o.completion ?? []),
    readOnly.of(EditorState.readOnly.of(o.readOnly)),
    // Editing keys only: app shortcuts go through the dispatcher (keybindings.ts).
    keymap.of(closeBracketsKeymap),
    keys.of(keymap.of(o.keys ?? editorKeymap(defaultKeymapFor(isMac())))),
    keymap.of(NAVIGATION_KEYS),
    EditorView.updateListener.of((u) => {
      if (u.docChanged || u.selectionSet) o.onUpdate(u);
    }),
    theme,
    appearance.of(EditorView.darkTheme.of(o.dark)),
  ];
}

/**
 * A document's editor state (one per tab), the cursor at `line` / `col`.
 * Scrolling to it is the view's business (`initialScroll`).
 */
export function createEditorState(o: EditorStateOptions): EditorState {
  const doc = EditorState.create({ doc: o.text }).doc;
  return EditorState.create({
    doc,
    selection: EditorSelection.cursor(offsetAt(doc, o.line, o.col)),
    extensions: extensions(o),
  });
}

/** Centers the main cursor (a file opened at `file.md:42`). */
export function initialScroll(state: EditorState): StateEffect<unknown> {
  return EditorView.scrollIntoView(state.selection.main.head, { y: 'center' });
}

export function createEditor(o: EditorOptions): EditorView {
  const state = createEditorState(o);
  const view = new EditorView({ state, parent: o.parent });
  view.dispatch({ effects: initialScroll(state) });
  // Focus is given by the views (§6): never to a hidden editor.
  return view;
}
