/**
 * Indentation per file (EDITOR_SPEC §5.4): `.editorconfig` wins over what
 * is detected in the text, which wins over the settings
 * (`editor.insertSpaces`, `editor.tabSize`). Applied through a compartment:
 * `indentUnit` (what `Tab` and nesting insert) and the tab width.
 */
import { indentUnit } from '@codemirror/language';
import {
  ChangeSet,
  Compartment,
  EditorState,
  type ChangeSpec,
  type Extension,
} from '@codemirror/state';
import type { StateHost } from './editor';

export interface Indentation {
  insertSpaces: boolean;
  /** Indentation step (spaces) and tab width, in columns. */
  size: number;
}

/** `.editorconfig` properties sent by Rust (`files/editorconfig.rs`). */
export interface EditorConfig {
  insertSpaces?: boolean | null;
  indentSize?: number | null;
  tabWidth?: number | null;
  trimTrailingWhitespace?: boolean | null;
  insertFinalNewline?: boolean | null;
}

/** Lines looked at by the detection. */
const MAX_LINES = 10_000;
/** Fewer indented lines than this: nothing detected. */
const MIN_INDENTED = 3;

/**
 * Tabs or spaces, and the step, from the text (`null` when too few lines are
 * indented). Tabs win if more lines start with one; the step is the most
 * frequent increase of indentation between a line and the previous
 * non-blank line (2 to 8; ties → the smaller). Fenced code is skipped:
 * its indentation is another language's.
 */
export function detectIndentation(text: string): Indentation | null {
  const lines = text.split('\n', MAX_LINES);
  let tabs = 0;
  let spaces = 0;
  const steps = new Map<number, number>();
  let previous = 0;
  let fence: string | null = null;
  for (const raw of lines) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence !== null) {
      if (
        f?.[1] &&
        f[1][0] === fence[0] &&
        f[1].length >= fence.length &&
        !/\S/.test(line.slice(f[0].length))
      )
        fence = null;
      continue;
    }
    if (f?.[1]) {
      fence = f[1];
      continue;
    }
    if (!/\S/.test(line)) continue;
    const lead = /^[ \t]*/.exec(line)?.[0] ?? '';
    if (lead.startsWith('\t')) tabs++;
    else if (lead.length > 0) spaces++;
    const width = lead.includes('\t') ? -1 : lead.length;
    if (width >= 0) {
      const d = width - previous;
      if (d >= 2 && d <= 8) steps.set(d, (steps.get(d) ?? 0) + 1);
      previous = width;
    }
  }
  if (tabs + spaces < MIN_INDENTED) return null;
  if (tabs > spaces) return { insertSpaces: false, size: 0 };
  let best = 0;
  let count = 0;
  for (const [d, n] of [...steps].sort((a, b) => a[0] - b[0])) {
    if (n > count) {
      best = d;
      count = n;
    }
  }
  return best ? { insertSpaces: true, size: best } : null;
}

export interface IndentSettings {
  insertSpaces: boolean;
  tabSize: number;
  detectIndentation: boolean;
}

/** `.editorconfig` > detected (if `editor.detectIndentation`) > settings. */
export function resolveIndentation(
  ec: EditorConfig | null,
  detected: Indentation | null,
  s: IndentSettings,
): Indentation {
  const d = s.detectIndentation ? detected : null;
  const insertSpaces = ec?.insertSpaces ?? d?.insertSpaces ?? s.insertSpaces;
  const ecSize = insertSpaces ? (ec?.indentSize ?? ec?.tabWidth) : (ec?.tabWidth ?? ec?.indentSize);
  const size = ecSize ?? (d?.size || null) ?? s.tabSize;
  return { insertSpaces, size: Math.min(Math.max(Math.round(size), 1), 16) };
}

/** Status bar text (§10): `Spaces: 2`, `Tab Size: 4`. */
export function indentationLabel(i: Indentation): string {
  return i.insertSpaces ? `Spaces: ${i.size}` : `Tab Size: ${i.size}`;
}

const compartment = new Compartment();

function extension(i: Indentation): Extension {
  return [
    indentUnit.of(i.insertSpaces ? ' '.repeat(i.size) : '\t'),
    EditorState.tabSize.of(i.size),
  ];
}

/** The compartment, for the editor's extensions. */
export function indentationExtension(i: Indentation): Extension {
  return compartment.of(extension(i));
}

export function setIndentation(view: StateHost, i: Indentation): void {
  view.dispatch({ effects: compartment.reconfigure(extension(i)) });
}

/**
 * Changes rewriting the leading whitespace of every line with the new
 * indentation: columns kept (tabs counted to their stops at `from.size`),
 * then spaces, or tabs plus the remaining spaces. Lines inside fenced code
 * are converted too (VS Code does the same).
 */
export function convertIndentation(state: EditorState, to: Indentation): ChangeSet {
  const changes: ChangeSpec[] = [];
  const tab = state.tabSize;
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const lead = /^[ \t]*/.exec(line.text)?.[0] ?? '';
    if (!lead || lead.length === line.text.length) continue;
    let cols = 0;
    for (const ch of lead) cols = ch === '\t' ? cols + tab - (cols % tab) : cols + 1;
    const insert = to.insertSpaces
      ? ' '.repeat(cols)
      : '\t'.repeat(Math.floor(cols / to.size)) + ' '.repeat(cols % to.size);
    if (insert !== lead) changes.push({ from: line.from, to: line.from + lead.length, insert });
  }
  return state.changes(changes);
}
