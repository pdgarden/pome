import { markdownLanguage } from '@codemirror/lang-markdown';
import type { MarkdownParser } from '@lezer/markdown';
import { describe, expect, it } from 'vitest';
import { inlineMath, mathBlock } from './math-block';

const parser = (markdownLanguage.parser as MarkdownParser).configure([mathBlock]);
const tree = (text: string): string => parser.parse(text).toString();

describe('math in the editor tree (Rich §5, comrak math_dollars)', () => {
  it('parses `$$` blocks, ending a paragraph as comrak does', () => {
    expect(tree('$$\nx^2\n$$\n')).toBe(
      'Document(DisplayMath(DisplayMathMark,DisplayMathText,DisplayMathMark))',
    );
    expect(tree('Text then\n$$\ny\n$$')).toBe(
      'Document(Paragraph,DisplayMath(DisplayMathMark,DisplayMathText,DisplayMathMark))',
    );
    // In a list item, a quote; unclosed: to the end of its container.
    expect(tree('- a\n  $$\n  z\n  $$\n')).toContain('ListItem(ListMark,Paragraph,DisplayMath(');
    expect(tree('> $$\n> a\n> $$\n')).toContain('Blockquote(QuoteMark,DisplayMath(');
    expect(tree('$$\nopen')).toBe('Document(DisplayMath(DisplayMathMark,DisplayMathText))');
    // `$$x$$` alone stays inline (the render keeps it in its paragraph).
    expect(tree('$$x$$')).toBe('Document(Paragraph(InlineMath(InlineMathMark,InlineMathMark)))');
  });

  it('finds inline math as comrak does', () => {
    const at = (s: string): string | null => {
      const r = inlineMath(s, 0, s.length);
      return r ? s.slice(0, r[2]) : null;
    };
    expect(at('$x_1$ b')).toBe('$x_1$');
    expect(at('$$a$$ b')).toBe('$$a$$');
    expect(at('$`a$b`$ c')).toBe('$`a$b`$');
    expect(at('$ x$')).toBeNull(); // space after the opening dollar
    expect(at('$5 and $6')).toBeNull(); // space before the closing one
    expect(at('$a$1')).toBeNull(); // a digit right after
    expect(at('$a\\$b$')).toBe('$a\\$b$'); // escaped dollar inside
    expect(tree('a $x_1_$ b')).toBe(
      'Document(Paragraph(InlineMath(InlineMathMark,InlineMathMark)))',
    );
  });
});
