/**
 * The right edge of the outline panel (EDITOR_SPEC §5.6): dragged to resize
 * it, double-clicked for the default width. In the panel's lazy chunk; works
 * only during a drag. Same look and gesture as Split's divider (`Views`).
 */
import { clampOutline, OUTLINE_WIDTH } from './layout';

/** Width of the grab area, centered on the panel's border (px). */
const HIT = 6;

export interface ResizeHost {
  /** A new width while dragging: laid out now, not saved. */
  resize: (width: number) => void;
  /** The drag is over (or reset): the width to save. */
  save: (width: number) => void;
}

export class OutlineResizer {
  private readonly el = document.createElement('div');

  constructor(
    private readonly panel: HTMLElement,
    private readonly host: ResizeHost,
  ) {
    const { el } = this;
    el.className = 'divider row outline-resize';
    el.setAttribute('role', 'separator');
    el.setAttribute('aria-orientation', 'vertical');
    el.title = 'Drag to resize, double-click to reset';
    el.addEventListener('mousedown', (e) => e.preventDefault()); // the editor keeps the focus
    el.addEventListener('pointerdown', (e) => this.start(e));
    el.addEventListener('dblclick', () => {
      host.resize(OUTLINE_WIDTH);
      host.save(OUTLINE_WIDTH);
    });
    // A sibling: inside, it would scroll away with the list.
    panel.after(el);
  }

  /** On the border of the panel, `width` px wide; `0`: the panel is hidden. */
  place(width: number): void {
    this.el.hidden = width === 0;
    this.el.style.left = `${width - HIT / 2}px`;
  }

  private start(down: PointerEvent): void {
    if (down.button !== 0) return;
    down.preventDefault();
    const { el, host } = this;
    const from = this.panel.offsetWidth;
    const room = this.panel.parentElement?.clientWidth ?? 0;
    let width = from;
    el.setPointerCapture(down.pointerId);
    el.classList.add('dragging');
    document.body.classList.add('dragging');

    const move = (e: PointerEvent): void => {
      const next = clampOutline(from + e.clientX - down.clientX, room);
      if (next === width) return;
      width = next;
      host.resize(width);
    };
    const end = (): void => {
      el.classList.remove('dragging');
      document.body.classList.remove('dragging');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      if (el.hasPointerCapture(down.pointerId)) el.releasePointerCapture(down.pointerId);
      if (width !== from) host.save(width);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
}
