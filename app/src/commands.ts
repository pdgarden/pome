/**
 * Command registry (EDITOR_SPEC §10, §14): every user action is a named
 * command. Keybindings, menus, the palette (step 18) and the CLI call
 * commands by id, never the code behind them.
 */

/** Values the `when` clauses test (`editorFocus`, `view == split`…). */
export type ContextValue = boolean | string | number | undefined;
export type Context = Readonly<Record<string, ContextValue>>;

/**
 * Marks a shell overlay (palette, quick pick, shortcut reference): while it
 * has the focus, no pane has it (`context()` in `main.ts`).
 */
export const OVERLAY_ATTR = 'data-overlay';

export interface Command {
  id: string;
  /** Shown in the palette, the shortcut reference and the status bar hints. */
  title: string;
  run: () => void | Promise<void>;
  /** Enablement clause (see `evaluateWhen`); always enabled when absent. */
  when?: string;
  /** Not in the palette: for keybindings only (one theme, chosen from the theme list). */
  unlisted?: boolean;
}

/**
 * A `when` clause, VS Code style subset: `key` (truthy), `!key`,
 * `key == value`, `key != value`, joined with `&&` and `||` (`&&` binds
 * tighter). Unknown keys are `undefined`, so falsy.
 */
export function evaluateWhen(clause: string | undefined, ctx: Context): boolean {
  if (!clause?.trim()) return true;
  return clause.split('||').some((alt) => alt.split('&&').every((t) => term(t.trim(), ctx)));
}

function term(t: string, ctx: Context): boolean {
  const cmp = /^([\w.]+)\s*(==|!=)\s*'?([^']*?)'?$/.exec(t);
  if (cmp) {
    const [, key = '', op, value] = cmp;
    const equal = String(ctx[key]) === value;
    return op === '==' ? equal : !equal;
  }
  if (t.startsWith('!')) return !term(t.slice(1).trim(), ctx);
  if (t === 'true') return true;
  if (t === 'false') return false;
  return Boolean(ctx[t]);
}

export class CommandRegistry {
  private readonly commands = new Map<string, Command>();

  constructor(
    private readonly context: () => Context = () => ({}),
    /** A command threw or rejected (logged by the app). */
    private readonly onError: (id: string, e: unknown) => void = () => undefined,
  ) {}

  register(command: Command): void {
    if (this.commands.has(command.id)) throw new Error(`command ${command.id} already registered`);
    this.commands.set(command.id, command);
  }

  get(id: string): Command | undefined {
    return this.commands.get(id);
  }

  all(): Command[] {
    return [...this.commands.values()];
  }

  isEnabled(id: string, ctx: Context = this.context()): boolean {
    const command = this.commands.get(id);
    return command !== undefined && evaluateWhen(command.when, ctx);
  }

  /** Runs a command; `false` if unknown or disabled in the current context. */
  execute(id: string): boolean {
    const command = this.commands.get(id);
    if (!command) {
      console.error(`unknown command ${id}`);
      return false;
    }
    if (!evaluateWhen(command.when, this.context())) return false;
    const failed = (e: unknown): void => {
      console.error(`command ${id} failed:`, e);
      this.onError(id, e);
    };
    try {
      command.run()?.catch(failed);
    } catch (e) {
      failed(e);
    }
    return true;
  }
}
