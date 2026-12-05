/**
 * The tab bar (EDITOR_SPEC §4.1): one element per tab (label, read-only
 * lock, close button that shows the dirty dot), keyed by tab id. Overflow:
 * tabs shrink to a minimum width, then the bar scrolls horizontally (wheel),
 * with a button listing every tab. Drag to reorder (pointer events), out
 * of the window to move the tab to a new window; middle-click closes, right-click asks the app for its context menu.
 * Keyboard use goes through commands. Loaded once a second tab opens.
 */

export interface TabItem {
  id: string;
  label: string;
  /** Tooltip: the full path. */
  title: string;
  dirty: boolean;
  readOnly: boolean;
  active: boolean;
}

export interface TabBarHost {
  activate: (id: string) => void;
  close: (id: string) => void;
  /** Moves the tab to index `to` (drag). */
  move: (id: string, to: number) => void;
  /** Right-click: the context menu at client coordinates. */
  menu: (id: string, x: number, y: number) => void;
  /** The overflow button: every tab in a list. */
  list: () => void;
  /** Dropped outside the window: to a new window there (screen px, §4.1). */
  detach: (id: string, screenX: number, screenY: number) => void;
}

/** Pointer travel before a press becomes a drag (px). */
const DRAG_START = 4;

const LOCK_SVG =
  '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M4 7V5a4 4 0 1 1 8 0v2h.5A1.5 1.5 0 0 1 14 8.5v5A1.5 1.5 0 0 1 12.5 15h-9A1.5 1.5 0 0 1 2 13.5v-5A1.5 1.5 0 0 1 3.5 7H4Zm1.5 0h5V5a2.5 2.5 0 0 0-5 0v2Z"/></svg>';

interface TabEl {
  root: HTMLElement;
  label: HTMLElement;
  lock: HTMLElement;
  item: TabItem | null;
}

export class TabBar {
  private readonly scroller: HTMLElement;
  private readonly listButton: HTMLButtonElement;
  private readonly els = new Map<string, TabEl>();
  private order: string[] = [];
  private drag: {
    id: string;
    pointer: number;
    x: number;
    y: number;
    moved: boolean;
    to: number;
  } | null = null;

  constructor(
    root: HTMLElement,
    private readonly host: TabBarHost,
  ) {
    root.replaceChildren();
    this.scroller = document.createElement('div');
    this.scroller.className = 'tabs';
    this.scroller.setAttribute('role', 'tablist');
    this.scroller.setAttribute('aria-label', 'Open documents');
    this.listButton = document.createElement('button');
    this.listButton.type = 'button';
    this.listButton.className = 'tab-list-button';
    this.listButton.title = 'Show all tabs';
    this.listButton.setAttribute('aria-label', 'Show all tabs');
    this.listButton.tabIndex = -1;
    this.listButton.textContent = '⌄';
    this.listButton.hidden = true;
    this.listButton.addEventListener('click', () => host.list());
    root.append(this.scroller, this.listButton);
    // Vertical wheels scroll the bar sideways.
    this.scroller.addEventListener(
      'wheel',
      (e) => {
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (!d) return;
        e.preventDefault();
        this.scroller.scrollLeft += d;
      },
      { passive: false },
    );
    new ResizeObserver(() => this.overflowChanged()).observe(this.scroller);
  }

  /** Shows these tabs, in order (cheap when nothing changed). */
  render(items: readonly TabItem[]): void {
    const ids = items.map((i) => i.id);
    for (const [id, el] of this.els) {
      if (ids.includes(id)) continue;
      el.root.remove();
      this.els.delete(id);
    }
    let changedOrder =
      ids.length !== this.order.length || ids.some((id, i) => this.order[i] !== id);
    for (const item of items) {
      let el = this.els.get(item.id);
      if (!el) {
        el = this.create(item.id);
        this.els.set(item.id, el);
        changedOrder = true;
      }
      this.update(el, item);
    }
    if (changedOrder) {
      for (const id of ids) {
        const el = this.els.get(id);
        if (el) this.scroller.append(el.root);
      }
      this.order = ids;
    }
    this.overflowChanged();
    this.revealActive();
  }

  /** The active tab scrolled into view (overflow). */
  revealActive(): void {
    const active = [...this.els.values()].find((e) => e.item?.active);
    if (!active) return;
    const s = this.scroller;
    const l = active.root.offsetLeft - s.offsetLeft;
    const r = l + active.root.offsetWidth;
    if (l < s.scrollLeft) s.scrollLeft = l;
    else if (r > s.scrollLeft + s.clientWidth) s.scrollLeft = r - s.clientWidth;
  }

