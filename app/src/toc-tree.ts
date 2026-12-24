/**
 * The headings a table of contents lists (h1–h3) and their nesting, shared by
 * the Preview's sidebar (`preview/toc.ts`, rendered headings) and the outline
 * panel (`outline.ts`, headings of the source).
 */
export interface TocNode<H> {
  heading: H;
  children: TocNode<H>[];
}

/** The headings listed. */
export function tocHeadings<H extends { level: number }>(headings: readonly H[]): H[] {
  return headings.filter((h) => h.level >= 1 && h.level <= 3);
}

/**
 * Nests h1–h3 by level (a skipped level nests one step, as pandoc does);
 * h4–h6 are ignored.
 */
export function tocTree<H extends { level: number }>(headings: readonly H[]): TocNode<H>[] {
  const roots: TocNode<H>[] = [];
  const stack: TocNode<H>[] = [];
  for (const heading of tocHeadings(headings)) {
    const node: TocNode<H> = { heading, children: [] };
    while (stack.length && (stack.at(-1)?.heading.level ?? 0) >= heading.level) stack.pop();
    (stack.at(-1)?.children ?? roots).push(node);
    stack.push(node);
  }
  return roots;
}
