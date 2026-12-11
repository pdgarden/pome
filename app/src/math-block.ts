/**
 * Math in the editor's tree. `$$` display math (RICH_SPEC §5, step 34): a block
 * parser following comrak's `math_dollars_block` rule, so the Lezer blocks
 * match the render's `div.math` (32: Lezer has no math). A line holding only
 * `$$` (indent < 4) opens the block, interrupting a paragraph as comrak
 * does; the next `$$` line, or the end of its container, closes it.
 * `$$x$$` on one line stays inline (the render keeps it in its paragraph).
 *
 * Inline math (`InlineMath`, Rich §4): `$x$` (no space inside the dollars,
 * no digit right after the closing one: comrak's `math_dollars`), `$$x$$`
 * and `` $`x`$ `` (`math_code`), so its TeX isn't read as emphasis.
 */
import { tags as t } from '@lezer/highlight';
import type { BlockContext, Element, InlineContext, Line, MarkdownConfig } from '@lezer/markdown';

const FENCE = /^\$\$[ \t]*$/;

function isFence(line: Line): boolean {
  return line.indent - line.baseIndent < 4 && FENCE.test(line.text.slice(line.pos));
}

export const mathBlock: MarkdownConfig = {
  defineNodes: [
    'InlineMath',
    { name: 'InlineMathMark', style: t.processingInstruction },
    { name: 'DisplayMath', block: true },
    { name: 'DisplayMathMark', style: t.processingInstruction },
    { name: 'DisplayMathText', style: t.monospace },
  ],
  parseBlock: [
    {
      name: 'DisplayMath',
      before: 'FencedCode',
      parse(cx: BlockContext, line: Line): boolean {
        if (!isFence(line)) return false;
        const from = cx.lineStart + line.pos;
        const children: Element[] = [cx.elt('DisplayMathMark', from, from + 2)];
        let textFrom = -1;
        let textTo = -1;
        let closed = false;
        while (cx.nextLine() && depthOf(line) >= cx.depth) {
          children.push(...line.markers);
          if (isFence(line)) {
            const at = cx.lineStart + line.pos;
            children.push(cx.elt('DisplayMathMark', at, at + 2));
            cx.nextLine();
            closed = true;
            break;
          }
          if (textFrom < 0) textFrom = cx.lineStart + line.basePos;
          textTo = cx.lineStart + line.text.length;
        }
        if (textFrom >= 0 && textTo > textFrom)
          children.splice(1, 0, cx.elt('DisplayMathText', textFrom, textTo));
        const end = closed ? cx.prevLineEnd() : Math.max(textTo, from + 2);
        children.sort((a, b) => eltFrom(a) - eltFrom(b));
        cx.addElement(cx.elt('DisplayMath', from, end, children));
        return true;
      },
      // `$$` ends a paragraph without a blank line (comrak: `p` + `div.math`).
      endLeaf: (_cx: BlockContext, line: Line): boolean => isFence(line),
    },
  ],
  parseInline: [
    {
      name: 'InlineMath',
      before: 'Emphasis',
      parse(cx: InlineContext, next: number, pos: number): number {
        if (next !== DOLLAR) return -1;
        const span = inlineMath(cx.text, pos - cx.offset, cx.end - cx.offset);
        if (!span) return -1;
        const [open, close, end] = span;
        const from = pos;
        const to = cx.offset + end;
        return cx.addElement(
          cx.elt('InlineMath', from, to, [
            cx.elt('InlineMathMark', from, from + open),
            cx.elt('InlineMathMark', to - close, to),
          ]),
        );
      },
    },
  ],
};

const DOLLAR = 36;
const space = (c: string | undefined): boolean => c === undefined || /\s/.test(c);

/**
 * The inline math starting at `at` in `text` (up to `end`): its opening and
 * closing delimiter lengths and its end, or `null`.
 */
export function inlineMath(text: string, at: number, end: number): [number, number, number] | null {
  if (text[at] !== '$' || text[at - 1] === '$') return null;
  if (text[at + 1] === '`') {
    const close = text.indexOf('`$', at + 2);
    return close > at + 2 && close + 2 <= end ? [2, 2, close + 2] : null;
  }
  if (text[at + 1] === '$') {
    const close = text.indexOf('$$', at + 2);
    if (close <= at + 2 || close + 2 > end || text[close + 2] === '$') return null;
    return [2, 2, close + 2];
  }
  if (space(text[at + 1])) return null;
  for (let i = at + 1; i < end; i++) {
    const c = text[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (c !== '$') continue;
    if (space(text[i - 1]) || /[0-9]/.test(text[i + 1] ?? '')) return null;
    return [1, 1, i + 1];
  }
  return null;
}

/** The line's container depth (not in the typings; Lezer's own fenced code reads it). */
function depthOf(line: Line): number {
  return (line as unknown as { depth: number }).depth;
}

/** An element's start (not in the typings). */
function eltFrom(e: Element): number {
  return (e as unknown as { from: number }).from;
}
