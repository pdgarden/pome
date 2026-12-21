/**
 * Squiggles and hover tooltips in `settings.json` and `keybindings.json`
 * (EDITOR_SPEC §11), part of their lazy language (`settings-editor.ts`).
 */
import { linter } from '@codemirror/lint';
import type { Extension } from '@codemirror/state';
import { EditorView, hoverTooltip } from '@codemirror/view';
import type { Problem } from './jsonc';
import { formatKeybinding, type Keybinding } from './keybindings';
import type { SchemaProperty } from './settings-editor';

/** After the last change: the text typed so far isn't flagged at each key. */
export const LINT_DELAY_MS = 300;

export interface Hover {
  from: number;
  to: number;
  dom: HTMLElement;
}

/**
 * `check` as squiggles, `hover` as the tooltip of what is under the pointer.
 * No gutter: the files are short, and it would shift the text.
 */
export function configLint(
  check: (text: string) => Problem[],
  hover: (text: string, pos: number) => Hover | null,
): Extension {
  return [
    linter((view) => check(view.state.doc.toString()), { delay: LINT_DELAY_MS }),
    hoverTooltip((view, pos) => {
      const h = hover(view.state.doc.toString(), pos);
      return h && { pos: h.from, end: h.to, above: true, create: () => ({ dom: h.dom }) };
    }),
    styles,
  ];
}

function element(tag: string, className: string, ...content: (string | Node)[]): HTMLElement {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.append(...content);
  return el;
}

const code = (text: string): HTMLElement => element('code', '', text);

/** Text with `inline code`. */
const prose = (text: string): (string | Node)[] =>
  text.split('`').map((part, i) => (i % 2 ? code(part) : part));

const row = (label: string, ...content: (string | Node)[]): HTMLElement =>
  element('div', 'pome-hover-row', element('span', 'pome-hover-label', label), ' ', ...content);

/** A setting's description beside the completion list, as in its tooltip. */
export const describe = (text: string): HTMLElement => element('div', 'pome-hover', ...prose(text));

/** A setting's tooltip; `current` = the value the app uses now. */
export function settingTooltip(p: SchemaProperty, current: unknown, invalid: boolean): HTMLElement {
  const box = element('div', 'pome-hover');
  if (p.description) box.append(element('div', '', ...prose(p.description)));
  if (p.enum) {
    const list = element('ul', '');
    p.enum.forEach((v, i) => {
      const label = p.enumDescriptions?.[i];
      list.append(element('li', '', code(JSON.stringify(v)), label ? ` ${label}` : ''));
    });
    box.append(list);
  } else {
    box.append(row('Type', ...prose(p['x-expected'] ?? p.type ?? '')));
  }
  const byDefault = JSON.stringify(p.default);
  const used = JSON.stringify(current);
  box.append(row('Default', code(byDefault)), row('Current', code(used)));
  if (invalid)
    box.append(
      element(
        'div',
        'pome-hover-invalid',
        used === byDefault
          ? 'Invalid value: the default is used'
          : 'Invalid value: the default is used once saved',
      ),
    );
  return box;
}

/** A command id's tooltip: its title and its default keys. */
export function commandTooltip(
  command: { id: string; title: string },
  defaults: readonly Keybinding[],
  mac: boolean,
): HTMLElement {
  const keys = defaults
    .filter((b) => b.command === command.id)
    .map((b) => formatKeybinding(b.key, mac));
  const shown = [...new Set(keys)].flatMap((k, i) => (i ? [', ', code(k)] : [code(k)]));
  return element(
    'div',
    'pome-hover',
    element('div', '', command.title),
    row('Default key', ...(shown.length ? shown : ['none'])),
  );
}

/** The theme's colors (`shell.css` variables), as the completion popup. */
const styles = EditorView.theme({
  '.cm-lintRange': { backgroundImage: 'none', paddingBottom: '0' },
  '.cm-lintRange-error': {
    textDecoration: 'underline wavy var(--alert-caution) 1px',
    textDecorationSkipInk: 'none',
    textUnderlineOffset: '3px',
  },
  '.cm-lintRange-warning': {
    textDecoration: 'underline wavy var(--alert-warning) 1px',
    textDecorationSkipInk: 'none',
    textUnderlineOffset: '3px',
  },
  '.cm-tooltip.cm-tooltip-hover': {
    border: '1px solid var(--divider)',
    borderRadius: '7px',
    background: 'var(--ui-bg)',
    color: 'var(--fg)',
    boxShadow: 'var(--popup-shadow)',
    maxWidth: 'min(480px, calc(100vw - 32px))',
    boxSizing: 'border-box',
    overflow: 'hidden',
    font: "13px / 19px -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  '.cm-tooltip-section:not(:first-child)': { borderTop: '1px solid var(--divider)' },
  '.cm-diagnostic': { padding: '6px 10px', marginLeft: '0', overflowWrap: 'anywhere' },
  '.cm-diagnostic-error': { borderLeft: '3px solid var(--alert-caution)' },
  '.cm-diagnostic-warning': { borderLeft: '3px solid var(--alert-warning)' },
  '.pome-hover': { padding: '6px 10px', overflowWrap: 'anywhere' },
  '.pome-hover code': {
    padding: '0 3px',
    borderRadius: '4px',
    background: 'var(--active-line)',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '12px',
  },
  '.pome-hover ul': { margin: '4px 0', padding: '0', listStyle: 'none' },
  '.pome-hover-label': { color: 'var(--muted-fg)' },
  '.pome-hover-invalid': { color: 'var(--alert-caution)' },
});
