/**
 * Follow link from the source (`Mod+Click`, `F12`; EDITOR_SPEC §5.6), with
 * the preview's rules (`classifyLink`, §7): `#anchor` → the heading (ids from
 * the renderer, never re-slugged here); a markdown file → a tab, at its
 * `#anchor`; a link to this file → its heading; URL →
 * the system browser; image → the preview's zoom viewer; another local file
 * → revealed. Loaded on first use.
 */
import type { EditorView } from '@codemirror/view';
import { classifyLink } from '../preview/links';
import type { Heading } from './bridge';
import { jumpTo } from './headings';
import { recordStop } from './nav-history';
import type { SourceLink } from './link-at';

export interface FollowDeps {
  /** Folder and path of the document (`null` when untitled). */
  dir: string | null;
  file: string | null;
  /** The document's headings with their ids, from the renderer. */
  headings: () => Promise<readonly Heading[]>;
  openUrl: (url: string) => Promise<void>;
  openMarkdown: (path: string, anchor: string | null) => Promise<void>;
  reveal: (path: string) => Promise<void>;
  /** The preview's zoom viewer on the image written at `line` with this target. */
  zoomImage: (line: number, href: string) => void;
  toast: (message: string, error?: boolean) => void;
  perfLog: (line: string) => void;
}

const baseName = (path: string): string => path.replace(/\\/g, '/').split('/').pop() ?? path;

/** The heading with this id (GitHub's `user-content-` prefix accepted). */
export function headingById(headings: readonly Heading[], id: string): Heading | undefined {
  const bare = id.replace(/^user-content-/, '');
  return headings.find((h) => h.id === id || h.id === bare);
}

/**
 * Moves the cursor to the heading `#id` (§7 anchors) and returns its line,
 * `null` if there is no such heading. The heading at the top of the view; a
 * back stop left unless `stop` is false.
 */
export function jumpToHeading(
  view: EditorView,
  headings: readonly Heading[],
  id: string,
  stop = true,
): number | null {
  const h = headingById(headings, id);
  if (!h) return null;
  const doc = view.state.doc;
  const pos = doc.line(Math.min(Math.max(h.line, 1), doc.lines)).from;
  const spec = jumpTo(view.state, pos);
  // A tab just opened by a link: its first cursor isn't a place to go back to.
  if (!stop) spec.effects = spec.effects.filter((e) => !e.is(recordStop));
  view.dispatch(spec);
  return h.line;
}

export async function followLink(view: EditorView, link: SourceLink, d: FollowDeps): Promise<void> {
  if (link.href === null) {
    d.perfLog('follow · undefined reference');
    d.toast(`No definition for the link “[${link.label ?? ''}]”`);
    return;
  }
  if (link.image) {
    d.perfLog('follow · image');
    d.zoomImage(view.state.doc.lineAt(link.from).number, link.href);
    return;
  }
  const action = classifyLink(link.href, d.dir, d.file);
  // The kind only: a link target is document content (§13.6).
  d.perfLog(`follow · ${action.kind}`);
  const failed = (what: string) => (e: unknown) => d.toast(`${what}: ${String(e)}`, true);
  switch (action.kind) {
    case 'anchor': {
      if (jumpToHeading(view, await d.headings(), action.id) === null)
        d.toast(`No “#${action.id}” in this document`);
      return;
    }
    case 'external':
      await d.openUrl(action.url).catch(failed('Couldn’t open the link'));
      return;
    case 'markdown':
      await d.openMarkdown(action.path, action.anchor).catch(failed('Couldn’t open the file'));
      return;
    case 'reveal':
      await d
        .reveal(action.path)
        .then(() => d.toast(`“${baseName(action.path)}” shown in Finder`))
        .catch(failed('Couldn’t show the file'));
      return;
    case 'none':
      if (action.reason) d.toast(action.reason);
      return;
  }
}
