/**
 * Completion sources (EDITOR_SPEC §5.3), loaded on the first trigger
 * (`completion.ts`): heading anchors of the document or of another file,
 * relative paths (images first after `![`), footnote ids, fence languages
 * (what the preview highlights, plus `mermaid` and `math`).
 */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  startCompletion,
} from '@codemirror/autocomplete';
import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { ALIASES, COMMON, LOADERS } from '../preview/hljs-languages';
import type { Heading } from './bridge';
import type { CompletionHost, Trigger } from './completion';
import { encodeLinkPath } from './md-paste';

const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;
const MARKDOWN = /\.(?:md|markdown|mdown|mkd|mkdn)$/i;

function headingOptions(headings: readonly Heading[]): Completion[] {
  return headings.map((h, i) => ({
    label: h.id,
    detail: h.text,
    type: 'heading',
    // Document order.
    boost: -i / 10_000,
  }));
}

/** Footnote ids defined in the text (`[^id]:` at a line start). */
export function footnoteIds(state: EditorState): string[] {
  const ids = new Set<string>();
  for (const m of state.doc.toString().matchAll(/^ {0,3}\[\^([^\]\s]+)\]:/gm))
    if (m[1]) ids.add(m[1]);
  return [...ids];
}

/** Fence languages: every bundled highlight.js language and alias, `mermaid`, `math`. */
export function fenceLanguages(): Completion[] {
  const common = new Set(COMMON);
  const names = new Set([...Object.keys(LOADERS), ...Object.keys(ALIASES)]);
  const out: Completion[] = [
    { label: 'mermaid', type: 'keyword', boost: 2 },
    { label: 'math', type: 'keyword', boost: 2 },
  ];
  for (const n of [...names].sort())
    out.push({
      label: n,
      type: 'keyword',
      detail: ALIASES[n] ? `→ ${ALIASES[n]}` : undefined,
      boost: common.has(n) ? 1 : 0,
    });
  return out;
}

/** Decodes `%20`-style escapes of a typed path (as the renderer does). */
function decodePath(p: string): string {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

/** Folders re-open the popup on their content after being picked. */
function reopen(view: EditorView, completion: Completion, from: number, to: number): void {
  const insert = completion.label;
  view.dispatch({
    changes: { from, to, insert: encodeLinkPath(insert.slice(0, -1)) + '/' },
    selection: { anchor: from + encodeLinkPath(insert.slice(0, -1)).length + 1 },
    userEvent: 'input.complete',
  });
  startCompletion(view);
}

async function paths(
  t: Extract<Trigger, { kind: 'path' }>,
  host: CompletionHost,
): Promise<Completion[]> {
  const entries = await host.listDir(decodePath(t.dir));
  if (!entries) return [];
  return entries.map((e): Completion => {
    if (e.dir)
      return { label: `${e.name}/`, type: 'folder', boost: t.image ? 1 : 2, apply: reopen };
    const image = IMAGE.test(e.name);
    const md = MARKDOWN.test(e.name);
    return {
      label: e.name,
      type: image ? 'image' : 'file',
      apply: encodeLinkPath(e.name),
      boost: t.image ? (image ? 3 : 0) : md ? 1 : 0,
    };
  });
}

export async function complete(
  ctx: CompletionContext,
  t: Trigger,
  host: CompletionHost,
): Promise<CompletionResult | null> {
  let options: Completion[];
  let validFor = /^[^\s()[\]#]*$/;
  switch (t.kind) {
    case 'anchor':
      options = headingOptions(await host.headings(ctx.state.doc.toString()));
      break;
    case 'fileAnchor':
      options = headingOptions(await host.fileHeadings(decodePath(t.file)));
      break;
    case 'path':
      options = await paths(t, host);
      validFor = /^[^\s()[\]#/<>]*$/;
      break;
    case 'footnote':
      options = footnoteIds(ctx.state).map((id) => ({ label: id, type: 'footnote' }));
      validFor = /^[^\]\s]*$/;
      break;
    case 'fence':
      options = fenceLanguages();
      validFor = /^[\w+#.-]*$/;
      break;
  }
  if (ctx.aborted || !options.length) return null;
  return { from: t.from, options, validFor };
}
