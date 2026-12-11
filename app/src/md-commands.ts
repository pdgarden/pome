/**
 * The markdown editing commands of EDITOR_SPEC §5.3 as entries of the
 * editing command table (`EDIT_COMMANDS`): keys, palette and reference.
 * Commands that read the clipboard (`Mod+K`, `Mod+Shift+V`) go through the
 * shell's reader (a Rust command): the webview's own clipboard API asks the
 * user for permission on macOS.
 */
import type { EditorView } from '@codemirror/view';
import type { EditCommand } from './edit-commands';
import {
  insertLink,
  isUrl,
  setHeading,
  stepHeading,
  toggleBlockquote,
  toggleInline,
  toggleList,
  toggleTask,
} from './md-format';
import { editTableAsSource, formatTableCommand, inTable } from './md-table';
import { pasteText } from './md-paste';
import { openInsertPicker } from './insert-trigger';

type ClipboardReader = () => Promise<string | null>;

let readClipboard: ClipboardReader = () => Promise.resolve(null);

/** Set by the shell: the clipboard's text, `null` when it holds none. */
export function setClipboardReader(read: ClipboardReader): void {
  readClipboard = read;
}

/** `Mod+K`: a link on every selection, with the clipboard's URL if it holds one. */
function link(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  const doc = view.state.doc;
  const sel = view.state.selection;
  void readClipboard()
    .catch(() => null)
    .then((text) => {
      // The editor changed meanwhile: insert anyway, without the URL.
      const fresh = view.state.doc === doc && view.state.selection.eq(sel);
      const url = fresh && text && isUrl(text) ? text.trim() : null;
      view.dispatch(
        view.state.update(insertLink(view.state, url), {
          scrollIntoView: true,
          userEvent: 'input.format',
        }),
      );
    });
  return true;
}

/** `Mod+Shift+V`: the clipboard's text, never turned into a link (§5.3). */
function pastePlain(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  void readClipboard()
    .catch(() => null)
    .then((text) => {
      if (text) pasteText(view, text);
    });
  return true;
}

type TableOps = typeof import('./md-table-ops');

/**
 * A palette table command (rows, columns, alignment) from the lazy
 * `md-table-ops.ts`: handled (`true`) when the cursor is in a table, run on
 * the state of when the module is there.
 */
const tableOp =
  (pick: (m: TableOps) => (target: EditorView) => boolean) =>
  (view: EditorView): boolean => {
    if (view.state.readOnly || !inTable(view.state)) return false;
    void import('./md-table-ops').then((m) => pick(m)(view));
    return true;
  };

const heading = (n: number): EditCommand => ({
  id: `edit.heading${n}`,
  title: n ? `Heading ${n}` : 'Heading: Paragraph (No Heading)',
  run: setHeading(n),
});

export const MD_COMMANDS: readonly EditCommand[] = [
  { id: 'edit.bold', title: 'Toggle Bold', run: toggleInline('bold') },
  { id: 'edit.italic', title: 'Toggle Italic', run: toggleInline('italic') },
  { id: 'edit.inlineCode', title: 'Toggle Inline Code', run: toggleInline('code') },
  { id: 'edit.strikethrough', title: 'Toggle Strikethrough', run: toggleInline('strike') },
  { id: 'edit.link', title: 'Insert Link', run: link },
  { id: 'edit.pastePlain', title: 'Paste as Plain Text', run: pastePlain },
  { id: 'edit.insert', title: 'Insert…', run: openInsertPicker },
  ...[0, 1, 2, 3, 4, 5, 6].map(heading),
  { id: 'edit.headingUp', title: 'Heading Level Up (One More #)', run: stepHeading(1) },
  { id: 'edit.headingDown', title: 'Heading Level Down (One Less #)', run: stepHeading(-1) },
  { id: 'edit.toggleTask', title: 'Toggle Task Checkbox', run: toggleTask },
  { id: 'edit.toggleBlockquote', title: 'Toggle Blockquote', run: toggleBlockquote },
  { id: 'edit.toggleBulletList', title: 'Toggle Bullet List', run: toggleList('bullet') },
  { id: 'edit.toggleNumberedList', title: 'Toggle Numbered List', run: toggleList('ordered') },
  { id: 'table.format', title: 'Table: Format Table', run: formatTableCommand },
  {
    id: 'table.insertRowAbove',
    title: 'Table: Insert Row Above',
    run: tableOp((m) => m.insertRow('above')),
  },
  {
    id: 'table.insertRowBelow',
    title: 'Table: Insert Row Below',
    run: tableOp((m) => m.insertRow('below')),
  },
  {
    id: 'table.insertColumnLeft',
    title: 'Table: Insert Column Left',
    run: tableOp((m) => m.insertColumn('left')),
  },
  {
    id: 'table.insertColumnRight',
    title: 'Table: Insert Column Right',
    run: tableOp((m) => m.insertColumn('right')),
  },
  { id: 'table.deleteRow', title: 'Table: Delete Row', run: tableOp((m) => m.deleteRow) },
  { id: 'table.deleteColumn', title: 'Table: Delete Column', run: tableOp((m) => m.deleteColumn) },
  {
    id: 'table.alignLeft',
    title: 'Table: Align Column Left',
    run: tableOp((m) => m.setAlignment('left')),
  },
  {
    id: 'table.alignCenter',
    title: 'Table: Align Column Center',
    run: tableOp((m) => m.setAlignment('center')),
  },
  {
    id: 'table.alignRight',
    title: 'Table: Align Column Right',
    run: tableOp((m) => m.setAlignment('right')),
  },
  {
    id: 'table.alignNone',
    title: 'Table: Remove Column Alignment',
    run: tableOp((m) => m.setAlignment('none')),
  },
  { id: 'table.editAsSource', title: 'Table: Edit as Source (Rich)', run: editTableAsSource },
];
