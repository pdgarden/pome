/**
 * Insert picker trigger (EDITOR_SPEC §5.3), the part in the main chunk: an
 * "insert session" opens when the user types the trigger (`;;`, setting
 * `editor.insertTrigger`) with a single cursor, and lasts while the cursor
 * stays right after it with no space typed. The completion source answers
 * only during a session; the context check (not in code, math, raw HTML,
 * front matter, URLs), the list and the snippets load on first use
 * (`insert-picker.ts`).
 *
 * In Rich (RICH_SPEC §7), `/` at the start of an empty block (an empty line,
 * an empty list item or quote line) is a second trigger (`slashMenu`, set by
 * the display compartment while Rich is shown with `rich.slashMenu` on).
 *
 * One undo step undoes a whole insertion including the trigger: typing the
 * trigger's first character starts a new history event, and the session
 * remembers the undo depth before it, so accepting first undoes the typed
 * trigger + filter, then inserts the snippet as one event.
 */
import {
  acceptCompletion,
  clearSnippet,
  nextSnippetField,
  prevSnippetField,
  snippetKeymap,
  startCompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { isolateHistory, undoDepth } from '@codemirror/commands';
import {
  EditorState,
  type Extension,
  Facet,
  Prec,
  StateEffect,
  StateField,
  type Transaction,
} from '@codemirror/state';
import { type EditorView, keymap } from '@codemirror/view';

export interface InsertSession {
  /** Start of the trigger (or of the filter, from the palette). */
  from: number;
  /** Trigger length; 0 when opened from the palette. */
  len: number;
  /** The trigger typed, when it isn't the setting's (`/`, the slash menu). */
  mark?: string;
  /** Undo depth before the trigger was typed (`null`: nothing to undo). */
  depth: number | null;
}

interface FieldValue {
  session: InsertSession | null;
  /** A trigger being typed: where it starts, the undo depth before it. */
  prefix: { pos: number; depth: number } | null;
}

/** The trigger string, `""` = off. */
const triggerFacet = Facet.define<string, string>({ combine: (v) => v[0] ?? '' });

/** The slash menu is on (Rich with `rich.slashMenu`, RICH_SPEC §7). */
export const slashMenu = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) });

/**
 * What may come before a slash trigger on its line: nothing, or the prefix
 * of an empty quote line / list item (`> `, `- `, `1. `, `- [ ] `).
 */
