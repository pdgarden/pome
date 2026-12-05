import { Compartment, type Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';

/** Lines of context kept above and below the cursor when it scrolls into view (§5.4). */
export const CONTEXT_LINES = 4;

/** At most this share of the editor's height, so a short pane doesn't scroll on every move. */
const MAX_SHARE = 0.25;

/** CodeMirror's default, below which the margin never goes. */
const MIN_PX = 5;

/** The margin in pixels for a line height and an editor height. */
export function contextMargin(lineHeight: number, height: number): number {
  return Math.max(MIN_PX, Math.round(Math.min(CONTEXT_LINES * lineHeight, height * MAX_SHARE)));
}

const margin = new Compartment();

/**
 * Keeps `CONTEXT_LINES` around the cursor when moving or typing near the
 * top or bottom (Vim's `scrolloff`). CodeMirror's `cursorScrollMargin`
 * applies to transactions with `scrollIntoView` only: keyboard moves and
 * edits, not pointer selections (a click near the edge doesn't scroll) nor
 * explicit `scrollIntoView` effects (find, jumps: centered). The margin is
 * a pixel value, so it is re-measured when font or window size change.
 */
const follow = ViewPlugin.fromClass(
  class {
    private px = -1;
    private destroyed = false;
    constructor(private readonly view: EditorView) {
      this.measure();
    }
    update(u: ViewUpdate): void {
      if (u.geometryChanged) this.measure();
    }
    private measure(): void {
      this.view.requestMeasure({
        read: (v) => contextMargin(v.defaultLineHeight, v.scrollDOM.clientHeight),
        write: (px, v) => {
          if (px === this.px) return;
          this.px = px;
          // Reconfiguring isn't allowed during an update: next microtask.
          queueMicrotask(() => {
            if (!this.destroyed)
              v.dispatch({
                effects: margin.reconfigure(EditorView.cursorScrollMargin.of({ x: MIN_PX, y: px })),
              });
          });
        },
      });
    }
    destroy(): void {
      this.destroyed = true;
    }
  },
);

export function scrollContext(): Extension {
  return [margin.of(EditorView.cursorScrollMargin.of(MIN_PX)), follow];
}
