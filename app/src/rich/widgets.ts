/**
 * Widgets of the Rich view (RICH_SPEC §4, §5): what stands for hidden
 * markdown markers. Small, compared by value (`eq`), so a rebuild of the
 * decorations keeps their DOM.
 */
import { WidgetType } from '@codemirror/view';

/** Preview bullets by nesting level (disc, circle, square, then square), drawn by `rich.css`. */
const BULLETS = ['disc', 'circle', 'square'];

export class BulletWidget extends WidgetType {
  constructor(readonly level: number) {
    super();
  }
  override eq(o: BulletWidget): boolean {
    return o.level === this.level;
  }
  override toDOM(): HTMLElement {
    const s = document.createElement('span');
    s.className = `cm-rich-bullet cm-rich-${BULLETS[Math.min(this.level - 1, BULLETS.length - 1)] ?? 'disc'}`;
    return s;
  }
}

/** A task's checkbox; a click toggles the source (`rich/index.ts`). */
export class TaskWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  override eq(o: TaskWidget): boolean {
    return o.checked === this.checked;
  }
  override toDOM(): HTMLElement {
    const s = document.createElement('span');
    s.className = 'cm-rich-task';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.tabIndex = -1;
    box.checked = this.checked;
    box.setAttribute('aria-label', this.checked ? 'Done task' : 'Open task');
    s.append(box);
    return s;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

export type AlertKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

/** An alert's `[!NOTE]` line: the Preview's title (`Note`, no icon, as `pome-render`). */
export class AlertTitleWidget extends WidgetType {
  constructor(readonly kind: AlertKind) {
    super();
  }
  override eq(o: AlertTitleWidget): boolean {
    return o.kind === this.kind;
  }
  override toDOM(): HTMLElement {
    const s = document.createElement('span');
    s.className = 'cm-rich-alert-title';
    s.textContent = this.kind.charAt(0).toUpperCase() + this.kind.slice(1);
    return s;
  }
}

/** A text stand-in: a rule, a hard break `↵`, a footnote number, an emoji. */
export class TextWidget extends WidgetType {
  constructor(
    readonly className: string,
    readonly text: string,
    readonly tag: 'span' | 'sup' = 'span',
  ) {
    super();
  }
  override eq(o: TextWidget): boolean {
    return o.className === this.className && o.text === this.text && o.tag === this.tag;
  }
  override toDOM(): HTMLElement {
    const s = document.createElement(this.tag);
    s.className = this.className;
    s.textContent = this.text;
    return s;
  }
}

/**
 * A heading's fold chevron (RICH_SPEC §9), in the left margin: shown on the
 * line's hover, always when folded; left of the revealed `##` when shown.
 * A click folds / unfolds its section (`rich/index.ts`).
 */
export class FoldWidget extends WidgetType {
  constructor(
    readonly folded: boolean,
    /** The `## ` it stands left of, when revealed (its length), else 0. */
    readonly marker: number,
  ) {
    super();
  }
  override eq(o: FoldWidget): boolean {
    return o.folded === this.folded && o.marker === this.marker;
  }
  override toDOM(): HTMLElement {
    const s = document.createElement('span');
    s.className = this.folded ? 'cm-rich-fold cm-rich-folded' : 'cm-rich-fold';
    s.setAttribute('role', 'button');
    s.setAttribute('aria-label', this.folded ? 'Unfold section' : 'Fold section');
    s.title = this.folded ? 'Unfold' : 'Fold';
    if (this.marker) s.style.setProperty('--rich-marker', String(this.marker));
    return s;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}
