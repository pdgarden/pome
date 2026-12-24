/**
 * Rich visual harness (RICH_SPEC §8, `e2e/visual/rich.spec.mjs`): the app's
 * editor (`createEditor`, its display compartment) in Rich mode with the
 * real Rich extension (engines, stylesheet), fed a corpus document and its
 * render from `pome-render`. Not the whole shell (`main.ts`): no Tauri, so
 * nothing to mock but the resource URLs. Built by `vite.rich.config.mjs`,
 * never part of the app's build.
 */
import { forceParsing, syntaxTreeAvailable } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import type { Block } from '../src/bridge';
import { createEditor, DEFAULT_DISPLAY, setEditorMode } from '../src/editor';
import { createPreviewCaches } from '../src/lru';
import { applyRender, richExtension } from '../src/rich';
import type { Appearance, Palette } from '../src/theme';

interface Theme {
  appearance: Appearance;
  palette: Palette;
}

declare global {
  interface Window {
    pomeRich?: {
      load(text: string, blocks: Block[], theme: Theme): void;
      /** Parses the rest of the document; false while a fence grammar loads. */
      parsed(): boolean;
    };
  }
}

const pane = document.getElementById('editor-pane') as HTMLElement;

let shown: EditorView | null = null;

window.pomeRich = {
  load(text, blocks, theme) {
    const root = document.documentElement;
    root.dataset.theme = theme.appearance;
    root.dataset.palette = theme.palette;
    const view = createEditor({
      parent: pane,
      text,
      line: 1,
      col: 1,
      readOnly: false,
      dark: theme.appearance === 'dark',
      onUpdate: () => undefined,
    });
    shown = view;
    // The cursor at the end (a blank line in every corpus document): no
    // marker revealed elsewhere, no focus (no caret).
    view.dispatch({ selection: { anchor: text.length } });
    const ext = richExtension({
      emoji: null,
      caches: createPreviewCaches(),
      blockRemote: () => true,
      appearance: () => [theme.appearance, theme.palette],
      loadRemoteImages: () => undefined,
      followHref: () => undefined,
      largeFile: 5 * 1024 * 1024,
    });
    setEditorMode(view, { ...DEFAULT_DISPLAY, rich: true, scrollPastEnd: false }, ext);
    applyRender(view, text, blocks, { dir: null, file: null, url: (path) => path });
    document.body.dataset.ready = '1';
  },
  parsed() {
    if (!shown) return false;
    // CodeMirror parses in idle time, within a budget a loaded machine uses up.
    const end = shown.state.doc.length;
    return forceParsing(shown, end, 1000) && syntaxTreeAvailable(shown.state, end);
  },
};
