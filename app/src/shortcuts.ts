/**
 * Shortcut reference (`F1`, EDITOR_SPEC §10): every binding of the keymap
 * (app keys, chords, editing keys, the preview's single keys) grouped by
 * area, searchable, conflicts flagged (§12); a row runs its command. Loaded
 * on first use. Keys are written by `formatKeybinding`, shared with the
 * preview's help overlay (letters uppercase).
 */
import { OVERLAY_ATTR } from './commands';
import type { Keybinding } from './keybindings';
import { formatKeybinding } from './keybindings';

const AREAS: [prefix: string, area: string][] = [
  ['palette.', 'General'],
  ['help.', 'General'],
  ['settings.', 'General'],
  ['app.', 'General'],
  ['file.', 'File'],
  ['window.', 'File'],
  ['tab.', 'Tabs'],
  ['edit.', 'Edit'],
  ['selection.', 'Selection'],
  ['view.', 'View'],
  ['focus.', 'View'],
  ['theme.', 'View'],
  ['go.', 'Go'],
  ['preview.', 'Preview'],
];
const ORDER = ['General', 'File', 'Tabs', 'Edit', 'Selection', 'View', 'Go', 'Preview', 'Other'];

/** Area of a binding: the preview's single keys are under Preview whatever their command. */
export function areaOf(b: Keybinding): string {
  if (b.when && /\bpreviewSingleKeys\b/.test(b.when)) return 'Preview';
  return AREAS.find(([p]) => b.command.startsWith(p))?.[1] ?? 'Other';
}

/** Alternatives (`||`) of terms (`&&`); editing keys need the editor's focus. */
function alternatives(b: Keybinding): string[][] {
  const clause = b.editor ? `editorFocus && (${b.when ?? 'true'})` : (b.when ?? 'true');
  // `editorFocus && (x || y)` is not parsed by `evaluateWhen` either: keep it flat.
  const flat = clause.replace(/[()]/g, '');
  return flat.split('||').map((alt) =>
    alt
      .split('&&')
      .map((t) => t.trim().replace(/\s+/g, ' '))
      .filter((t) => t && t !== 'true'),
  );
}

const FOCUS = ['editorFocus', 'previewFocus'];

function contradicts(a: string, b: string): boolean {
  if (a === `!${b}` || b === `!${a}`) return true;
  if (a !== b && FOCUS.includes(a) && FOCUS.includes(b)) return true;
  const eq = (t: string): [string, string, string] | null => {
    const m = /^([\w.]+) ?(==|!=) ?'?([^']*?)'?$/.exec(t);
    return m ? [m[1] ?? '', m[2] ?? '', m[3] ?? ''] : null;
  };
  const x = eq(a);
  const y = eq(b);
  if (!x || !y || x[0] !== y[0]) return false;
  if (x[1] === '==' && y[1] === '==') return x[2] !== y[2];
  return x[1] !== y[1] && x[2] === y[2];
}

/** Two `when`s can hold at the same time (no term of one contradicts the other). */
export function overlap(a: Keybinding, b: Keybinding): boolean {
  return alternatives(a).some((x) =>
    alternatives(b).some((y) => !x.some((s) => y.some((t) => contradicts(s, t)))),
  );
}

export interface Clash {
  /** Commands sharing the key in an overlapping context. */
  conflicts: string[];
  /** A user binding (later) that takes the key from this default one. */
  overriddenBy?: string;
}

/**
 * Bindings sharing a key with another command whose `when` can hold at the
 * same time (VS Code's "conflicts"). A default binding taken over by a later
 * user binding (`keybindings.json`) is "overridden", not a conflict.
 */
export function conflicts(bindings: readonly Keybinding[], mac: boolean): Map<Keybinding, Clash> {
  const byKey = new Map<string, Keybinding[]>();
  for (const b of bindings) {
    const k = formatKeybinding(b.key, mac);
    byKey.set(k, [...(byKey.get(k) ?? []), b]);
  }
  const out = new Map<Keybinding, Clash>();
  const get = (b: Keybinding): Clash => {
    let c = out.get(b);
    if (!c) out.set(b, (c = { conflicts: [] }));
    return c;
  };
  for (const group of byKey.values()) {
    group.forEach((a, i) => {
      for (const b of group.slice(i + 1)) {
        if (b.command === a.command || !overlap(a, b)) continue;
        if (b.user && !a.user) get(a).overriddenBy = b.command;
        else {
          get(a).conflicts.push(b.command);
          get(b).conflicts.push(a.command);
        }
      }
    });
  }
  return out;
}

export interface ReferenceRow {
  area: string;
  keys: string;
  title: string;
  command: string;
  /** Commands sharing the key in an overlapping context. */
  conflicts: string[];
  /** From `keybindings.json` (its line). */
  user?: number;
  /** Title of the user binding taking this default's key. */
  overriddenBy?: string;
  /** A default binding removed by `keybindings.json`. */
  removed?: boolean;
}