const EMPTY_BLOCK =
  /^[ \t]*(?:>[ \t]?)*[ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?$/;

/** A `/` typed in `tr` (ending at `head`) opens the slash menu: on, alone in an empty block. */
function slashTyped(tr: Transaction, head: number, text: string): boolean {
  if (text !== '/' || !tr.startState.facet(slashMenu)) return false;
  const line = tr.newDoc.lineAt(head);
  return head === line.to && EMPTY_BLOCK.test(tr.newDoc.sliceString(line.from, head - 1));
}

export const startInsertSession = StateEffect.define<InsertSession>();
export const endInsertSession = StateEffect.define<null>();

/** The single empty cursor of a transaction typing at it, with what it inserted. */
function typedAt(tr: Transaction): { head: number; text: string } | null {
  if (!tr.isUserEvent('input.type')) return null;
  const sel = tr.newSelection;
  if (sel.ranges.length > 1 || !sel.main.empty) return null;
  const head = sel.main.head;
  let text: string | null = null;
  tr.changes.iterChanges((_fa, _ta, _fb, toB, inserted) => {
    if (toB === head && inserted.length) text = inserted.toString();
  });
  return text === null ? null : { head, text };
}

/** The session still holds: one empty cursor after the trigger, no space typed. */
function holds(state: EditorState, s: InsertSession, trigger: string): boolean {
  const sel = state.selection;
  if (sel.ranges.length > 1 || !sel.main.empty) return false;
  const head = sel.main.head;
  if (head < s.from + s.len) return false;
  if (s.len && state.sliceDoc(s.from, s.from + s.len) !== (s.mark ?? trigger)) return false;
  return !/\s/.test(state.sliceDoc(s.from + s.len, head));
}

const insertField = StateField.define<FieldValue>({
  create: () => ({ session: null, prefix: null }),
  update(value, tr) {
    const trigger = tr.startState.facet(triggerFacet);
    let { session, prefix } = value;
    if (tr.docChanged) {
      if (session)
        session = { ...session, from: tr.changes.mapPos(session.from, session.len ? 1 : -1) };
      prefix = prefix && { ...prefix, pos: tr.changes.mapPos(prefix.pos, 1) };
    }
    const typed = (trigger || tr.startState.facet(slashMenu)) && tr.docChanged ? typedAt(tr) : null;
    if (typed) {
      const { head } = typed;
      const sofar = prefix ? tr.state.sliceDoc(prefix.pos, head) : '';
      if (!prefix || !sofar || !trigger.startsWith(sofar)) prefix = null;
      if (!prefix && trigger && typed.text.endsWith(trigger.charAt(0)))
        prefix = { pos: head - 1, depth: undoDepth(tr.startState) };
      const from = head - trigger.length;
      if (!session && slashTyped(tr, head, typed.text)) {
        session = { from: head - 1, len: 1, mark: '/', depth: undoDepth(tr.startState) };
        prefix = null;
      } else if (!session && trigger && from >= 0 && tr.state.sliceDoc(from, head) === trigger) {
        session = {
          from,
          len: trigger.length,
          depth: prefix?.pos === from ? prefix.depth : undoDepth(tr.startState),
        };
        prefix = null;
      }
    } else if (tr.docChanged || tr.selection) prefix = null;
    for (const e of tr.effects) {
      if (e.is(startInsertSession)) session = e.value;
      else if (e.is(endInsertSession)) session = null;
    }
    if (session && !holds(tr.state, session, trigger)) session = null;
    return session === value.session && prefix === value.prefix ? value : { session, prefix };
  },
});

/** The open insert session, if any. */
export function insertSession(state: EditorState): InsertSession | null {
  return state.field(insertField, false)?.session ?? null;
}

/** Typing the trigger's first character starts a new undo event (see top). */
const isolateTrigger = EditorState.transactionExtender.of((tr) => {
  const trigger = tr.startState.facet(triggerFacet);
  if (!tr.docChanged || (!trigger && !tr.startState.facet(slashMenu))) return null;
  const typed = typedAt(tr);
  if (!typed) return null;
  const first = trigger && typed.text === trigger.charAt(0);
  return first || slashTyped(tr, typed.head, typed.text)
    ? { annotations: isolateHistory.of('before') }
    : null;
});

// --- Source, keys, command ----------------------------------------------------

/** The picker's completion source: answers during a session only. */
export function insertSource(
  ctx: CompletionContext,
): CompletionResult | null | Promise<CompletionResult | null> {
  const s = insertSession(ctx.state);
  if (!s || ctx.pos < s.from + s.len) return null;
  const query = ctx.state.sliceDoc(s.from + s.len, ctx.pos);
  return import('./insert-picker').then((m) => {
    if (ctx.aborted || (s.len && m.insertExcluded(ctx.state, s.from))) return null;
    const options = m.pickerOptions(query);
    return options.length
      ? { from: s.from, to: ctx.pos, options, filter: false, getMatch: m.getMatch }
      : null;
  });
}

/**
 * The picker's state, keys and trigger. `Esc` ends the session (the popup
 * closes on its own, leaving what was typed); `Tab` in a snippet accepts an
 * open completion before moving to the next field (fence languages).
 */
export function insertPicker(trigger: string): Extension {
  return [
    triggerFacet.of(trigger),
    insertField,
    isolateTrigger,
    Prec.highest(
      keymap.of([
        {
          key: 'Escape',
          run: (view) => {
            if (insertSession(view.state)) view.dispatch({ effects: endInsertSession.of(null) });
            return false;
          },
        },
      ]),
    ),
    snippetKeymap.of([
      {
        key: 'Tab',
        run: (v) => acceptCompletion(v) || nextSnippetField(v),
        shift: prevSnippetField,
      },
      { key: 'Escape', run: clearSnippet },
    ]),
  ];
}

/** Palette "Insert…": the same list at the cursor, filtered by what is typed next. */
export function openInsertPicker(view: EditorView): boolean {
  const state = view.state;
  if (state.readOnly || state.field(insertField, false) === undefined) return false;
  const head = state.selection.main.head;
  view.dispatch({
    selection: { anchor: head },
    effects: startInsertSession.of({ from: head, len: 0, depth: null }),
  });
  startCompletion(view);
  return true;
}
