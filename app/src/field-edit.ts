/**
 * Text keys in fields outside the editor (EDITOR_SPEC §4.3, §12): the
 * palette, quick picks, Quick Open, go to line, the editor's find panel, the
 * preview's find. Editing commands that reach the app while such a field
 * has the focus act on the field, never on the document.
 *
 * Why here and not in the dispatcher: the dispatcher already leaves editing
 * keys alone outside the editor, but on macOS a key the page leaves alone
 * goes on to the native menus, whose items (Undo, Redo, Select All, Select
 * Line…) run the editor's commands (`menu.rs`): `Cmd+A` in Quick Open
 * selected the document. The same holds for a menu item clicked while a
 * field has the focus.
 */

const TEXT_INPUTS = new Set(['text', 'search', 'url', 'email', 'tel', 'password', 'number']);

/** A text field outside the editor's text, else `null`. */
function asField(el: Element | null): HTMLElement | null {
  if (!el || el.closest('.cm-content')) return null;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return el as HTMLElement;
  if (tag === 'INPUT')
    return TEXT_INPUTS.has((el as HTMLInputElement).type) ? (el as HTMLElement) : null;
  return (el as HTMLElement).isContentEditable ? (el as HTMLElement) : null;
}

/**
 * The focused text field outside the editor's text, looking into
 * same-origin iframes (the preview). Tags, not `instanceof`: an iframe's
 * elements come from another realm.
 */
export function focusedField(doc: Document = document): HTMLElement | null {
  let el: Element | null = doc.activeElement;
  while (el?.tagName === 'IFRAME') {
    let inner: Document | null;
    try {
      inner = (el as HTMLIFrameElement).contentDocument;
    } catch {
      return null; // cross-origin
    }
    el = inner?.activeElement ?? null;
  }
  return asField(el);
}

/** The field's own version of an editing command; others do nothing there. */
export function runInField(field: HTMLElement, command: string): void {
  const doc = field.ownerDocument;
  switch (command) {
    case 'edit.selectAll':
      if (field.tagName === 'INPUT' || field.tagName === 'TEXTAREA')
        (field as HTMLInputElement).select();
      else doc.execCommand('selectAll');
      break;
    case 'edit.undo':
      doc.execCommand('undo');
      break;
    case 'edit.redo':
      doc.execCommand('redo');
      break;
  }
}

/**
 * Runs `command` on the focused field outside the editor, if there is one;
 * `true` = handled there (the caller doesn't touch the document).
 */
export function editInField(command: string, doc: Document = document): boolean {
  const field = focusedField(doc);
  if (!field) return false;
  runInField(field, command);
  return true;
}