export function referenceRows(
  bindings: readonly Keybinding[],
  title: (command: string) => string,
  mac: boolean,
  removed: readonly Keybinding[] = [],
): ReferenceRow[] {
  const clash = conflicts(bindings, mac);
  const all = [...bindings, ...removed];
  const rows = all.map((b, i) => {
    const c = clash.get(b);
    const row: ReferenceRow = {
      area: areaOf(b),
      keys: formatKeybinding(b.key, mac),
      title: title(b.command),
      command: b.command,
      conflicts: (c?.conflicts ?? []).map(title),
    };
    if (b.user) row.user = b.user.line;
    if (c?.overriddenBy) row.overriddenBy = title(c.overriddenBy);
    if (i >= bindings.length) row.removed = true;
    return { row, i };
  });
  // By area, keymap order within an area.
  return rows
    .sort((a, b) => ORDER.indexOf(a.row.area) - ORDER.indexOf(b.row.area) || a.i - b.i)
    .map((r) => r.row);
}

/** Rows whose title, keys, command id or area contain every word of the query. */
export function filterRows(rows: readonly ReferenceRow[], query: string): ReferenceRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...rows];
  return rows.filter((r) => {
    const tags = `${r.user ? 'user' : ''} ${r.overriddenBy ? 'overridden' : ''} ${r.removed ? 'removed' : ''} ${r.conflicts.length ? 'conflict' : ''}`;
    const hay = `${r.title} ${r.keys} ${r.command} ${r.area} ${tags}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export interface ShortcutsOptions {
  rows: readonly ReferenceRow[];
  restoreFocus: () => void;
  run: (command: string) => void;
}

let openClose: (() => void) | null = null;

/** Opens the reference (or closes it if open: `F1` toggles). */
export function toggleShortcuts(o: ShortcutsOptions): void {
  if (openClose) {
    openClose();
    return;
  }
  const root = document.createElement('div');
  root.className = 'quick-pick shortcuts';
  root.setAttribute(OVERLAY_ATTR, '');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Keyboard shortcuts');
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Search keyboard shortcuts (a command or a key)';
  input.spellcheck = false;
  input.autocomplete = 'off';
  const list = document.createElement('div');
  list.className = 'list';
  list.setAttribute('role', 'listbox');
  list.id = 'shortcuts-list';
  input.setAttribute('aria-controls', list.id);
  root.append(input, list);

  let shown = [...o.rows];
  let active = 0;
  let closed = false;

  const close = (restore = true): void => {
    if (closed) return;
    closed = true;
    openClose = null;
    root.remove();
    document.removeEventListener('mousedown', outside, true);
    if (restore) o.restoreFocus();
  };
  const runRow = (r: ReferenceRow): void => {
    close();
    o.run(r.command);
  };
  const outside = (e: MouseEvent): void => {
    if (!root.contains(e.target as Node)) close();
  };

  const draw = (): void => {
    const nodes: HTMLElement[] = [];
    let area = '';
    shown.forEach((r, i) => {
      if (r.area !== area) {
        area = r.area;
        nodes.push(Object.assign(document.createElement('h3'), { textContent: area }));
      }
      const row = document.createElement('div');
      row.className = 'row';
      row.id = `shortcut-${i}`;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(i === active));
      const keys = document.createElement('span');
      keys.className = 'keys';
      for (const stroke of r.keys.split(' '))
        keys.append(Object.assign(document.createElement('kbd'), { textContent: stroke }));
      const title = Object.assign(document.createElement('span'), {
        className: 'label',
        textContent: r.title,
      });
      row.append(title, keys);
      const note = (cls: string, text: string, tip?: string): void => {
        const span = Object.assign(document.createElement('span'), {
          className: cls,
          textContent: text,
        });
        if (tip) span.title = tip;
        title.append(span);
      };
      if (r.user) note('user', 'user', `keybindings.json, line ${r.user}`);
      if (r.overriddenBy) {
        row.classList.add('is-overridden');
        note('overridden', `overridden by ${r.overriddenBy}`);
      }
      if (r.removed) {
        row.classList.add('is-removed');
        note('removed', 'removed', 'Removed by keybindings.json');
      }
      if (r.conflicts.length) {
        const warn = Object.assign(document.createElement('span'), {
          className: 'conflict',
          textContent: '⚠',
          title: `Same key as: ${r.conflicts.join(', ')}`,
        });
        warn.setAttribute('aria-label', `conflicts with ${r.conflicts.join(', ')}`);
        title.append(' ', warn);
      }
      row.addEventListener('mousedown', (e) => {
        e.preventDefault();
        runRow(r);
      });
      nodes.push(row);
    });
    if (!nodes.length)
      nodes.push(
        Object.assign(document.createElement('p'), {
          className: 'empty',
          textContent: 'No shortcut found',
        }),
      );
    list.replaceChildren(...nodes);
    const el = document.getElementById(`shortcut-${active}`);
    el?.scrollIntoView({ block: 'nearest' });
    if (el) input.setAttribute('aria-activedescendant', el.id);
  };

  root.addEventListener('mousedown', (e) => {
    if (e.target !== input) e.preventDefault();
  });
  input.addEventListener('blur', () => {
    if (document.hasFocus()) close(false);
  });
  input.addEventListener('input', () => {
    shown = filterRows(o.rows, input.value);
    active = 0;
    draw();
  });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    const n = shown.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) active = (active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      draw();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const r = shown[active];
      if (r) runRow(r);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      e.preventDefault();
    }
  });

  openClose = () => close();
  document.body.append(root);
  document.addEventListener('mousedown', outside, true);
  draw();
  input.focus();
}
