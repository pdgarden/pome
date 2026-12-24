/**
 * Command palette (`Mod+Shift+P`, EDITOR_SPEC §10): every registered command
 * enabled in the context captured **before** the palette took the focus,
 * fuzzy matched on its title, with its key; recently used first on an empty
 * query. Loaded on first use.
 */
import { evaluateWhen, type Command, type Context } from './commands';
import { quickPick, type QuickPickItem } from './quick-pick';

/** Commands not listed: the palette itself. */
const HIDDEN = new Set(['palette.open']);

/**
 * The palette's rows: enabled commands, recently used first (most recent on
 * top), then the rest in alphabetical order of their titles.
 */
export function paletteItems(
  commands: readonly Command[],
  ctx: Context,
  recent: readonly string[],
  keyFor: (id: string) => string | undefined,
): QuickPickItem<string>[] {
  const enabled = commands.filter(
    (c) => !HIDDEN.has(c.id) && !c.unlisted && evaluateWhen(c.when, ctx),
  );
  const byId = new Map(enabled.map((c) => [c.id, c]));
  const first = recent.flatMap((id) => byId.get(id) ?? []);
  const seen = new Set(first.map((c) => c.id));
  const rest = enabled
    .filter((c) => !seen.has(c.id))
    .sort((a, b) => a.title.localeCompare(b.title));
  return [...first, ...rest].map((c, i) => ({
    label: c.title,
    keys: keyFor(c.id),
    description: i < first.length ? 'recently used' : undefined,
    value: c.id,
  }));
}

export interface PaletteOptions {
  commands: readonly Command[];
  /** Context captured before the palette took the focus. */
  context: Context;
  recent: readonly string[];
  keyFor: (id: string) => string | undefined;
  restoreFocus: () => void;
}

/** The chosen command id (the focus is back where it was), or `undefined`. */
export function openPalette(o: PaletteOptions): Promise<string | undefined> {
  return quickPick(paletteItems(o.commands, o.context, o.recent, o.keyFor), {
    placeholder: 'Type the name of a command',
    title: 'Command palette',
    restoreFocus: o.restoreFocus,
  });
}