  private overflowChanged(): void {
    this.listButton.hidden = this.scroller.scrollWidth <= this.scroller.clientWidth + 1;
  }

  private create(id: string): TabEl {
    const root = document.createElement('div');
    root.className = 'tab';
    root.setAttribute('role', 'tab');
    root.dataset.id = id;
    const lock = document.createElement('span');
    lock.className = 'tab-lock';
    lock.innerHTML = LOCK_SVG;
    const label = document.createElement('span');
    label.className = 'tab-label';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tab-close';
    close.tabIndex = -1;
    // Out of the accessibility tree: an assistive "press" on the tab would
    // otherwise press its close button (WebKit); `Mod+W` / the menu close it.
    close.setAttribute('aria-hidden', 'true');
    close.innerHTML =
      '<span class="x" aria-hidden="true">×</span><span class="dot" aria-hidden="true">●</span>';
    root.append(lock, label, close);
    close.addEventListener('pointerdown', (e) => e.stopPropagation());
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      this.host.close(id);
    });
    // Middle-click closes; never the browser's autoscroll.
    root.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    root.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      this.host.close(id);
    });
    root.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.host.menu(id, e.clientX, e.clientY);
    });
    root.addEventListener('pointerdown', (e) => this.pointerDown(id, e));
    // Assistive technology presses the tab with a click and no pointer.
    root.addEventListener('click', () => {
      if (!this.els.get(id)?.item?.active) this.host.activate(id);
    });
    root.addEventListener('pointermove', (e) => this.pointerMove(e));
    root.addEventListener('pointerup', (e) => this.pointerUp(e));
    root.addEventListener('pointercancel', () => this.endDrag(false));
    return { root, label, lock, item: null };
  }

  private update(el: TabEl, item: TabItem): void {
    const was = el.item;
    el.item = item;
    if (was && JSON.stringify(was) === JSON.stringify(item)) return;
    el.label.textContent = item.label;
    el.root.title = item.title;
    el.root.classList.toggle('active', item.active);
    el.root.classList.toggle('dirty', item.dirty);
    el.root.setAttribute('aria-selected', String(item.active));
    el.lock.hidden = !item.readOnly;
    el.root.setAttribute(
      'aria-label',
      `${item.label}${item.dirty ? ', unsaved' : ''}${item.readOnly ? ', read-only' : ''}`,
    );
  }

  private pointerDown(id: string, e: PointerEvent): void {
    if (e.button !== 0) return;
    // Activated on press (VS Code); the drag starts after a few pixels.
    this.host.activate(id);
    this.drag = {
      id,
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      to: this.order.indexOf(id),
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  private pointerMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.hypot(dx, e.clientY - d.y) < DRAG_START) return;
    const el = this.els.get(d.id)?.root;
    if (!el) return;
    if (!d.moved) {
      d.moved = true;
      el.classList.add('dragging');
    }
    el.style.transform = `translateX(${dx}px)`;
    // The drop index: tabs whose center the pointer passed.
    const x = e.clientX;
    let to = 0;
    for (const id of this.order) {
      if (id === d.id) continue;
      const r = this.els.get(id)?.root.getBoundingClientRect();
      if (r && x > r.left + r.width / 2) to++;
    }
    d.to = to;
    for (const [id, other] of this.els)
      other.root.classList.toggle('drop-before', id !== d.id && this.dropTarget(to) === id);
  }

  /** The tab the dragged one lands before (`null` = at the end). */
  private dropTarget(to: number): string | null {
    const rest = this.order.filter((id) => id !== this.drag?.id);
    return rest[to] ?? null;
  }

  private pointerUp(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    const outside =
      e.clientX < 0 ||
      e.clientY < 0 ||
      e.clientX >= window.innerWidth ||
      e.clientY >= window.innerHeight;
    if (d.moved && outside) {
      this.endDrag(false);
      this.host.detach(d.id, e.screenX, e.screenY);
      return;
    }
    this.endDrag(d.moved);
  }

  private endDrag(drop: boolean): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    const el = this.els.get(d.id)?.root;
    if (el) {
      el.classList.remove('dragging');
      el.style.transform = '';
    }
    for (const other of this.els.values()) other.root.classList.remove('drop-before');
    if (drop && d.moved && d.to !== this.order.indexOf(d.id)) this.host.move(d.id, d.to);
  }
}
