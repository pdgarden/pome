import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cask, prependSection, releaseNotes, sectionOf } from './release.mjs';
import { checkVersions, readVersions } from './version.mjs';

const LOG = `# Changelog

Intro.

## 1.1.0 — 2027-01-02

### Fixes

- **editor**: a fix

## 1.0.0 — 2026-12-20

First.
`;

describe('changelog sections', () => {
  it('finds a version with or without v, up to the next section', () => {
    expect(sectionOf(LOG, 'v1.1.0')).toBe('### Fixes\n\n- **editor**: a fix');
    expect(sectionOf(LOG, '1.0.0')).toBe('First.');
    expect(sectionOf(LOG, '2.0.0')).toBeNull();
  });

  it('prepends a section after the header', () => {
    const out = prependSection(LOG, '## 1.2.0 — 2027-02-03\n\n### Features\n\n- new\n');
    expect(out.indexOf('## 1.2.0')).toBeGreaterThan(out.indexOf('Intro.'));
    expect(out.indexOf('## 1.2.0')).toBeLessThan(out.indexOf('## 1.1.0'));
    expect(sectionOf(out, '1.2.0')).toBe('### Features\n\n- new');
  });

  it('makes relative links absolute at the tag in release notes', () => {
    const s =
      'See [First open](docs/guide.md#first-open), [x](./a.md), [w](https://x.y/z), [h](#top).';
    expect(releaseNotes(s, '0.3.0')).toBe(
      'See [First open](https://github.com/pdgarden/pome/blob/v0.3.0/docs/guide.md#first-open), ' +
        '[x](https://github.com/pdgarden/pome/blob/v0.3.0/a.md), [w](https://x.y/z), [h](#top).',
    );
  });

  it('CHANGELOG.md has a section for the current version', () => {
    const root = resolve(import.meta.dirname, '..');
    const { version } = checkVersions(readVersions(root));
    const log = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8');
    expect(sectionOf(log, version)).toBeTruthy();
  });
});

describe('cask', () => {
  it('points at the release dmg with its sha256', () => {
    const c = cask('1.0.0-rc.1', 'a'.repeat(64));
    expect(c).toContain('version "1.0.0-rc.1"');
    expect(c).toContain(`sha256 "${'a'.repeat(64)}"`);
    expect(c).toContain('releases/download/v#{version}/pome_#{version}_universal.dmg');
    expect(c).toContain('xattr -dr com.apple.quarantine /Applications/pome.app');
  });
});
