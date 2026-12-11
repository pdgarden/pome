/**
 * Switching view keeps the position (EDITOR_SPEC §6): positions are read
 * before the switch and applied after layout (next frame).
 *
 * - A pane shown before and after keeps its top line (its width changes);
 *   Editor ↔ Rich keep the editor's top source line (its look changes).
 * - Editor → Preview / Split: the preview shows the cursor's line at the
 *   cursor's height if the cursor was visible, else the editor's top line at
 *   the top. Into Split with scroll sync on, the sync mapping places it
 *   instead (it would re-anchor the preview to it at the next layout change).
 * - Preview → Editor / Split: the editor shows the preview's top source line
 *   at the top; the cursor stays if it is in the visible range, else moves to
 *   that line's start. Into Split with scroll sync on, through the mapping.
 *
 * Split → Editor / Preview needs nothing more: the pane that becomes shown
 * again later is placed from the one that stayed.
 */
import type { StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { editorShown, previewShown, type View } from './layout';
import { perfLog } from './perf';
import type { Preview } from './preview';
import { editorHeightOf, editorLineAt, type ScrollSync } from './scroll-sync';
import type { Side } from './sync-map';

const shows = (view: View, side: Side): boolean =>
  side === 'editor' ? editorShown(view) : previewShown(view);

/** Positions read before a switch. */
export interface SwitchCapture {
  /** The editor was shown: its top line (fractional), the cursor if visible. */
  editor?: {
    top: number;
    /** Cursor line and its height in the view (0 = top, 1 = bottom). */
    cursor: { line: number; at: number } | null;
  };
  /** The preview was shown with a render: its top source line (fractional). */
  preview?: { top: number };
}

export type SwitchAction =
  /** The editor stays shown: keep its top line. */
  | { kind: 'keepEditor' }
  /** The preview stays shown: keep its top source line. */
  | { kind: 'keepPreview'; line: number }
  /** Show source line `line` at height `at` (0–1) of the preview. */
  | { kind: 'previewTo'; line: number; at: number }
  /** Show source line `line` at the top of the editor, cursor rule (§6). */
  | { kind: 'editorTo'; line: number }
  /** Scroll sync places the other pane from `driver` (cursor rule after, for the editor). */
  | { kind: 'follow'; driver: Side };

/** What a switch from `from` to `to` does with the panes (pure). */
export function planViewSwitch(
  from: View,
  to: View,
  cap: SwitchCapture,
  syncOn: boolean,
): SwitchAction[] {
  if (from === to) return [];
  const actions: SwitchAction[] = [];
  const sync = to === 'split' && syncOn;
  if (shows(from, 'editor') && shows(to, 'editor') && cap.editor)
    actions.push({ kind: 'keepEditor' });
  if (shows(from, 'preview') && shows(to, 'preview') && cap.preview)
    actions.push({ kind: 'keepPreview', line: cap.preview.top });
  if (!shows(from, 'preview') && shows(to, 'preview') && cap.editor) {
    const { cursor, top } = cap.editor;
    if (sync) actions.push({ kind: 'follow', driver: 'editor' });
    else if (cursor) actions.push({ kind: 'previewTo', line: cursor.line, at: cursor.at });
    else actions.push({ kind: 'previewTo', line: top, at: 0 });
  }
  if (!shows(from, 'editor') && shows(to, 'editor') && cap.preview) {
    if (sync) actions.push({ kind: 'follow', driver: 'preview' });
    else actions.push({ kind: 'editorTo', line: cap.preview.top });
  }
  return actions;
}

/**
 * Cursor rule of Preview → Editor (§6): the line to move the cursor to, or
 * `null` to keep it (its line is in the visible range `[first, last]`).
 */
export function cursorMove(cursorLine: number, first: number, last: number): number | null {
  return cursorLine >= first && cursorLine <= last ? null : first;
}

export interface ViewSwitchOptions {
  view: EditorView;
  /** The active tab's preview (step 22). */
  preview: () => Preview | null;
  sync: ScrollSync;
  syncOn: () => boolean;
}

/** Reads and applies positions around a view switch (`Views` option `switching`). */
export class ViewSwitcher {
  constructor(private readonly o: ViewSwitchOptions) {}

  /** Called before the switch; returns what to run after layout. */
  switching(from: View, to: View): () => void {
    const start = performance.now();
    const cap = this.capture(from);
    const actions = planViewSwitch(from, to, cap, this.o.syncOn());
    // The snapshot is taken now, while the editor still has its old size.
    const snapshot = shows(from, 'editor') ? this.o.view.scrollSnapshot() : null;
    return () => {
      for (const a of actions) this.apply(a, snapshot);
      // A frame later: CodeMirror has applied its scroll effects by then.
      requestAnimationFrame(() => this.log(from, to, cap, actions, performance.now() - start));
    };
  }

  /** `view · from → to · ms · actions · editor line · cursor line · preview line` (`debug.perf`). */
  private log(from: View, to: View, cap: SwitchCapture, actions: SwitchAction[], ms: number): void {
    const { view } = this.o;
    const preview = this.o.preview();
    const s = view.scrollDOM;
    const shown = (side: Side): boolean => shows(to, side);
    const top = shown('editor')
      ? editorLineAt(view, s.scrollTop - view.documentPadding.top).toFixed(1)
      : '—';
    const p = shown('preview') ? (preview?.topLine()?.toFixed(1) ?? 'pending') : '—';
    const before = `editor ${cap.editor?.top.toFixed(1) ?? '—'} · preview ${cap.preview?.top.toFixed(1) ?? '—'}`;
    perfLog(
      `view · ${from} → ${to} · ${ms.toFixed(1)} ms · ` +
        `${actions.map((a) => a.kind).join(' + ') || 'none'} · ` +
        `before ${before} · after editor ${top} · cursor ${view.state.doc.lineAt(view.state.selection.main.head).number} · preview ${p}`,
    );
  }

  private capture(from: View): SwitchCapture {
    const cap: SwitchCapture = {};
    const { view } = this.o;
    const preview = this.o.preview();
    if (shows(from, 'editor')) {
      const s = view.scrollDOM;
      const pad = view.documentPadding.top;
      const head = view.state.selection.main.head;
      const b = view.lineBlockAt(head);
      const y = b.top + pad - s.scrollTop;
      const h = s.clientHeight;
      cap.editor = {
        top: editorLineAt(view, s.scrollTop - pad),
        cursor:
          h > 0 && y >= 0 && y + b.height <= h
            ? { line: view.state.doc.lineAt(head).number, at: y / h }
            : null,
      };
    }
    if (shows(from, 'preview')) {
      const top = preview?.topLine() ?? null;
      if (top !== null) cap.preview = { top };
    }
    return cap;
  }

  private apply(a: SwitchAction, snapshot: StateEffect<unknown> | null): void {
    const { view, sync } = this.o;
    const preview = this.o.preview();
    switch (a.kind) {
      case 'keepEditor':
        if (snapshot) view.dispatch({ effects: snapshot });
        return;
      case 'keepPreview':
        preview?.scrollToLine(a.line, 0);
        return;
      case 'previewTo':
        preview?.scrollToLine(a.line, a.at);
        return;
      case 'editorTo': {
        const doc = view.state.doc;
        const n = Math.min(Math.max(Math.round(a.line), 1), doc.lines);
        const top = editorHeightOf(view, n);
        this.cursorRule(top, n, [EditorView.scrollIntoView(doc.line(n).from, { y: 'start' })]);
        return;
      }
      case 'follow':
        sync.align(a.driver);
        if (a.driver === 'preview') {
          const top = view.scrollDOM.scrollTop - view.documentPadding.top;
          this.cursorRule(top, Math.ceil(editorLineAt(view, top) - 0.01), []);
        }
        return;
    }
  }

  /**
   * Keeps the cursor if its line is visible with the editor's top at
   * document height `top`, else moves it to line `first`.
   */
  private cursorRule(top: number, first: number, effects: StateEffect<unknown>[]): void {
    const { view } = this.o;
    const doc = view.state.doc;
    const last = Math.floor(editorLineAt(view, top + view.scrollDOM.clientHeight) - 0.01);
    const cursor = doc.lineAt(view.state.selection.main.head).number;
    const move = cursorMove(cursor, first, Math.max(last, first));
    const line = move === null ? null : doc.line(Math.min(Math.max(move, 1), doc.lines));
    if (!effects.length && !line) return;
    view.dispatch({ effects, ...(line ? { selection: { anchor: line.from } } : {}) });
  }
}
