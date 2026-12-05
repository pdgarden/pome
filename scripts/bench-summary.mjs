// Criterion results as a markdown table for the CI job summary (step 29).
// Informational: shared runners are too noisy for a regression gate.
//
// Usage: `npm run bench && node scripts/bench-summary.mjs [target/criterion]`
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = resolve(process.argv[2] ?? join(import.meta.dirname, '..', 'target', 'criterion'));
const ms = (ns) => `${(ns / 1e6).toFixed(2)} ms`;
const rows = [];
for (const name of existsSync(dir) ? readdirSync(dir).sort() : []) {
  const file = join(dir, name, 'new', 'estimates.json');
  if (!existsSync(file)) continue;
  const { mean, median } = JSON.parse(readFileSync(file, 'utf8'));
  const [lo, hi] = [mean.confidence_interval.lower_bound, mean.confidence_interval.upper_bound];
  rows.push(
    `| \`${name}\` | ${ms(mean.point_estimate)} | ${ms(lo)} – ${ms(hi)} | ${ms(median.point_estimate)} |`,
  );
}
if (rows.length === 0) {
  console.error(`no criterion results in ${dir}`);
  process.exit(1);
}
console.log(
  [
    '### Benchmarks (criterion, informational)',
    '',
    '| Benchmark | Mean | 95 % CI | Median |',
    '|---|---|---|---|',
    ...rows,
    '',
    'Shared runner: compare trends, not single runs. Reference numbers: `dev/notes/MEASUREMENTS.md`.',
  ].join('\n'),
);
