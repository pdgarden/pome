#!/usr/bin/env node
// Writes the test documents of step 05 into bench/docs/:
//   mixed-2000.md   2 000-line mixed document (same generator as the
//                   criterion bench, crates/pome-render/benches/render.rs)
//   large-200k.md   200 000 lines / ≈ 10 MB (git-ignored, regenerate)
//   rich-2000.md    2 000 lines of code in several languages, math, Mermaid
//                   and tables (step 15)
//   blocks-5000.md  ≈ 5 000 top-level blocks: long-document mode (step 15)
// Usage: node bench/gen-docs.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), 'docs');

/** Mixed chunk of `pome-render`'s bench; `filler` lengthens prose lines. */
function section(s, filler) {
  return `## Section ${s}

Paragraph ${s} with *emphasis*, **strong**, \`code\`, a [link](https://example.com/${s}),${filler}
an autolink https://example.org, math $x_${s}^2$ and a note[^n${s}] :tada:.${filler}
Second line of the paragraph with ~~strike~~ and more words to make it longer.${filler}

- item one${filler}
- item two with \`code\`
  - nested item
- [ ] task
- [x] done task

| Name | Value | Notes |
|:-----|------:|-------|
| a${s} | ${s} | first |
| b${s} | ${s * 2} | second |

\`\`\`rust
fn section_${s}() -> u32 {
    let x = ${s};
    x * 2
}
\`\`\`

> [!NOTE]
> An alert in section ${s}.${filler}

> A plain quote.${filler}

<details>
<summary>Details ${s}</summary>

Hidden *markdown* content.${filler}

</details>

[^n${s}]: Footnote ${s}.${filler}
`;
}

function mixedDocument(lines, filler = '') {
  const out = ['---', 'title: Benchmark', 'tags: [a, b]', '---'];
  for (let s = 1; out.length < lines; s++) out.push(...section(s, filler).split('\n').slice(0, -1));
  return out.slice(0, lines).join('\n') + '\n';
}

/** A section heavy in what the preview draws later: code, math, diagrams, tables. */
function richSection(s) {
  const langs = [
    [
      'ts',
      `export function f${s}(xs: number[]): number {\n  return xs.reduce((a, b) => a + b * ${s}, 0);\n}`,
    ],
    ['python', `def f${s}(xs):\n    """Sum."""\n    return sum(x * ${s} for x in xs)`],
    ['sh', `for f in *.md; do\n  echo "$f" | tr a-z A-Z  # ${s}\ndone`],
    ['json', `{ "id": ${s}, "tags": ["a", "b"], "ok": true }`],
  ];
  const [lang, code] = langs[s % langs.length];
  const diagram =
    s % 5 === 0
      ? `\n\`\`\`mermaid\nflowchart LR\n  A${s}[Start] --> B${s}{Check}\n  B${s} -->|yes| C${s}[Done]\n  B${s} -->|no| A${s}\n\`\`\`\n`
      : '';
  return `## Rich ${s}

Inline math $\\alpha_${s} + \\beta^2 = \\gamma$ and text around it.

$$
\\sum_{i=1}^{${s}} \\frac{i^2}{2} = \\int_0^1 x^{${s}} \\, dx
$$

\`\`\`${lang}
${code}
\`\`\`

| Key | Value | Formula |
|-----|------:|---------|
| k${s} | ${s} | $x^${s}$ |
| j${s} | ${s * 3} | $\\sqrt{${s}}$ |
${diagram}
\`\`\`rust
fn rich_${s}() -> Vec<u32> {
    (0..${s}).map(|i| i * 2).collect()
}
\`\`\`
`;
}

function richDocument(lines) {
  const out = ['# Rich benchmark', ''];
  for (let s = 1; out.length < lines; s++) out.push(...richSection(s).split('\n'));
  return out.slice(0, lines).join('\n') + '\n';
}

/** Many small top-level blocks: headings, paragraphs, lists, code. */
function blocksDocument(blocks) {
  const out = ['# Long document', ''];
  for (let i = 1; i < blocks; i++) {
    const k = i % 10;
    if (k === 0) out.push(`## Part ${i / 10}`);
    else if (k === 4) out.push(`- item ${i}`, `- item ${i} b`);
    else if (k === 7) out.push('```js', `const x${i} = ${i};`, '```');
    else
      out.push(
        `Paragraph ${i} with some *words* and \`code\` to wrap a little in the preview column.`,
      );
    out.push('');
  }
  return out.join('\n');
}

const FILLER =
  ' Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua; ut enim ad minim veniam, quis nostrud.';

for (const [name, text] of [
  ['mixed-2000.md', mixedDocument(2000)],
  ['large-200k.md', mixedDocument(200_000, FILLER)],
  ['rich-2000.md', richDocument(2000)],
  ['blocks-5000.md', blocksDocument(5000)],
]) {
  writeFileSync(join(out, name), text);
  const lines = text.split('\n').length - 1;
  console.log(`${name}: ${lines} lines, ${(Buffer.byteLength(text) / 1e6).toFixed(2)} MB`);
}
