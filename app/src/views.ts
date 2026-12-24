/**
 * Views, split divider and pane focus (EDITOR_SPEC §6): applies the pane
 * tree of `layout.ts` to the DOM. Panes are positioned absolutely and only
 * hidden, never moved or recreated.
 */
import {
  computeRects,
  dragDivider,
  layoutTree,
  paneOf,
  paneOrder,
  viewWithout,
  type DividerRect,
  type PaneId,
  type View,
  type ViewState,
} from './layout';
import { perfLog } from './perf';

export interface ViewsOptions {
  workspace: HTMLElement;
  panes: Record<PaneId, HTMLElement>;
  initial: ViewState;
  /** Gives keyboard focus to a pane's content (editor or iframe). */
  focusPane: (pane: PaneId) => void;
  /** View state or focused pane changed. */
  onChange: () => void;
  /**
   * A view switch is about to happen: positions are read now, and the
   * returned function runs after layout (next frame) to apply them (§6).
   */
  switching?: (from: View, to: View) => (() => void) | undefined;
  /** Width kept free on the left of the panes (the outline panel), at each layout. */
  left?: (view: View, width: number) => number;
}

/** Takes the focus out of `el` (the editor, or the preview iframe). */
function blurInside(el: HTMLElement): void {
  const active = el.ownerDocument.activeElement;
  if (active instanceof HTMLElement && active !== el.ownerDocument.body && el.contains(active))
    active.blur();
}

export class Views {
  state: ViewState;
  /** The pane with focus (kept while the window is in the background). */
  focused: PaneId;
  private dividers: HTMLElement[] = [];
  private dragging = false;

  constructor(private readonly o: ViewsOptions) {
    this.state = { ...o.initial };
    this.focused = paneOf(o.initial.view) ?? 'editor';
    new ResizeObserver(() => this.layout()).observe(o.workspace);
    this.layout();
  }

  get visible(): PaneId[] {
    return paneOrder(layoutTree(this.state));
  }

  /**
   * Switches view (§6); resolves once the positions are applied, after
   * layout (at once when the view doesn't change).
   */
  setView(view: View): Promise<void> {
    const before = this.state.view;
    const after = before === view ? undefined : this.o.switching?.(before, view);
    this.state = { ...this.state, view };
    this.layout();
    perfLog(`view · ${view} · ${this.visible.join(' + ') || 'editor'}`);
    const pane = paneOf(view);
    if (pane) this.focus(pane);
    else if (before !== 'split') this.focus(this.focused);
    this.o.onChange();
    if (before === view) return Promise.resolve();
    return new Promise((resolve) =>
      requestAnimationFrame(() => {
        try {
          after?.();
        } finally {
          resolve();
        }
      }),
    );
  }

  /**
   * Shows another tab's view (step 22): no positions carried over (the tab
   * keeps its own), the focused pane kept if it is shown.
   */
  show(view: View): void {
    if (this.state.view === view) return;
    this.state = { ...this.state, view };
    const pane = paneOf(view);
    if (pane) this.focused = pane;
    this.layout();
    this.o.onChange();
  }

  swapSides(): void {
    this.update({ swapped: !this.state.swapped });
  }

  toggleOrientation(): void {
    this.update({ orientation: this.state.orientation === 'row' ? 'column' : 'row' });
  }

  resetRatio(): void {
    this.update({ ratio: 0.5 });
  }

  /** `F6` / `Shift+F6`: next / previous visible pane. */
  focusNext(step: 1 | -1): void {
    const panes = this.visible;
    const i = panes.indexOf(this.focused);
    this.focus(panes[(i + step + panes.length) % panes.length] ?? 'editor');
  }

  focus(pane: PaneId): void {
    this.markFocused(pane);
    this.o.focusPane(pane);
  }

  /** A pane got focus by itself (click, typing). */
  markFocused(pane: PaneId): void {
    if (this.focused === pane) return;
    this.focused = pane;
    this.applyFocusClass();
    this.o.onChange();
  }

  private update(patch: Partial<ViewState>): void {
    this.state = { ...this.state, ...patch };
    this.layout();
    this.o.onChange();
  }

  layout(): void {
    const { workspace, panes } = this.o;
    const width = workspace.clientWidth;
    const x = this.o.left?.(this.state.view, width) ?? 0;
    const area = { x, y: 0, w: width - x, h: workspace.clientHeight };
    const rects = computeRects(layoutTree(this.state), area);
    for (const [id, el] of Object.entries(panes) as [PaneId, HTMLElement][]) {
      const r = rects.panes[id];
      el.hidden = !r;
      // A hidden pane never keeps or takes the keyboard focus: typed keys
      // would edit an unseen document (§6). WebKit keeps the focus in a
      // `display: none` subtree, hence the explicit blur.
      el.inert = !r;
      if (!r) blurInside(el);
      if (r)
        Object.assign(el.style, {
          left: `${r.x}px`,
          top: `${r.y}px`,
          width: `${r.w}px`,
          height: `${r.h}px`,
        });
    }
    workspace.classList.toggle('split', this.state.view === 'split');
    this.applyFocusClass();
    this.placeDividers(rects.dividers);
  }

  private applyFocusClass(): void {
    for (const [id, el] of Object.entries(this.o.panes))
      el.classList.toggle('focused', id === this.focused);
  }

  private placeDividers(rects: DividerRect[]): void {
    while (this.dividers.length > rects.length) this.dividers.pop()?.remove();
    while (this.dividers.length < rects.length) this.dividers.push(this.createDivider());
    rects.forEach((r, i) => {
      const el = this.dividers[i] as HTMLElement;
      el.className = `divider ${r.orientation}${this.dragging ? ' dragging' : ''}`;
      Object.assign(el.style, {
        left: `${r.x}px`,
        top: `${r.y}px`,
        width: `${r.w}px`,
        height: `${r.h}px`,
      });
    });
  }

  private createDivider(): HTMLElement {
    const el = document.createElement('div');
    el.setAttribute('role', 'separator');
    el.title = 'Drag to resize, double-click to reset';
    el.addEventListener('dblclick', () => this.resetRatio());
    el.addEventListener('pointerdown', (e) => this.startDrag(el, e));
    this.o.workspace.append(el);
    return el;
  }

  /** The first release has a single split (the root); deeper trees get per-node drags later. */
  private startDrag(el: HTMLElement, down: PointerEvent): void {
    if (down.button !== 0) return;
    down.preventDefault();
    const startRatio = this.state.ratio;
    const row = this.state.orientation === 'row';
    el.setPointerCapture(down.pointerId);
    this.dragging = true;
    el.classList.add('dragging');
    document.body.classList.add('dragging');

    const end = (): void => {
      this.dragging = false;
      el.classList.remove('dragging');
      document.body.classList.remove('dragging');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      if (el.hasPointerCapture(down.pointerId)) el.releasePointerCapture(down.pointerId);
    };
    const move = (e: PointerEvent): void => {
      const box = this.o.workspace.getBoundingClientRect();
      const offset = row ? e.clientX - box.left : e.clientY - box.top;
      const result = dragDivider(this.state, offset, row ? box.width : box.height);
      if ('collapse' in result) {
        end();
        // Coming back to Split later shows the ratio from before the drag.
        this.state = { ...this.state, ratio: startRatio };
        void this.setView(viewWithout(result.collapse));
      } else {
        this.state = { ...this.state, ratio: result.ratio };
        this.layout();
      }
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
}
