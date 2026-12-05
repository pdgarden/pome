// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { editInField, focusedField } from './field-edit';

afterEach(() => document.body.replaceChildren());

function add<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement = document.body) {
  const el = document.createElement(tag);
  parent.append(el);
  return el;
}

describe('editing commands in fields outside the editor (§4.3, §12)', () => {
  it('a text field of an overlay is one; the editor text and buttons are not', () => {
    const input = add('input');
    input.value = 'query';
    input.focus();
    expect(focusedField()).toBe(input);

    const content = add('div');
    content.className = 'cm-content';
    content.contentEditable = 'true';
    content.tabIndex = 0;
    content.focus();
    expect(focusedField()).toBeNull();

    const button = add('button');
    button.focus();
    expect(focusedField()).toBeNull();
  });

  it('Select All selects the field, not the document; other commands do nothing there', () => {
    const input = add('input');
    input.value = 'query';
    input.focus();
    input.setSelectionRange(5, 5);
    expect(editInField('edit.selectAll')).toBe(true);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 5]);
    expect(editInField('selection.selectLine')).toBe(true);
    expect(input.value).toBe('query');
  });

  it('no field focused: the command is the editor’s', () => {
    (document.activeElement as HTMLElement | null)?.blur();
    expect(editInField('edit.selectAll')).toBe(false);
  });
});
