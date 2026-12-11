/**
 * Non-blocking banners above the panes (EDITOR_SPEC §4.4): "File changed on
 * disk", "File deleted on disk", "Restored unsaved changes", invalid
 * encoding. One banner per id; showing an id again replaces it. Buttons
 * never take focus, so the focused pane stays as it is.
 */

export interface BannerAction {
  label: string;
  run: () => void;
}

export interface BannerOptions {
  message: string;
  kind?: 'info' | 'warning';
  actions?: BannerAction[];
  /** Shows a `×` that just hides the banner (default true). */
  dismissible?: boolean;
}

export type BannerId =
  'changed' | 'deleted' | 'restored' | 'encoding' | 'error' | 'readonly' | 'rich-large';

export class Banners {
  private readonly shown = new Map<BannerId, HTMLElement>();

  /** The workspace below lays itself out again when the area changes height. */
  constructor(private readonly root: HTMLElement) {
    root.addEventListener('mousedown', (e) => e.preventDefault());
  }

  has(id: BannerId): boolean {
    return this.shown.has(id);
  }

  show(id: BannerId, o: BannerOptions): void {
    const el = document.createElement('div');
    el.className = `banner ${o.kind ?? 'info'}`;
    el.setAttribute('role', o.kind === 'warning' ? 'alert' : 'status');
    el.dataset.id = id;
    const text = document.createElement('span');
    text.className = 'message';
    text.textContent = o.message;
    el.append(text);
    for (const a of o.actions ?? [])
      el.append(
        this.button(a.label, () => {
          this.hide(id);
          a.run();
        }),
      );
    if (o.dismissible !== false) {
      const close = this.button('×', () => this.hide(id));
      close.className = 'close';
      close.title = 'Dismiss';
      close.setAttribute('aria-label', 'Dismiss');
      el.append(close);
    }
    const old = this.shown.get(id);
    if (old) old.replaceWith(el);
    else this.root.append(el);
    this.shown.set(id, el);
    this.root.hidden = false;
  }

  hide(id: BannerId): void {
    this.shown.get(id)?.remove();
    this.shown.delete(id);
    this.root.hidden = this.shown.size === 0;
  }

  private button(label: string, run: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.textContent = label;
    b.addEventListener('click', run);
    return b;
  }
}
