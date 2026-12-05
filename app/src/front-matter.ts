/**
 * Front matter in the editor (EDITOR_SPEC §5.4): a markdown parser extension
 * recognizing the renderer's rule (`front_matter.rs`): a first line `---`
 * (YAML, closed by `---` or `...`) or `+++` (TOML, closed by `+++`); no
 * closing line = not front matter. Its content is highlighted as YAML / TOML
 * (grammars loaded on first use, like fenced code) and the block folds.
 */
import { foldNodeProp, ParseContext, type LanguageDescription } from '@codemirror/language';
import { parseMixed, type Input } from '@lezer/common';
import { tags as t } from '@lezer/highlight';
import type { BlockContext, Line, MarkdownConfig } from '@lezer/markdown';
import { fenceLanguage } from './fence-languages';

/** Front matter longer than this (characters) isn't looked for. */
const MAX_SCAN = 100_000;

/** End offset (after the closing line's text) of the front matter of `text`, or `-1`. */
export function frontMatterLength(text: string): number {
  const first = /^([-+]{3})[ \t]*(?:\n|$)/.exec(text);
  if (!first || (first[1] !== '---' && first[1] !== '+++')) return -1;
  const close = first[1] === '---' ? /^(?:---|\.\.\.)[ \t]*$/ : /^\+\+\+[ \t]*$/;
  let pos = first[0].length;
  if (!first[0].endsWith('\n')) return -1;
  while (pos < text.length) {
    const nl = text.indexOf('\n', pos);
    const end = nl < 0 ? text.length : nl;
    if (close.test(text.slice(pos, end))) return end;
    if (nl < 0) break;
    pos = nl + 1;
  }
  return -1;
}

/** The parser's input: not in `BlockContext`'s typings, but always set. */
function inputOf(cx: BlockContext): Input | undefined {
  return (cx as unknown as { input?: Input }).input;
}

const lazyParser = (lang: LanguageDescription | null) => {
  if (!lang) return null;
  return lang.support ? lang.support.language.parser : ParseContext.getSkippingParser(lang.load());
};

export const frontMatter: MarkdownConfig = {
  defineNodes: [
    { name: 'FrontMatter', block: true },
    { name: 'FrontMatterMark', style: t.processingInstruction },
    'YAMLFrontMatter',
    'TOMLFrontMatter',
  ],
  parseBlock: [
    {
      name: 'FrontMatter',
      before: 'HorizontalRule',
      parse(cx: BlockContext, line: Line): boolean {
        if (cx.lineStart !== 0 || line.text !== line.text.trimStart()) return false;
        const input = inputOf(cx);
        if (!input) return false;
        const end = frontMatterLength(input.read(0, Math.min(input.length, MAX_SCAN)));
        if (end < 0) return false;
        const yaml = line.text.startsWith('---');
        const openEnd = 3;
        const children = [cx.elt('FrontMatterMark', 0, openEnd)];
        let contentFrom = -1;
        let closeFrom = 0;
        while (cx.nextLine()) {
          if (cx.lineStart + line.text.length >= end) {
            closeFrom = cx.lineStart;
            break;
          }
          if (contentFrom < 0) contentFrom = cx.lineStart;
        }
        if (contentFrom >= 0) {
          const contentTo = closeFrom - 1;
          children.push(
            cx.elt(yaml ? 'YAMLFrontMatter' : 'TOMLFrontMatter', contentFrom, contentTo),
          );
        }
        children.push(cx.elt('FrontMatterMark', closeFrom, closeFrom + 3));
        cx.nextLine();
        cx.addElement(cx.elt('FrontMatter', 0, end, children));
        return true;
      },
    },
  ],
  wrap: parseMixed((node) => {
    const name = node.type.name;
    if (name === 'YAMLFrontMatter') {
      const parser = lazyParser(fenceLanguage('yaml'));
      return parser ? { parser } : null;
    }
    if (name === 'TOMLFrontMatter') {
      const parser = lazyParser(fenceLanguage('toml'));
      return parser ? { parser } : null;
    }
    return null;
  }),
  props: [
    foldNodeProp.add({
      FrontMatter: (node, state) => ({ from: state.doc.lineAt(node.from).to, to: node.to }),
    }),
  ],
};
