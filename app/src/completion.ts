/**
 * Completion triggers (EDITOR_SPEC §5.3): which kind of suggestion the text
 * before the cursor asks for, decided cheaply here (main chunk, every key);
 * the sources themselves load on first use (`md-complete.ts`, §13.1).
 */
import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import type { Heading } from './bridge';
import { insertPicker, insertSource } from './insert-trigger';

export type Trigger =
  /** `](#frag` — headings of the document. */
  | { kind: 'anchor'; from: number; query: string }
  /** `](dir/na` / `![](…` — paths relative to the document. */
  | { kind: 'path'; from: number; dir: string; query: string; image: boolean }
  /** `](other.md#frag` — headings of another file. */
  | { kind: 'fileAnchor'; from: number; file: string; query: string }
  /** `[^id` — footnote ids. */
  | { kind: 'footnote'; from: number; query: string }
  /** ```` ```lang ```` at an opening fence — code languages. */
  | { kind: 'fence'; from: number; query: string };

/** Syntax inside which nothing is suggested (code, raw HTML). */
const CODE = /^(?:InlineCode|CodeText|CodeBlock|HTMLBlock|CommentBlock|FrontMatter)$/;

/** The trigger at `pos`, or `null`; `explicit` (`Ctrl+Space`) also offers an empty fence name. */
export function triggerAt(state: EditorState, pos: number, explicit: boolean): Trigger | null {
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(Math.max(0, pos - line.from - 300), pos - line.from);
  const tree = syntaxTree(state);
  const fence = /^\s{0,3}(`{3,}|~{3,})([\w+#.-]*)$/.exec(before);
  if (fence) {
    // Only an opening fence: its code block starts on this line.
    let code = null;
    for (
      let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, -1);
      n;
      n = n.parent
    )
      if (n.name === 'FencedCode') code = n;
    if (code && code.from !== line.from) return null;
    const query = fence[2] ?? '';
    // Right after the backticks, `Enter` must still just break the line.
    if (!query && !explicit) return null;
    return { kind: 'fence', from: pos - query.length, query };
  }
  for (
    let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, -1);
    n;
    n = n.parent
  )
    if (CODE.test(n.name) || n.name === 'FencedCode') return null;
  let m = /\]\(#([^\s()#]*)$/.exec(before);
  if (m) return { kind: 'anchor', from: pos - (m[1]?.length ?? 0), query: m[1] ?? '' };
  m = /\]\(<?([^\s()<>#]+\.(?:md|markdown|mdown|mkd|mkdn))#([^\s()#]*)$/i.exec(before);
  if (m)
    return {
      kind: 'fileAnchor',
      from: pos - (m[2]?.length ?? 0),
      file: m[1] ?? '',
      query: m[2] ?? '',
    };
  m = /(!?)\[[^\]]*\]\(<?([^\s()<>#]*)$/.exec(before);
  if (m) {
    const path = m[2] ?? '';
    const slash = path.lastIndexOf('/');
    return {
      kind: 'path',
      from: pos - (path.length - slash - 1),
      dir: path.slice(0, slash + 1),
      query: path.slice(slash + 1),
      image: m[1] === '!',
    };
  }
  m = /\[\^([^\]\s]*)$/.exec(before);
  if (m) return { kind: 'footnote', from: pos - (m[1]?.length ?? 0), query: m[1] ?? '' };
  return null;
}

/**
 * An emoji shortcode being typed before `pos` (§5.3): a `:` that doesn't
 * follow a letter or digit (`http:`, `12:30`, `a:b` stay quiet), then 2+
 * shortcode characters; a single cursor. `from` = the `:`. The context
 * (code, math, URLs…) is checked by the lazy half (`emoji-complete.ts`).
 */
export function emojiTriggerAt(
  state: EditorState,
  pos: number,
): { from: number; query: string } | null {
  if (state.selection.ranges.length > 1) return null;
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(Math.max(0, pos - line.from - 64), pos - line.from);
  const m = /:([a-z0-9_+-]{2,})$/.exec(before);
  if (!m) return null;
  const query = m[1] ?? '';
  const from = pos - query.length - 1;
  const prev = from > line.from ? state.sliceDoc(from - 1, from) : '';
  if (/[\p{L}\p{N}]/u.test(prev)) return null;
  return { from, query };
}

const emojiSource = (ctx: CompletionContext): Promise<CompletionResult | null> | null => {
  const t = emojiTriggerAt(ctx.state, ctx.pos);
  if (!t) return null;
  return import('./emoji-complete').then((m) => m.completeEmoji(ctx, t.from, t.query));
};

/** What the sources need from the shell (Rust commands). */
export interface CompletionHost {
  /** Headings of the current text, with the renderer's ids. */
  headings(text: string): Promise<Heading[]>;
  /** Entries of a folder relative to the document's; `null` for an untitled document. */
  listDir(rel: string): Promise<{ name: string; dir: boolean }[] | null>;
  /** Headings of a markdown file relative to the document's. */
  fileHeadings(rel: string): Promise<Heading[]>;
}

export interface CompletionOptions {
  /** Suggestions after `](`, `[^`, fences (`editor.suggest`). */
  suggest: boolean;
  /** Insert picker trigger (`editor.insertTrigger`), `""` = off. */
  insertTrigger: string;
  /** Emoji popup after `:` (`editor.emojiSuggest`, needs `suggest`). */
  emoji: boolean;
}

interface InsertRow {
  insertIcon?: string;
  insertGlyph?: string;
  insertTone?: string;
  /** An emoji row: the emoji itself in the glyph's place. */
  emojiGlyph?: string;
}

/**
 * Insert picker rows (RICH_SPEC §7, gate G4 "Compact"): a drawn glyph before
 * the label (the picker's own constant SVG / text), the markdown it inserts
 * in a pill after it. Emoji rows show the emoji there.
 */
const insertGlyph = {
  render: (c: object): HTMLElement | null => {
    const r = c as InsertRow;
    if (r.emojiGlyph) {
      const el = document.createElement('span');
      el.className = 'pome-insert-glyph pome-emoji-glyph';
      el.textContent = r.emojiGlyph;
      return el;
    }
    if (!r.insertGlyph) return null;
    const el = document.createElement('span');
    el.className = 'pome-insert-glyph';
    if (r.insertTone) el.dataset.tone = r.insertTone;
    el.innerHTML = r.insertGlyph;
    return el;
  },
  position: 20,
};

const insertSrc = {
  render: (c: object): HTMLElement | null => {
    const icon = (c as InsertRow).insertIcon;
    if (!icon) return null;
    const el = document.createElement('span');
    el.className = 'pome-insert-src';
    el.textContent = icon;
    return el;
  },
  position: 90,
};

/**
 * The completion extension: the popup from `@codemirror/autocomplete`
 * (already in the main chunk), its sources loaded on the first trigger;
 * the insert picker's source is always there (palette "Insert…").
 */
export function markdownCompletion(host: CompletionHost, o: CompletionOptions): Extension {
  const source = async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const t = triggerAt(ctx.state, ctx.pos, ctx.explicit);
    if (!t) return null;
    const m = await import('./md-complete');
    return m.complete(ctx, t, host);
  };
  return [
    insertPicker(o.insertTrigger),
    autocompletion({
      override: o.suggest
        ? [source, insertSource, ...(o.emoji ? [emojiSource] : [])]
        : [insertSource],
      icons: false,
      activateOnTypingDelay: 50,
      addToOptions: [insertGlyph, insertSrc],
    }),
  ];
}
