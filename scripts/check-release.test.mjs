import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkCsp, checkDist, remoteUrls } from './check-release.mjs';

const good = {
  app: {
    security: {
      csp: {
        'default-src': "'self'",
        'script-src': "'self'",
        'style-src': "'self' 'unsafe-inline'",
        'img-src': "'self' https: data:",
        'connect-src': 'ipc: http://ipc.localhost',
        'object-src': "'none'",
      },
    },
  },
};

describe('checkCsp', () => {
  it('accepts a local-only CSP (remote images allowed)', () => {
    expect(checkCsp(good)).toEqual([]);
  });

  it('accepts the string form', () => {
    expect(
      checkCsp({
        app: { security: { csp: "default-src 'self'; script-src 'self'; object-src 'none'" } },
      }),
    ).toEqual([]);
  });

  it('fails without a CSP', () => {
    expect(checkCsp({ app: { security: {} } })).toHaveLength(1);
    expect(checkCsp({ app: { security: { csp: null } } })).toHaveLength(1);
    expect(checkCsp({})).toHaveLength(1);
  });

  it('fails on remote or unsafe script sources', () => {
    const csp = {
      ...good.app.security.csp,
      'script-src': "'self' https://cdn.example.com 'unsafe-eval'",
    };
    const problems = checkCsp({ app: { security: { csp } } });
    expect(problems).toHaveLength(2);
  });

  it('fails on a remote connect-src', () => {
    const csp = { ...good.app.security.csp, 'connect-src': 'ipc: https:' };
    expect(checkCsp({ app: { security: { csp } } })).toHaveLength(1);
  });
});

describe('remoteUrls', () => {
  it('finds a remote script in HTML', () => {
    expect(
      remoteUrls('index.html', '<script src="https://cdn.example.com/x.js"></script>'),
    ).toEqual(['https://cdn.example.com/x.js']);
  });

  it('finds protocol-relative URLs in CSS', () => {
    expect(remoteUrls('a.css', '@import url(//fonts.example.com/f.css);')).toEqual([
      '//fonts.example.com/f.css',
    ]);
  });

  it('allows inert library strings in scripts, not other hosts', () => {
    const js =
      'const ns="http://www.w3.org/2000/svg";// see https://chevrotain.io/docs/x\nfetch("https://api.example.com/v1")';
    expect(remoteUrls('a.js', js)).toEqual(['https://api.example.com/v1']);
  });

  it('ignores local paths and `//` comments in scripts', () => {
    expect(remoteUrls('a.js', 'import("/assets/x.js");//a.b.cd comment')).toEqual([]);
    expect(remoteUrls('index.html', '<script src="/assets/index.js"></script>')).toEqual([]);
  });
});

describe('checkDist', () => {
  let dir = '';
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  it('passes a clean build and fails one with a remote URL', () => {
    dir = mkdtempSync(join(tmpdir(), 'pome-dist-'));
    writeFileSync(
      join(dir, 'index.html'),
      '<script type="module" src="/assets/index.js"></script>',
    );
    writeFileSync(
      join(dir, 'index.js'),
      'document.createElementNS("http://www.w3.org/2000/svg","svg")',
    );
    expect(checkDist(dir)).toEqual([]);
    writeFileSync(join(dir, 'style.css'), 'body{background:url(https://example.com/bg.png)}');
    expect(checkDist(dir)).toEqual(['style.css: remote URL https://example.com/bg.png']);
  });

  it('fails on an empty directory', () => {
    dir = mkdtempSync(join(tmpdir(), 'pome-dist-'));
    expect(checkDist(dir)).toHaveLength(1);
  });
});
