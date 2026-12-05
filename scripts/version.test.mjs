import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkVersions, readVersions, writeVersion } from './version.mjs';

const root = resolve(import.meta.dirname, '..');
const FILES = ['Cargo.toml', 'Cargo.lock', 'package.json', 'package-lock.json'];

describe('version files', () => {
  it('agree in the repository', () => {
    const r = checkVersions(readVersions(root));
    expect(r.error).toBeUndefined();
    expect(r.version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('tauri.conf.json has no version of its own (read from Cargo.toml)', () => {
    const conf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
    expect(conf.version).toBeUndefined();
  });
});

describe('writeVersion', () => {
  let dir;
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  const copy = () => {
    dir = mkdtempSync(join(tmpdir(), 'pome-version-'));
    for (const f of FILES) copyFileSync(join(root, f), join(dir, f));
    return dir;
  };

  it('writes every file, nothing else changes', () => {
    const d = copy();
    const before = readFileSync(join(d, 'Cargo.lock'), 'utf8');
    writeVersion(d, '9.8.7-rc.6');
    expect(checkVersions(readVersions(d))).toEqual({ version: '9.8.7-rc.6' });
    const after = readFileSync(join(d, 'Cargo.lock'), 'utf8');
    const changed = after.split('\n').filter((l, i) => l !== before.split('\n')[i]);
    expect(changed).toEqual(['version = "9.8.7-rc.6"', 'version = "9.8.7-rc.6"']);
  });

  it('rejects a version that is not SemVer', () => {
    expect(() => writeVersion(copy(), '1.2')).toThrow(/SemVer/);
  });

  it('reports files that disagree', () => {
    const r = checkVersions({ a: '1.0.0', b: '1.0.1' });
    expect(r.error).toMatch(/a: 1.0.0\n {2}b: 1.0.1/);
  });
});
