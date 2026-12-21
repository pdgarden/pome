/**
 * Quick pick (EDITOR_SPEC §10): the list overlay at the top center of the
 * window behind the command palette, "Reopen with Encoding…" and the
 * pickers of later steps (go to heading, completion…). Fuzzy filter with the
 * matched characters highlighted, `↑` / `↓` / `PageUp` / `PageDown` /
 * `Enter` / `Esc`, mouse. Rows can come under section titles, have a second
 * line, and act in place, the pick staying open (`onEnter`: Change
 * Setting…), with a second action on `Mod+Backspace` (`onAction`: reset it).
 * Loaded on first use.
 *
 * The focus goes back (`restoreFocus`) **before** the promise resolves, so a
 * caller running a command afterwards finds the focus where it was.
 */
import { OVERLAY_ATTR } from './commands';
import { rank, type Ranked } from './fuzzy';

export interface QuickPickItem<T> {
  label: string;
  /** Muted text after the label (a path, an encoding name). */
  description?: string;
  /** Right-aligned keys (`⌘S`, chords separated by a space). */
  keys?: string;
  /** Keys of the row's second action (`⌘⌫`, `onAction`), shown while it is selected. */
  action?: string;
  /** Indentation level (headings by level in go to heading). */
  indent?: number;
  /** Small right-aligned tag (`open`, `recent`). */
  tag?: string;
  /** Second line (a setting's description). */
  detail?: string;
  /** Title row above the first item of each section, while the query is empty. */
  section?: string;
  /** What screen readers say instead of the row's texts. */
  ariaLabel?: string;
  /** A message, not a choice: `Enter` does nothing on it. */
  disabled?: boolean;
  value: T;
}

/** Fixed items, fuzzy filtered, or items computed from the query (go to line). */
export type QuickPickSource<T> =
  readonly QuickPickItem<T>[] | ((query: string) => readonly QuickPickItem<T>[]);

/** The open pick, for `onEnter`. */
export interface OpenPick<T> {
  query: string;
  /** New contents for the rows shown (same values), in place; rows left out go. */
  update: (items: readonly QuickPickItem<T>[]) => void;
}

export interface QuickPickOptions<T> {
  placeholder: string;
  /** Accessible name of the dialog; the placeholder when absent. */
  title?: string;
  /** The highlighted item changed (go to heading previews it, step 19). */
  onActive?: (item: QuickPickItem<T> | undefined) => void;
  /** Filter on the label only (default) or the label and the description. */
  matchOn?: 'label' | 'all';
  /** Value highlighted first (the current encoding). */
  active?: T;
  /** Text in the field at first, selected. */
  query?: string;
  /** Replaces the fuzzy filter on the label. */
  filter?: (
    items: readonly QuickPickItem<T>[],
    query: string,
  ) => readonly Ranked<QuickPickItem<T>>[];
  /** A row was chosen: `true` = done in place, the pick stays open. */
  onEnter?: (value: T, pick: OpenPick<T>) => boolean;
  /** `Mod+Backspace` (or a click on its keys) on a row with an `action`; the pick stays open. */
  onAction?: (value: T, pick: OpenPick<T>) => void;
  /** The pick is drawn: `update` as in `OpenPick`, valid until it closes. */
  onOpen?: (update: OpenPick<T>['update']) => void;
  /** What `Esc` resolves to (a sub-pick: back to its list) instead of `undefined`. */
  escape?: T;
  /** Gives the focus back; the element focused before by default. `value` = the answer. */
  restoreFocus?: (value: T | undefined) => void;
  /** `Mod+Enter` chooses `modEnter(value)` (Open Recent: a new window). */
  modEnter?: (value: T) => T;
  /** `true` on macOS (`Mod` = `Cmd`). */
  mac?: boolean;
  /** Extra class on the dialog (`recent-pick`: name, then its folder). */
  className?: string;
}

let open: { close: () => void } | null = null;

