/**
 * Toasts (EDITOR_SPEC §10 "Notifications", RENDERING_SPEC §5): a small
 * message at the bottom center. Info fades after 1.4 s; errors stay until
 * dismissed and may carry actions ("Open log folder"). The preview reuses
 * the component later. Buttons never take focus.
 */

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastOptions {
  kind?: 'info' | 'error';
  actions?: ToastAction[];
  /** Info toasts: how long it stays (default 1.4 s); `Infinity` = until dismissed. */
  durationMs?: number;
}

/** RENDERING_SPEC §5. */
export const INFO_MS = 1400;

/** A shown toast. */
export interface ToastHandle {
  /** Removes it (nothing if it is gone already). */
  dismiss: () => void;
}

export class Toasts {
  /** Shown messages, so the same one isn't stacked twice. */
  private readonly shown = new Map<string, HTMLElement>();

  constructor(private readonly root: HTMLElement) {
    root.addEventListener('mousedown', (e) => e.preventDefault());
  }

  show(message: string, o: ToastOptions = {}): ToastHandle {
    const kind = o.kind ?? 'info';
    this.shown.get(message)?.remove();
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    const text = document.createElement('span');
    text.className = 'message';
    text.textContent = message;
    el.append(text);
    const close = (): void => {
      el.remove();
      if (this.shown.get(message) === el) this.shown.delete(message);
    };
    for (const a of o.actions ?? [])
      el.append(
        this.button(a.label, () => {
          close();
          a.run();
        }),
      );
    const duration = kind === 'error' ? Infinity : (o.durationMs ?? INFO_MS);
    if (duration === Infinity) {
      const x = this.button('×', close);
      x.className = 'close';
      x.title = 'Dismiss';
      x.setAttribute('aria-label', 'Dismiss');
      el.append(x);
    } else {
      setTimeout(close, duration);
    }
    this.root.append(el);
    this.shown.set(message, el);
    return { dismiss: close };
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

/**
 * The error toast of a lasting problem (§10: `settings.json`,
 * `keybindings.json`): one at a time, replaced when the problem changes,
 * removed when it is gone. Dismissed by the user, it comes back only for
 * another problem.
 */
export class ProblemToast {
  private message: string | null = null;
  private toast: ToastHandle | undefined;

  constructor(
    private readonly toasts: Toasts,
    private readonly actions: ToastAction[],
  ) {}

  /**
   * The current problem, `null` = none. `seen`: the user sees it where they
   * type (their own save): no new toast, an outdated one is removed.
   */
  set(message: string | null, seen = false): void {
    if (message === this.message) return;
    this.toast?.dismiss();
    // A problem not shown is not remembered: an outside change shows it.
    this.message = seen ? null : message;
    this.toast =
      this.message === null
        ? undefined
        : this.toasts.show(this.message, { kind: 'error', actions: this.actions });
  }

  /** A toast was shown for the current problem (dismissed since or not). */
  get shown(): boolean {
    return this.message !== null;
  }
}
