/**
 * `Ctrl+Tab` / `Ctrl+Shift+Tab` (EDITOR_SPEC §4.1): the most recently used
 * tabs in a small list while `Ctrl` is held; each press moves the selection,
 * releasing `Ctrl` switches, `Esc` cancels (VS Code). The list takes the
 * focus, so `Ctrl`'s release reaches the shell wherever the key was pressed
 * (editor or preview iframe). Loaded with the tab bar.
 */
import { OVERLAY_ATTR } from './commands';

export interface SwitcherItem {
  id: string;
  label: string;
  title: string;
}

export interface SwitcherHost {
  /** Tabs, most recently used first (the active one first). */
  items: () => SwitcherItem[];
  /** Switches to this tab (also gives the focus to its pane). */
  commit: (id: string) => void;
  /** Cancelled: the focus goes back where it was. */
  restoreFocus: () => void;
}

/** Index after `step` presses from `at` in a list of `n` (wrapping). */
export function cycleIndex(at: number, step: number, n: number): number {
  return n ? (((at + step) % n) + n) % n : 0;
}

let open: Switcher | null = null;

/**
 * A press of `Ctrl+Tab` (`step` 1) or `Ctrl+Shift+Tab` (-1). `held` = `Ctrl`
 * is down: the list stays until it is released; else (palette) it switches
 * at once.
 */
export function cycleTabs(host: SwitcherHost, step: 1 | -1, held: boolean): void {
  if (open) {
    open.move(step);
    return;
  }
  const items = host.items();
  if (items.length < 2) return;
  const to = cycleIndex(0, step, items.length);
  const target = items[to];
  if (!held) {
    if (target) host.commit(target.id);
    return;
  }
  open = new Switcher(host, items, to);
}

class Switcher {
  private readonly root: HTMLElement;
  private readonly rows: HTMLElement[];
  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === 'Control') this.finish(true);
  };
  private readonly onBlur = (): void => this.finish(false);

  constructor(
    private readonly host: SwitcherHost,
    private readonly items: SwitcherItem[],
    private at: number,
  ) {
    const root = document.createElement('div');
    root.className = 'tab-switcher quick-pick';
    root.setAttribute(OVERLAY_ATTR, '');
    root.setAttribute('role', 'listbox');
    root.setAttribute('aria-label', 'Recently used tabs');
    root.tabIndex = -1;
    this.rows = items.map((item, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      row.setAttribute('role', 'option');
      row.title = item.title;
      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = item.label;
      row.append(label);
      row.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.at = i;
        this.finish(true);
      });
      return row;
    });
    root.append(...this.rows);
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.finish(false);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        this.finish(true);
      }
    });
    this.root = root;
    document.body.append(root);
    this.select();
    root.focus();
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('blur', this.onBlur);
  }

  move(step: number): void {
    this.at = cycleIndex(this.at, step, this.items.length);
    this.select();
  }

  private select(): void {
    this.rows.forEach((r, i) => r.setAttribute('aria-selected', String(i === this.at)));
    this.rows[this.at]?.scrollIntoView({ block: 'nearest' });
  }

  private finish(commit: boolean): void {
    if (open !== this) return;
    open = null;
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('blur', this.onBlur);
    this.root.remove();
    const target = this.items[this.at];
    if (commit && target) this.host.commit(target.id);
    else this.host.restoreFocus();
  }
}