/** The value chosen, or `undefined` (`Esc`, a click outside, another pick opened). */
export function quickPick<T>(
  source: QuickPickSource<T>,
  o: QuickPickOptions<T>,
): Promise<T | undefined> {
  open?.close();
  return new Promise((resolve) => {
    const previous = document.activeElement as HTMLElement | null;
    const root = document.createElement('div');
    root.className = o.className ? `quick-pick ${o.className}` : 'quick-pick';
    root.setAttribute(OVERLAY_ATTR, '');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', o.title ?? o.placeholder);
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = o.placeholder;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'true');
    const list = document.createElement('ul');
    list.setAttribute('role', 'listbox');
    list.id = 'quick-pick-list';
    input.setAttribute('aria-controls', list.id);
    // Says a row that changed in place: the active descendant didn't.
    const status = document.createElement('div');
    status.className = 'pick-status';
    status.setAttribute('role', 'status');
    root.append(input, list, status);
    if (o.query) input.value = o.query;

    const label = (i: QuickPickItem<T>): string =>
      o.matchOn === 'all' && i.description ? `${i.label} ${i.description}` : i.label;
    let items = typeof source === 'function' ? [] : source;
    const filter = (query: string): readonly Ranked<QuickPickItem<T>>[] => {
      if (typeof source === 'function')
        return source(query).map((item) => ({ item, match: { score: 0, positions: [] } }));
      return o.filter ? o.filter(items, query) : rank(items, query, label);
    };
    let shown = filter(input.value);
    let active = Math.max(
      0,
      shown.findIndex(({ item }) => o.active !== undefined && item.value === o.active),
    );

    const row = ({ item, match }: Ranked<QuickPickItem<T>>, i: number): HTMLLIElement => {
      const li = document.createElement('li');
      li.id = `quick-pick-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === active));
      if (item.ariaLabel) li.setAttribute('aria-label', item.ariaLabel);
      if (item.disabled) li.setAttribute('aria-disabled', 'true');
      if (item.indent) li.style.paddingLeft = `${8 + item.indent * 16}px`;
      li.append(marked('label', item.label, match.positions));
      if (item.description) li.append(marked('description', item.description, []));
      if (item.tag)
        li.append(
          Object.assign(document.createElement('span'), {
            className: 'tag',
            textContent: item.tag,
          }),
        );
      if (item.keys) {
        const k = document.createElement('span');
        k.className = 'keys';
        for (const stroke of item.keys.split(' '))
          k.append(Object.assign(document.createElement('kbd'), { textContent: stroke }));
        li.append(k);
      }
      if (item.action) {
        li.setAttribute('aria-keyshortcuts', o.mac ? 'Meta+Backspace' : 'Control+Backspace');
        const k = document.createElement('span');
        k.className = 'keys action';
        k.append(Object.assign(document.createElement('kbd'), { textContent: item.action }));
        k.addEventListener('mousedown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          active = i;
          act(item);
        });
        li.append(k);
      }
      if (item.detail)
        li.append(
          Object.assign(document.createElement('span'), {
            className: 'detail',
            textContent: item.detail,
          }),
        );
      li.addEventListener('mousedown', (e) => {
        e.preventDefault();
        active = i;
        choose(item);
      });
      return li;
    };

    let lastActive: QuickPickItem<T> | undefined;
    const draw = (): void => {
      const rows = shown.map(row);
      const titled = !input.value.trim();
      const { scrollTop } = list;
      list.replaceChildren(
        ...rows.flatMap((li, i) => {
          const section = titled ? shown[i]?.item.section : undefined;
          return section && section !== shown[i - 1]?.item.section ? [heading(section), li] : [li];
        }),
      );
      list.scrollTop = active ? scrollTop : 0;
      const el = rows[active];
      if (active) el?.scrollIntoView({ block: 'nearest' });
      if (el) input.setAttribute('aria-activedescendant', el.id);
      else input.removeAttribute('aria-activedescendant');
      const item = shown[active]?.item;
      if (item !== lastActive) {
        lastActive = item;
        o.onActive?.(item);
      }
    };

    const announce = (): void => {
      const item = shown[active]?.item;
      status.textContent = item ? (item.ariaLabel ?? item.label) : '';
    };
    const update = (fresh: readonly QuickPickItem<T>[]): void => {
      if (closed) return;
      items = fresh;
      // The rows stay where they are, even if they no longer match the query.
      const byValue = new Map(fresh.map((i) => [i.value, i]));
      shown = shown.flatMap((r) => {
        const item = byValue.get(r.item.value);
        return item ? [{ ...r, item }] : [];
      });
      if (!shown.length) shown = filter(input.value);
      active = Math.max(0, Math.min(active, shown.length - 1));
      draw();
      announce();
    };
    const act = (item: QuickPickItem<T>): void =>
      o.onAction?.(item.value, { query: input.value, update });
    const choose = (item: QuickPickItem<T>, mod = false): void => {
      if (item.disabled || o.onEnter?.(item.value, { query: input.value, update })) return;
      done(mod && o.modEnter ? o.modEnter(item.value) : item.value);
    };

    let closed = false;
    const close = (value: T | undefined, restore = true): void => {
      if (closed) return;
      closed = true;
      root.remove();
      document.removeEventListener('mousedown', outside, true);
      open = null;
      if (restore) {
        if (o.restoreFocus) o.restoreFocus(value);
        else previous?.focus();
      }
      resolve(value);
    };
    const done = (value: T | undefined): void => close(value);
    const outside = (e: MouseEvent): void => {
      if (!root.contains(e.target as Node)) close(undefined);
    };
    open = { close: () => close(undefined) };

    // Clicks inside keep the focus in the field; focus leaving it within the
    // window (a click in the preview iframe) cancels, leaving the focus there.
    root.addEventListener('mousedown', (e) => {
      if (e.target !== input) e.preventDefault();
    });
    input.addEventListener('blur', () => {
      // The window going to the background keeps the pick open.
      if (document.hasFocus()) close(undefined, false);
    });

    input.addEventListener('input', () => {
      shown = filter(input.value);
      active = 0;
      draw();
      if (shown[0]?.item.disabled) announce();
    });
    const rowHeight = (): number =>
      list.querySelector<HTMLElement>('[role=option]')?.offsetHeight || 26;
    input.addEventListener('keydown', (e) => {
      // App shortcuts already ran (capture phase); these keys stay here.
      e.stopPropagation();
      const n = shown.length;
      const page = Math.max(1, Math.floor(list.clientHeight / rowHeight()) - 1);
      const move = (to: number): void => {
        e.preventDefault();
        if (n) active = Math.min(n - 1, Math.max(0, to));
        draw();
      };
      if (e.isComposing) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (n) active = (active + 1) % n;
        draw();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (n) active = (active + n - 1) % n;
        draw();
      } else if (e.key === 'PageDown') move(active + page);
      else if (e.key === 'PageUp') move(active - page);
      else if (e.key === 'Enter') {
        e.preventDefault();
        const item = shown[active]?.item;
        if (item) choose(item, o.mac ? e.metaKey : e.ctrlKey);
      } else if (e.key === 'Backspace' && (o.mac ? e.metaKey : e.ctrlKey)) {
        // On a row without an action: the field's own (delete to the start).
        const item = shown[active]?.item;
        if (!item?.action || !o.onAction) return;
        e.preventDefault();
        act(item);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close(o.escape);
      } else if (e.key === 'Tab') {
        e.preventDefault(); // the focus stays in the dialog
      }
    });

    document.body.append(root);
    document.addEventListener('mousedown', outside, true);
    draw();
    input.focus();
    if (o.query) input.select();
    o.onOpen?.(update);
  });
}

/** A section's title: not an option, skipped by the arrows. */
function heading(text: string): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'section';
  li.setAttribute('role', 'presentation');
  li.textContent = text;
  li.addEventListener('mousedown', (e) => e.preventDefault());
  return li;
}

/** `text` in a span of class `cls`, the characters at `positions` in `<mark>`s. */
function marked(cls: string, text: string, positions: readonly number[]): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = cls;
  if (!positions.length) {
    span.textContent = text;
    return span;
  }
  const marks = new Set(positions);
  let run = '';
  let inMark = false;
  const flush = (): void => {
    if (!run) return;
    span.append(inMark ? Object.assign(document.createElement('mark'), { textContent: run }) : run);
    run = '';
  };
  // Positions are UTF-16 indices; labels are BMP text in practice.
  for (let k = 0; k < text.length; k++) {
    const m = marks.has(k);
    if (m !== inMark) {
      flush();
      inMark = m;
    }
    run += text.charAt(k);
  }
  flush();
  return span;
}
