/**
 * The link under a position of the source (EDITOR_SPEC §5.6 follow link):
 * inline links and images, reference-style links (resolved through their
 * definition), autolinks `<…>`, bare URLs (GFM), and the URL of a link
 * definition itself. Read from the syntax tree; what to do with the target
 * is decided by the preview's rules (`classifyLink`).
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolveInner']>;

export interface SourceLink {
  /** The target as written (`<…>` removed), `null` for an undefined reference. */
  href: string | null;
  image: boolean;
  /** The link's span in the source. */
  from: number;
  to: number;
  /** Reference label of a reference-style link (`[text][label]`, `[label]`). */
  label?: string;
}

const KINDS = new Set(['Link', 'Image', 'Autolink', 'URL', 'LinkReference']);

/** `[Foo  Bar]` and `[foo bar]` are the same label (CommonMark: case-fold, collapse spaces). */
export function normalizeLabel(label: string): string {
  return label
    .replace(/^\[|\]$/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

const unbracket = (url: string): string =>
  url.startsWith('<') && url.endsWith('>') ? url.slice(1, -1) : url;

function child(node: SyntaxNode, name: string): SyntaxNode | null {
  for (let c = node.firstChild; c; c = c.nextSibling) if (c.name === name) return c;
  return null;
}

/** The URL of the definition of `label` (`[label]: url`), or `null`. */
export function definitionOf(state: EditorState, label: string): string | null {
  const tree = ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state);
  const want = normalizeLabel(label);
  let found: string | null = null;
  tree.iterate({
    enter(n) {
      if (found !== null) return false;
      if (n.name !== 'LinkReference') return;
      const l = child(n.node, 'LinkLabel');
      const u = child(n.node, 'URL');
      if (l && u && normalizeLabel(state.sliceDoc(l.from, l.to)) === want)
        found = unbracket(state.sliceDoc(u.from, u.to));
      return false;
    },
  });
  return found;
}

/** A bare URL / autolink target as a URL (`www.` → `http://`, an e-mail → `mailto:`). */
function autolinkHref(text: string): string {
  if (/^www\./i.test(text)) return `http://${text}`;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text) && text.includes('@')) return `mailto:${text}`;
  return text;
}

function linkOf(state: EditorState, node: SyntaxNode): SourceLink | null {
  const span = { from: node.from, to: node.to };
  switch (node.name) {
    case 'URL':
      return { ...span, href: autolinkHref(state.sliceDoc(node.from, node.to)), image: false };
    case 'Autolink': {
      const u = child(node, 'URL');
      return u ? { ...span, href: autolinkHref(state.sliceDoc(u.from, u.to)), image: false } : null;
    }
    case 'LinkReference': {
      const u = child(node, 'URL');
      return u ? { ...span, href: unbracket(state.sliceDoc(u.from, u.to)), image: false } : null;
    }
    default: {
      const image = node.name === 'Image';
      const u = child(node, 'URL');
      if (u) return { ...span, href: unbracket(state.sliceDoc(u.from, u.to)), image };
      // Reference style: `[text][label]`, `[label][]`, `[label]`.
      const l = child(node, 'LinkLabel');
      let label = l ? state.sliceDoc(l.from, l.to) : '';
      if (!normalizeLabel(label)) {
        const marks: SyntaxNode[] = [];
        for (let c = node.firstChild; c; c = c.nextSibling)
          if (c.name === 'LinkMark') marks.push(c);
        const open = marks[0];
        const close = marks[1];
        if (!open || !close) return null;
        label = state.sliceDoc(open.to, close.from);
      }
      return { ...span, href: definitionOf(state, label), image, label: normalizeLabel(label) };
    }
  }
}

/** The link at `pos` (the innermost one: an image inside a link is the image), or `null`. */
export function linkAt(state: EditorState, pos: number): SourceLink | null {
  const tree =
    ensureSyntaxTree(state, Math.min(state.doc.length, pos + 1), 50) ?? syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (let n: SyntaxNode | null = tree.resolveInner(pos, side); n; n = n.parent) {
      if (!KINDS.has(n.name)) continue;
      // A URL inside a link / definition belongs to it.
      if (n.name === 'URL' && n.parent && KINDS.has(n.parent.name)) continue;
      if (pos < n.from || pos > n.to) continue;
      const link = linkOf(state, n);
      if (link) return link;
    }
  }
  return null;
}

/**
 * `Mod+Click` on a link follows it (§5.6); a plain click still just places the
 * cursor (`Alt+Click` adds one, §5.1). While `Mod` is held, the pointer
 * becomes a hand over links.
 */
export function followOnModClick(
  mac: boolean,
  follow: (view: EditorView, link: SourceLink) => void,
): Extension {
  const modOf = (e: MouseEvent | KeyboardEvent): boolean => (mac ? e.metaKey : e.ctrlKey);
  let last: { x: number; y: number } | null = null;
  const hover = (view: EditorView, mod: boolean): void => {
    let on = false;
    if (mod && last) {
      const pos = view.posAtCoords(last, false);
      on = linkAt(view.state, pos) !== null;
    }
    view.contentDOM.classList.toggle('pome-link-hover', on);
  };
  return [
    EditorView.domEventHandlers({
      mousedown(e, view) {
        if (!modOf(e) || e.altKey || e.shiftKey || e.button !== 0) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        const link = pos === null ? null : linkAt(view.state, pos);
        if (!link) return false;
        e.preventDefault();
        follow(view, link);
        return true;
      },
      mousemove(e, view) {
        last = { x: e.clientX, y: e.clientY };
        hover(view, modOf(e));
        return false;
      },
      mouseleave(_e, view) {
        last = null;
        hover(view, false);
        return false;
      },
      keydown(e, view) {
        if (e.key === 'Meta' || e.key === 'Control') hover(view, modOf(e));
        return false;
      },
      keyup(e, view) {
        if (e.key === 'Meta' || e.key === 'Control') hover(view, false);
        return false;
      },
      blur(_e, view) {
        hover(view, false);
        return false;
      },
    }),
    EditorView.theme({ '.pome-link-hover': { cursor: 'pointer' } }),
  ];
}
