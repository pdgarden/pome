/**
 * Where a typed trigger is plain text (EDITOR_SPEC §5.3): code, raw HTML,
 * front matter, math, link destinations and URLs. Shared by the insert
 * picker (`;;`) and the emoji popup (`:`), both lazy chunks.
 */
import { syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

/** Code, raw HTML, front matter, math (`math-block.ts`), link destinations and URLs. */
const EXCLUDED =
  /^(?:InlineCode|CodeText|CodeBlock|FencedCode|HTMLBlock|HTMLTag|Comment|CommentBlock|ProcessingInstruction|ProcessingInstructionBlock|FrontMatter|URL|Autolink|DisplayMath|InlineMath)$/;

/** Blocks inside which `$…$` / `$$…$$` math is looked for (else the line). */
const MATH_SCOPE = /^(?:Paragraph|ATXHeading\d|SetextHeading\d|TableCell)$/;

/** `pos` lies inside `$…$` or `$$…$$` closed after it (the renderer's math, §5.3). */
function inMath(state: EditorState, pos: number): boolean {
  const tree = syntaxTree(state);
  let { from, to } = state.doc.lineAt(pos);
  for (
    let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, 1);
    n;
    n = n.parent
  )
    if (MATH_SCOPE.test(n.name)) {
      ({ from, to } = n);
      break;
    }
  if (to - from > 20_000) return false;
  // Dollars inside code spans don't count.
  const chars = state.sliceDoc(from, to).split('');
  tree.iterate({
    from,
    to,
    enter: (n) => {
      if (n.name !== 'InlineCode') return;
      for (let i = Math.max(n.from, from); i < Math.min(n.to, to); i++) chars[i - from] = ' ';
    },
  });
  const text = chars.join('');
  const at = pos - from;
  let open: '$' | '$$' | null = null;
  const re = /\\[\s\S]|\$\$|\$/g;
  for (let m = re.exec(text); m && m.index < at; m = re.exec(text)) {
    const d = m[0];
    if (d.startsWith('\\')) continue;
    if (!open) {
      if (d === '$' && /\s/.test(text.charAt(m.index + 1) || ' ')) continue;
      open = d as '$' | '$$';
    } else if (d === '$$' ? open === '$$' : open === '$') open = null;
    else if (open === '$' && d === '$$') open = null;
  }
  if (!open) return false;
  // Math only if it closes later in the block.
  const rest = text.slice(at);
  return open === '$$' ? rest.includes('$$') : /(?<![\\$])\$(?!\$)/.test(rest);
}

/** The trigger at `from` is plain text there: code, math, HTML, front matter, a URL. */
export function insertExcluded(state: EditorState, from: number): boolean {
  const tree = syntaxTree(state);
  for (
    let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(from, 1);
    n;
    n = n.parent
  )
    if (EXCLUDED.test(n.name)) return true;
  const line = state.doc.lineAt(from);
  const before = line.text.slice(0, from - line.from);
  // A link destination being typed (not closed yet), a bare URL.
  if (/\]\(<?[^\s()]*$/.test(before)) return true;
  const word = /\S*$/.exec(before)?.[0] ?? '';
  if (/^[<(]?(?:[a-z][\w+.-]*:|www\.)/i.test(word)) return true;
  return inMath(state, from);
}
