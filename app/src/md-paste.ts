/**
 * Paste and drop (EDITOR_SPEC §5.3): a URL pasted over selections makes
 * links; pasted image data and dropped files are saved / linked next to the
 * document by the shell (`PasteHost`, Rust commands), and the markdown
 * inserted here. `Mod+Shift+V` pastes plain text (`pasteText`).
 */
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { isUrl } from './md-format';

/** What a saved / dropped file becomes in the document. */
export interface Inserted {
  /** Path relative to the document (`/` separators), not encoded. */
  path: string;
  /** File name, for a link's text. */
  name: string;
  image: boolean;
}

export interface PasteHost {
  /** Saves pasted image data next to the document; `null` (after a toast) if it can't. */
  saveImage(bytes: Uint8Array, mime: string): Promise<Inserted | null>;
}

let host: PasteHost | null = null;

export function setPasteHost(h: PasteHost): void {
  host = h;
}

/** Syntax where a pasted URL stays text. */
const CODE =
  /^(?:InlineCode|FencedCode|CodeBlock|CodeText|Link|Image|URL|Autolink|HTMLBlock|HTMLTag|Comment.*)$/;

function inCode(state: EditorState, pos: number): boolean {
  for (
    let n: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(
      state,
    ).resolveInner(pos, 1);
    n;
    n = n.parent
  )
    if (CODE.test(n.name)) return true;
  return false;
}

/**
 * Smart paste (§5.3): a one-line URL pasted with at least one non-empty
 * selection makes each selection `[selection](url)` (empty cursors get the
 * URL itself); `null` to paste normally (no URL, no selection, in code).
 */
export function smartPaste(state: EditorState, text: string): TransactionSpec | null {
  if (!isUrl(text)) return null;
  const url = text.trim();
  const ranges = state.selection.ranges;
  if (ranges.every((r) => r.empty)) return null;
  if (ranges.some((r) => !r.empty && inCode(state, r.from))) return null;
  return state.changeByRange((r) => {
    if (r.empty)
      return {
        changes: { from: r.from, insert: url },
        range: EditorSelection.cursor(r.from + url.length),
      };
    const insert = `[${state.sliceDoc(r.from, r.to)}](${url})`;
    return {
      changes: { from: r.from, to: r.to, insert },
      range: EditorSelection.cursor(r.from + insert.length),
    };
  });
}

/** Plain text at every selection; N lines into N cursors go one per cursor (§5.1). */
export function plainPaste(state: EditorState, text: string): TransactionSpec {
  const lines = text.split(/\r\n?|\n/);
  const ranges = state.selection.ranges;
  const perCursor = ranges.length > 1 && lines.length === ranges.length;
  let i = 0;
  return state.changeByRange((r) => {
    const insert = perCursor ? (lines[i++] ?? '') : lines.join(state.lineBreak);
    return {
      changes: { from: r.from, to: r.to, insert },
      range: EditorSelection.cursor(r.from + insert.length),
    };
  });
}

export function pasteText(view: EditorView, text: string): void {
  view.dispatch(
    view.state.update(plainPaste(view.state, text), {
      scrollIntoView: true,
      userEvent: 'input.paste',
    }),
  );
}

/**
 * A relative path as a link destination the renderer resolves: spaces and
 * characters that end or confuse a destination percent-encoded, other
 * characters (accents, CJK) kept readable.
 */
export function encodeLinkPath(path: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are encoded
  return path.replace(/[\s()<>[\]#?%\\"'`^{}|\u0000-\u001f\u007f]/g, (c) =>
    Array.from(
      new TextEncoder().encode(c),
      (b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`,
    ).join(''),
  );
}

/** The markdown for inserted files: `![](path)` for images, `[name](path)` otherwise. */
export function markdownFor(files: readonly Inserted[]): string {
  return files
    .map((f) => {
      const dest = encodeLinkPath(f.path);
      if (f.image) return `![](${dest})`;
      const text = f.name.replace(/([[\]\\])/g, '\\$1');
      return `[${text}](${dest})`;
    })
    .join('\n');
}

/** Inserts the markdown for `files` at `pos` (a drop) or at every cursor. */
export function insertFiles(view: EditorView, files: readonly Inserted[], pos?: number): void {
  if (!files.length || view.state.readOnly) return;
  const text = markdownFor(files);
  const state = view.state;
  const spec: TransactionSpec =
    pos === undefined
      ? state.changeByRange((r) => ({
          changes: { from: r.from, to: r.to, insert: text },
          range: EditorSelection.cursor(r.from + text.length),
        }))
      : { changes: { from: pos, insert: text }, selection: { anchor: pos + text.length } };
  view.dispatch(state.update(spec, { scrollIntoView: true, userEvent: 'input.paste' }));
  view.focus();
}

/** The image files of a paste, if any. */
function pastedImages(e: ClipboardEvent): File[] {
  const items = e.clipboardData?.items;
  if (!items) return [];
  const out: File[] = [];
  for (const item of Array.from(items)) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
    const f = item.getAsFile();
    if (f) out.push(f);
  }
  return out;
}

async function saveImages(view: EditorView, files: File[]): Promise<void> {
  if (!host) return;
  const saved: Inserted[] = [];
  for (const f of files) {
    const r = await host.saveImage(new Uint8Array(await f.arrayBuffer()), f.type);
    if (!r) return;
    saved.push(r);
  }
  insertFiles(view, saved);
}

/** Paste handler: image data → saved file; URL over selections → links; else CodeMirror's paste. */
export const markdownPaste = EditorView.domEventHandlers({
  paste(e, view) {
    if (view.state.readOnly) return false;
    const images = pastedImages(e);
    if (images.length) {
      e.preventDefault();
      void saveImages(view, images);
      return true;
    }
    const text = e.clipboardData?.getData('text/plain');
    if (!text) return false;
    const spec = smartPaste(view.state, text);
    if (!spec) return false;
    e.preventDefault();
    view.dispatch(view.state.update(spec, { scrollIntoView: true, userEvent: 'input.paste' }));
    return true;
  },
});
