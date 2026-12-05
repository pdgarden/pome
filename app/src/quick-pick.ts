/**
 * Quick pick (EDITOR_SPEC §10): the list overlay at the top center of the
 * window behind the command palette, "Reopen with Encoding…" and the
 * pickers of later steps (go to heading, completion…). Fuzzy filter with the
 * matched characters highlighted, `↑` / `↓` / `PageUp` / `PageDown` /
 * `Enter` / `Esc`, mouse. Loaded on first use.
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
  /** Indentation level (headings by level in go to heading). */
  indent?: number;
  /** Small right-aligned tag (`open`, `recent`). */
  tag?: string;
  /** Matched characters of the label / description (items computed from the query). */
  highlights?: readonly number[];
  descriptionHighlights?: readonly number[];
  value: T;
}

/** Fixed items, fuzzy filtered, or items computed from the query (go to line). */
export type QuickPickSource<T> =
  readonly QuickPickItem<T>[] | ((query: string) => readonly QuickPickItem<T>[]);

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
  /** Gives the focus back; the element focused before by default. */
  restoreFocus?: () => void;
  /** `Mod+Enter` chooses `modEnter(value)` (Quick Open: a new window). */
  modEnter?: (value: T) => T;
  /** The pick is shown: `refresh` filters again (items streamed in). */
  onShow?: (control: { refresh: () => void }) => void;
  /** `true` on macOS (`Mod` = `Cmd`). */
  mac?: boolean;
  /** Text typed in the field at first. */
  initialQuery?: string;
  /** Extra class on the dialog (`quick-open`: name, then its folder). */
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
    root.append(input, list);

    const label = (i: QuickPickItem<T>): string =>
      o.matchOn === 'all' && i.description ? `${i.label} ${i.description}` : i.label;
    const filter = (query: string): Ranked<QuickPickItem<T>>[] =>
      typeof source === 'function'
        ? source(query).map((item) => ({
            item,
            match: { score: 0, positions: [...(item.highlights ?? [])] },
          }))
        : rank(source, query, label);
    input.value = o.initialQuery ?? '';
    let shown: Ranked<QuickPickItem<T>>[] = filter(input.value);
    let active = Math.max(
      0,
      shown.findIndex(({ item }) => o.active !== undefined && item.value === o.active),
    );

    const row = ({ item, match }: Ranked<QuickPickItem<T>>, i: number): HTMLLIElement => {
      const li = document.createElement('li');
      li.id = `quick-pick-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === active));
      if (item.indent) li.style.paddingLeft = `${8 + item.indent * 16}px`;
      li.append(marked('label', item.label, match.positions));
      if (item.description)
        li.append(marked('description', item.description, item.descriptionHighlights ?? []));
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
      li.addEventListener('mousedown', (e) => {
        e.preventDefault();
        done(item.value);
      });
      return li;
    };

    let lastActive: QuickPickItem<T> | undefined;
    const draw = (): void => {
      list.replaceChildren(...shown.map(row));
      const el = list.children[active];
      el?.scrollIntoView({ block: 'nearest' });
      if (el) input.setAttribute('aria-activedescendant', el.id);
      else input.removeAttribute('aria-activedescendant');
      const item = shown[active]?.item;
      if (item !== lastActive) {
        lastActive = item;
        o.onActive?.(item);
      }
    };

    let closed = false;
    const close = (value: T | undefined, restore = true): void => {
      if (closed) return;
      closed = true;
      root.remove();
      document.removeEventListener('mousedown', outside, true);
      open = null;
      if (restore) {
        if (o.restoreFocus) o.restoreFocus();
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
    });
    input.addEventListener('keydown', (e) => {
      // App shortcuts already ran (capture phase); these keys stay here.
      e.stopPropagation();
      const n = shown.length;
      const page = Math.max(1, Math.floor(list.clientHeight / 26) - 1);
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
        const mod = o.mac ? e.metaKey : e.ctrlKey;
        if (item) done(mod && o.modEnter ? o.modEnter(item.value) : item.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close(undefined);
      } else if (e.key === 'Tab') {
        e.preventDefault(); // the focus stays in the dialog
      }
    });

    document.body.append(root);
    document.addEventListener('mousedown', outside, true);
    draw();
    input.focus();
    o.onShow?.({
      refresh: () => {
        if (closed) return;
        const keep = shown[active]?.item.value;
        shown = filter(input.value);
        const at = shown.findIndex(({ item }) => item.value === keep);
        active = Math.max(0, at);
        draw();
      },
    });
  });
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
