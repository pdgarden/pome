import type { Keybinding } from './keybindings';

/**
 * `when` of the preview's single-key shortcuts: the one place holding their
 * ignore rules (RENDERING_SPEC §16, EDITOR_SPEC §7): preview focused, the
 * setting on, not typing in one of its fields, zoom viewer closed. Modifiers
 * never match a binding that names none.
 */
export const PREVIEW_KEYS =
  'previewFocus && previewSingleKeys && !previewInputFocus && !previewZoom';

/**
 * Default keymap (EDITOR_SPEC §12), as data: `keybindings.json` overrides it
 * in step 24. Later entries win over earlier ones for the same key.
 */
export const defaultKeymap: Keybinding[] = [
  { key: 'Mod+S', command: 'file.save' },
  { key: 'Mod+Shift+S', command: 'file.saveAs' },
  // Tabs (§4.1, §4.2).
  { key: 'Mod+N', command: 'file.new' },
  { key: 'Mod+Shift+N', command: 'window.new' },
  { key: 'Mod+O', command: 'file.open' },
  { key: 'Mod+P', command: 'file.quickOpen' },
  { key: 'Mod+Alt+K N', command: 'file.newInFolder' },
  { key: 'Mod+R', command: 'file.openRecent' },
  { key: 'Mod+W', command: 'file.close' },
  { key: 'Mod+Shift+W', command: 'window.close' },
  // VS Code's "Switch Window…" (macOS: `Ctrl+W` is free, `Cmd+W` closes the tab).
  { key: 'Ctrl+W', command: 'window.switch', os: 'mac' },
  { key: 'Mod+Shift+]', command: 'tab.next', os: 'mac' },
  { key: 'Mod+Shift+[', command: 'tab.previous', os: 'mac' },
  { key: 'Ctrl+PageDown', command: 'tab.next' },
  { key: 'Ctrl+PageUp', command: 'tab.previous' },
  // Left hand, on the physical digits (§12, P1): last, so the menus show them.
  { key: 'Mod+1', command: 'tab.previous' },
  { key: 'Mod+2', command: 'tab.next' },
  { key: 'Mod+3', command: 'window.previous' },
  { key: 'Mod+4', command: 'window.next' },
  { key: 'Ctrl+Tab', command: 'tab.mruNext' },
  { key: 'Ctrl+Shift+Tab', command: 'tab.mruPrevious' },
  // On the physical digit (§12); 9 = the last tab (VS Code).
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n): Keybinding[] => [
    { key: `Ctrl+${n}`, command: `tab.goto${n}`, os: 'mac' },
    { key: `Alt+${n}`, command: `tab.goto${n}`, os: 'other' },
  ]),
  { key: 'Mod+Shift+PageUp', command: 'tab.moveLeft' },
  { key: 'Mod+Shift+PageDown', command: 'tab.moveRight' },
  { key: 'Mod+Shift+T', command: 'tab.reopenClosed' },
  { key: 'Mod+,', command: 'settings.open' },
  // Views (§6, P1): `Mod+;` cycles them; each view is a palette / menu /
  // switcher command, bindable in keybindings.json (`Mod+1` / `Mod+2` are the tab keys).
  { key: 'Mod+;', command: 'view.cycle' },
  { key: 'F6', command: 'focus.nextPane' },
  { key: 'Shift+F6', command: 'focus.previousPane' },
  // VS Code's theme chord is `Mod+K Mod+T`; pome's chord prefix is `Mod+Alt+K`.
  { key: 'Mod+Alt+K T', command: 'theme.cycle' },
  { key: 'Mod+Alt+K V', command: 'preview.reveal' },
  // Display (§5.4, §4.1, §13.5).
  { key: 'Alt+Z', command: 'view.toggleWordWrap' },
  { key: 'Mod+Alt+K Z', command: 'view.toggleZen' },
  { key: 'Mod+Shift+E', command: 'view.toggleOutline' },
  { key: 'Mod+=', command: 'view.zoomIn' },
  { key: 'Mod++', command: 'view.zoomIn' },
  { key: 'Mod+-', command: 'view.zoomOut' },
  { key: 'Mod+0', command: 'view.zoomReset' },
  // Folding (§5.4): chords go through the dispatcher.
  { key: 'Mod+Alt+K 0', command: 'edit.foldAll', when: "view != 'preview'" },
  { key: 'Mod+Alt+K J', command: 'edit.unfoldAll', when: "view != 'preview'" },
  ...[1, 2, 3, 4, 5, 6].map((n): Keybinding => ({
    key: `Mod+Alt+K ${n}`,
    command: `edit.foldLevel${n}`,
    when: "view != 'preview'",
  })),

  // Preview single keys (RENDERING_SPEC §16): only with the preview focused,
  // never while typing in one of its fields (EDITOR_SPEC §7, §12).
  { key: '/', command: 'preview.find', when: PREVIEW_KEYS },
  { key: 'J', command: 'preview.nextHeading', when: PREVIEW_KEYS },
  { key: 'K', command: 'preview.previousHeading', when: PREVIEW_KEYS },
  { key: 'T', command: 'preview.toggleToc', when: PREVIEW_KEYS },
  { key: 'M', command: 'preview.toggleMinimap', when: PREVIEW_KEYS },
  { key: 'L', command: 'preview.toggleLineNumbers', when: PREVIEW_KEYS },
  { key: 'W', command: 'preview.cycleCodeMode', when: PREVIEW_KEYS },
  { key: 'E', command: 'preview.toggleTablesWide', when: PREVIEW_KEYS },
  { key: 'D', command: 'theme.cycle', when: PREVIEW_KEYS },
  { key: '?', command: 'preview.help', when: PREVIEW_KEYS },
  // The find of the focused pane (EDITOR_SPEC §7).
  { key: 'Mod+F', command: 'edit.find', when: '!previewFocus' },
  { key: 'Mod+F', command: 'preview.find', when: 'previewFocus' },
  // Editor find / replace (§5.5); `Ctrl+G` is go to line on every platform.
  { key: 'Mod+Alt+F', command: 'edit.replace', when: '!previewFocus', os: 'mac' },
  { key: 'Ctrl+H', command: 'edit.replace', when: '!previewFocus', os: 'other' },
  { key: 'F3', command: 'edit.findNext', when: '!previewFocus' },
  { key: 'Shift+F3', command: 'edit.findPrevious', when: '!previewFocus' },
  { key: 'Mod+G', command: 'edit.findNext', when: '!previewFocus', os: 'mac' },
  { key: 'Mod+Shift+G', command: 'edit.findPrevious', when: '!previewFocus', os: 'mac' },
  // Navigation (§5.6).
  { key: 'Ctrl+G', command: 'edit.goToLine' },
  { key: 'Mod+Shift+O', command: 'edit.goToHeading' },
  { key: 'F12', command: 'edit.followLink', when: 'editorFocus' },
  // `Ctrl+Shift+-` types `_` (US): matched on the character produced (§12).
  { key: 'Ctrl+-', command: 'go.back', os: 'mac' },
  { key: 'Ctrl+_', command: 'go.forward', os: 'mac' },
  { key: 'Alt+Left', command: 'go.back', os: 'other' },
  { key: 'Alt+Right', command: 'go.forward', os: 'other' },
  // Last of the `Esc` list, after the preview's zoom, help and find (§7).
  { key: 'Escape', command: 'focus.editor', when: "previewFocus && view == 'split'" },

  // Palette and shortcut reference (§10).
  { key: 'Mod+Shift+P', command: 'palette.open' },
  { key: 'F1', command: 'help.shortcuts' },
  // A chord goes through the dispatcher, so it is an app binding.
  { key: 'Mod+Alt+K D', command: 'selection.skipOccurrence', when: 'editorFocus' },

  // Editing keys (§5.1, §5.2): CodeMirror's keymap is built from these entries
  // (`editor-keys.ts`), so the palette, the reference and the keys agree.
  // CodeMirror's own navigation keys (`standardKeymap`) stay as they are.
  { key: 'Mod+Z', command: 'edit.undo', editor: true },
  // Before `Mod+Shift+Z`, which the menus show (last binding wins).
  { key: 'Mod+Y', command: 'edit.redo', editor: true },
  { key: 'Mod+Shift+Z', command: 'edit.redo', editor: true },
  { key: 'Mod+A', command: 'edit.selectAll', editor: true },
  // Cursors and selection (§5.1).
  { key: 'Mod+Alt+Up', command: 'selection.addCursorAbove', editor: true },
  { key: 'Mod+Alt+Down', command: 'selection.addCursorBelow', editor: true },
  { key: 'Mod+D', command: 'selection.addNextOccurrence', editor: true },
  { key: 'Mod+Shift+L', command: 'selection.selectAllOccurrences', editor: true },
  // VS Code's exception to the macOS `Option` rule (§12).
  { key: 'Alt+Shift+I', command: 'selection.splitIntoLines', editor: true },
  { key: 'Mod+U', command: 'selection.undoCursor', editor: true },
  { key: 'Escape', command: 'selection.single', editor: true },
  { key: 'Ctrl+Shift+Right', command: 'selection.expand', editor: true, os: 'mac' },
  { key: 'Ctrl+Shift+Left', command: 'selection.shrink', editor: true, os: 'mac' },
  { key: 'Shift+Alt+Right', command: 'selection.expand', editor: true, os: 'other' },
  { key: 'Shift+Alt+Left', command: 'selection.shrink', editor: true, os: 'other' },
  { key: 'Mod+L', command: 'selection.selectLine', editor: true },
  // Blocks (owner's choice over macOS's document start / end, §5.1).
  { key: 'Mod+Up', command: 'selection.blockUp', editor: true },
  { key: 'Mod+Down', command: 'selection.blockDown', editor: true },
  { key: 'Mod+Shift+Up', command: 'selection.selectBlockUp', editor: true },
  { key: 'Mod+Shift+Down', command: 'selection.selectBlockDown', editor: true },
  { key: 'Mod+Home', command: 'go.documentStart', editor: true },
  { key: 'Mod+End', command: 'go.documentEnd', editor: true },
  // Lines and text (§5.2). Case chords go through the dispatcher.
  { key: 'Mod+Alt+K U', command: 'edit.upperCase', when: 'editorFocus' },
  { key: 'Mod+Alt+K L', command: 'edit.lowerCase', when: 'editorFocus' },
  { key: 'Alt+Up', command: 'edit.moveLineUp', editor: true },
  { key: 'Alt+Down', command: 'edit.moveLineDown', editor: true },
  { key: 'Shift+Alt+Up', command: 'edit.duplicateLineUp', editor: true },
  { key: 'Shift+Alt+Down', command: 'edit.duplicateLineDown', editor: true },
  { key: 'Mod+Shift+K', command: 'edit.deleteLine', editor: true },
  { key: 'Mod+Enter', command: 'edit.insertLineBelow', editor: true },
  { key: 'Mod+Shift+Enter', command: 'edit.insertLineAbove', editor: true },
  { key: 'Ctrl+J', command: 'edit.joinLines', editor: true, os: 'mac' },
  { key: 'Mod+J', command: 'edit.joinLines', editor: true, os: 'other' },
  { key: 'Tab', command: 'edit.tab', editor: true },
  { key: 'Shift+Tab', command: 'edit.shiftTab', editor: true },
  { key: 'Mod+]', command: 'edit.indent', editor: true },
  { key: 'Mod+[', command: 'edit.outdent', editor: true },
  { key: 'Mod+/', command: 'edit.toggleComment', editor: true },
  { key: 'Mod+Shift+\\', command: 'edit.jumpToBracket', editor: true },
  // Folding (§5.4), as VS Code; `Ctrl+Shift+[` / `]` stays free of tabs (§4.1).
  { key: 'Mod+Alt+[', command: 'edit.fold', editor: true, os: 'mac' },
  { key: 'Mod+Alt+]', command: 'edit.unfold', editor: true, os: 'mac' },
  { key: 'Ctrl+Shift+[', command: 'edit.fold', editor: true, os: 'other' },
  { key: 'Ctrl+Shift+]', command: 'edit.unfold', editor: true, os: 'other' },
  // `Mod+Alt+↓/↑` adds cursors (§5.1).
  { key: 'Ctrl+Alt+Down', command: 'go.nextHeading', editor: true, os: 'mac' },
  { key: 'Ctrl+Alt+Up', command: 'go.previousHeading', editor: true, os: 'mac' },
  { key: 'Alt+PageDown', command: 'go.nextHeading', editor: true, os: 'other' },
  { key: 'Alt+PageUp', command: 'go.previousHeading', editor: true, os: 'other' },
  // Markdown (§5.3). No `Ctrl+Alt+<character>` off macOS (AltGr, §12).
  { key: 'Mod+B', command: 'edit.bold', editor: true },
  { key: 'Mod+I', command: 'edit.italic', editor: true },
  { key: 'Mod+E', command: 'edit.inlineCode', editor: true },
  { key: 'Mod+Shift+X', command: 'edit.strikethrough', editor: true },
  { key: 'Mod+K', command: 'edit.link', editor: true },
  { key: 'Mod+Shift+V', command: 'edit.pastePlain', editor: true },
  ...[0, 1, 2, 3, 4, 5, 6].flatMap((n): Keybinding[] => [
    { key: `Mod+Alt+${n}`, command: `edit.heading${n}`, editor: true, os: 'mac' },
    { key: `Ctrl+Shift+${n}`, command: `edit.heading${n}`, editor: true, os: 'other' },
  ]),
  { key: 'Mod+Alt+=', command: 'edit.headingUp', editor: true, os: 'mac' },
  { key: 'Mod+Alt+-', command: 'edit.headingDown', editor: true, os: 'mac' },
  { key: 'Mod+Alt+X', command: 'edit.toggleTask', editor: true, os: 'mac' },
  // A chord goes through the dispatcher.
  { key: 'Mod+Alt+K X', command: 'edit.toggleTask', when: 'editorFocus', os: 'other' },
];

/** The default keymap of one platform (entries limited by `os` dropped). */
export function defaultKeymapFor(mac: boolean): Keybinding[] {
  return defaultKeymap.filter((b) => !b.os || b.os === (mac ? 'mac' : 'other'));
}
