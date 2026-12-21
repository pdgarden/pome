/**
 * One tab (EDITOR_SPEC §4.1, step 22): a document with everything that is
 * per document — its file session, its editor state (cursors, undo, folds),
 * scroll, remembered file state, indentation, view, preview and banners.
 *
 * The window has one `EditorView`: the active tab's state is in it; a
 * background tab holds its own `EditorState`. Its `host` hides the
 * difference, so the file session (reloads, restores) works on either.
 */
import type { EditorState, StateEffect, TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { Banners } from './banners';
import type { FileSession, DocHost } from './file-session';
import type { FileState } from './file-state';
import type { EditorConfig, Indentation } from './indentation';
import type { PaneId, View } from './layout';
import type { Preview } from './preview';

/** The tab's render for the Rich view (`rich/render.ts`, loaded with Rich). */
export interface RichRenderHandle {
  changed: () => void;
  setActive: (active: boolean) => void;
  dispose: () => void;
}

export interface TabOptions {
  id: string;
  state: EditorState;
  view: View;
  fileState: FileState;
  editorconfig: EditorConfig;
  detectedIndent: Indentation | null;
  indentation: Indentation;
  /** Where its banners go (a box of its own is added). */
  bannerRoot: HTMLElement;
  /** Where its preview goes (a box of its own is added when created). */
  previewRoot: HTMLElement;
  /** The window's editor view (holds the state of the active tab). */
  editor: () => EditorView;
  /** A background tab's document changed (reload from disk, restore). */
  onBackgroundChange: (tab: Tab) => void;
}

export class Tab {
  readonly id: string;
  /** Set right after construction (it needs the host). */
  session!: FileSession;
  /** The window's view shows this tab's state. */
  active = false;
  /** View of this tab (§6): restored when it is activated. */
  view: View;
  /** In Zen (§4.1, a toggle over Editor or Rich): restored when it is activated. */
  zen = false;
  /** Its pane with the focus (Split): given back when it is activated. */
  focused: PaneId;
  fileState: FileState;
  /** `.editorconfig` of the file (§5.4), refreshed after Save As. */
  editorconfig: EditorConfig;
  /** Indentation found in the text when it was opened (§5.4). */
  detectedIndent: Indentation | null;
  /** Chosen from the status bar: wins until the file changes. */
  chosenIndent: Indentation | null = null;
  indentation: Indentation;
  readonly banners: Banners;
  preview: Preview | null = null;
  /** Its Rich render, once shown in Rich (RICH_SPEC §2). */
  richRender: RichRenderHandle | null = null;
  /** Its preview's box inside the preview pane, while it has a preview. */
  previewBox: HTMLElement | null = null;
  /** Preview top line kept when its preview was released (§13.1). */
  previewLine: number | undefined;
  /** Scroll to restore on activation (snapshot, or the initial cursor scroll). */
  scroll: StateEffect<unknown> | null = null;
  /** Window configuration generation applied to its state (settings, theme). */
  configGen = -1;
  /** The settings / JSON language (§11) instead of markdown. */
  json = false;
  /** N of its `Untitled-N` label (untitled tabs). */
  untitled = 0;
  /** Untitled: the folder of the tab it was created from (Save dialog, §4.2). */
  untitledDir: string | null = null;
  /** "Open disk version" (§4.4): the file this read-only copy shows. */
  diskOf: string | null = null;
  /** Read-only text made by pome ("Default Settings", §11): its name. */
  title: string | null = null;
  readonly host: DocHost;
  private held: EditorState;
  private readonly bannerBox: HTMLElement;

  constructor(private readonly o: TabOptions) {
    this.id = o.id;
    this.held = o.state;
    this.view = o.view;
    this.focused = o.view === 'preview' ? 'preview' : 'editor';
    this.fileState = o.fileState;
    this.editorconfig = o.editorconfig;
    this.detectedIndent = o.detectedIndent;
    this.indentation = o.indentation;
    this.bannerBox = document.createElement('div');
    this.bannerBox.className = 'tab-banners inactive';
    this.bannerBox.hidden = true;
    o.bannerRoot.append(this.bannerBox);
    this.banners = new Banners(this.bannerBox);
    const state = (): EditorState => this.state;
    this.host = {
      get state() {
        return state();
      },
      dispatch: (spec) => this.dispatch(spec),
      focus: () => {
        if (this.active) o.editor().focus();
      },
    };
  }

  /** Its editor state, wherever it is. */
  get state(): EditorState {
    return this.active ? this.o.editor().state : this.held;
  }

  private dispatch(spec: TransactionSpec): void {
    if (this.active) {
      this.o.editor().dispatch(spec);
      return;
    }
    const tr = this.held.update(spec);
    this.held = tr.state;
    if (!tr.docChanged) return;
    this.scroll = this.scroll?.map(tr.changes) ?? null;
    this.o.onBackgroundChange(this);
  }

  /** Replaces the held state (window configuration applied before activation). */
  update(spec: TransactionSpec): void {
    if (!this.active) this.held = this.held.update(spec).state;
  }

  /** Becomes the active tab: returns the state to put in the view. */
  enter(): EditorState {
    this.active = true;
    this.bannerBox.classList.remove('inactive');
    if (this.previewBox) this.previewBox.classList.add('active');
    return this.held;
  }

  /** Leaves the view: keeps `state` (the view's), its scroll snapshot. */
  leave(state: EditorState, scroll: StateEffect<unknown>): void {
    this.held = state;
    this.scroll = scroll;
    this.active = false;
    this.bannerBox.classList.add('inactive');
    if (this.previewBox) this.previewBox.classList.remove('active');
  }

  /** A box for its preview in the preview pane (hidden unless active). */
  createPreviewBox(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'tab-preview';
    if (this.active) box.classList.add('active');
    this.o.previewRoot.append(box);
    this.previewBox = box;
    return box;
  }

  /** Destroys the preview (released in the background, or the tab closed). */
  releasePreview(): void {
    if (!this.preview) return;
    this.previewLine = this.preview.topLine() ?? this.previewLine;
    this.preview.dispose();
    this.preview = null;
    this.previewBox?.remove();
    this.previewBox = null;
  }

  /** The tab is closed. */
  dispose(): void {
    this.releasePreview();
    this.richRender?.dispose();
    this.richRender = null;
    this.bannerBox.remove();
  }
}
