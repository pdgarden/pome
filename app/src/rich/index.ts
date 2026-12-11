/**
 * The Rich view's extension (RICH_SPEC §2, §4, §5, §8), loaded on first use
 * (E §13.1): decorations from `decorate.ts` for the viewport, rebuilt in
 * the update that moves the selection (no frame shows a cursor inside a
 * hidden marker) and only mapped while an IME composes; task checkbox
 * clicks; the stylesheet (`rich.css`) scoped to `.cm-rich`.
 */
import { isolateHistory } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { type Extension, StateEffect } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { richDecorations } from './decorate';
import './rich.css';

/** Emoji shortcodes (`tada` → 🎉) from the render's table (`emoji_shortcodes`); `null` = none. */
export type EmojiLookup = (names: string[]) => Promise<(string | null)[]>;

const emojiLoaded = StateEffect.define<null>();

class Emojis {
  private readonly known = new Map<string, string | null>();
  private readonly pending = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly lookup: EmojiLookup | null) {}

  get(name: string, view: EditorView): string | undefined {
    const hit = this.known.get(name);
    if (hit !== undefined) return hit ?? undefined;
    if (this.lookup && !this.pending.has(name)) {
      this.pending.add(name);
      this.timer ??= setTimeout(() => this.fetch(view), 0);
    }
    return undefined;
  }

  private fetch(view: EditorView): void {
    this.timer = null;
    const names = [...this.pending];
    if (!this.lookup || !names.length) return;
    this.lookup(names).then(
      (found) => {
        names.forEach((n, i) => {
          this.known.set(n, found[i] ?? null);
          this.pending.delete(n);
        });
        // Redraw with them (the view may have closed meanwhile).
        if (view.dom.isConnected) view.dispatch({ effects: emojiLoaded.of(null) });
      },
      () => {
        for (const n of names) {
          this.known.set(n, null);
          this.pending.delete(n);
        }
      },
    );
  }
}

/** Task box at the start of a list line (after quotes and the marker): its `[ ]` offset. */
const TASK = /^[ \t]*(?:>[ \t]?)*[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+\[([ xX])\]/;

/** A click on a task's checkbox toggles `[ ]` ↔ `[x]`: one transaction, one undo step (§5). */
function toggleTaskAt(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos);
  const m = TASK.exec(line.text);
  if (!m || view.state.readOnly) return false;
  const at = line.from + m[0].length - 2;
  view.dispatch({
    changes: { from: at, to: at + 1, insert: m[1] === ' ' ? 'x' : ' ' },
    annotations: isolateHistory.of('full'),
    userEvent: 'input.toggle',
  });
  return true;
}

const taskClicks = EditorView.domEventHandlers({
  mousedown(e, view) {
    const box = (e.target as HTMLElement | null)?.closest?.('.cm-rich-task');
    if (!box || e.button !== 0) return false;
    // The cursor stays where it is (the source doesn't open).
    e.preventDefault();
    return toggleTaskAt(view, view.posAtDOM(box));
  },
  click(e) {
    // The native checkbox doesn't toggle itself: the source decides.
    if ((e.target as HTMLElement | null)?.closest?.('.cm-rich-task')) e.preventDefault();
    return false;
  },
});

/** The Rich decorations of the visible ranges. */
function decorationsPlugin(emojis: Emojis): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }
      update(u: ViewUpdate): void {
        if (u.view.composing) {
          // Never rebuilt mid-composition (dead keys, IME): only mapped (32).
          this.decorations = this.decorations.map(u.changes);
          return;
        }
        if (
          u.docChanged ||
          u.selectionSet ||
          u.viewportChanged ||
          syntaxTree(u.startState) !== syntaxTree(u.state) ||
          u.transactions.some((tr) => tr.effects.some((e) => e.is(emojiLoaded)))
        )
          this.decorations = this.build(u.view);
      }
      build(view: EditorView): DecorationSet {
        return Decoration.set(
          richDecorations(view.state, view.visibleRanges, { emoji: (n) => emojis.get(n, view) }),
          true,
        );
      }
    },
    { decorations: (p) => p.decorations },
  );
}

/**
 * The Rich extension: decorations, checkbox clicks, the `cm-rich` class
 * that scopes the stylesheet. One per window (the emoji cache is shared by
 * its tabs).
 */
export function richExtension(o: { emoji: EmojiLookup | null }): Extension {
  return [
    decorationsPlugin(new Emojis(o.emoji)),
    taskClicks,
    EditorView.editorAttributes.of({ class: 'cm-rich' }),
  ];
}

export { toggleTaskAt };
