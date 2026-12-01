import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');

function files(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? files(path.join(dir, e.name))
        : [path.join(dir, e.name)],
    );
}

describe('Build', () => {
  beforeAll(() => {
    execSync('npx vite build', { cwd: root, stdio: 'pipe' });
  }, 120_000);

  it('erzeugt index.html mit CSP und connect-src none', () => {
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    expect(html).toMatch(
      /<meta http-equiv="Content-Security-Policy" content="[^"]*connect-src 'none'/,
    );
  });

  it('enthält keine Verweise auf externe Skripte, Stylesheets oder Schriften', () => {
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    expect(html).not.toMatch(/(?:src|href)=["'](?:https?:)?\/\//);
    for (const f of files(dist).filter((p) => /\.(css|html)$/.test(p))) {
      const text = fs.readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/@import\s+url\(\s*["']?https?:/);
      expect(text, f).not.toMatch(/url\(\s*["']?(?:https?:)?\/\//);
      expect(text, f).not.toMatch(
        /<(?:script|link)[^>]+(?:src|href)=["']https?:/,
      );
    }
    for (const f of files(dist).filter((p) => p.endsWith('.js'))) {
      const text = fs.readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(
        /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b\s*\(/,
      );
      expect(text, f).not.toMatch(/import\(\s*["']https?:/);
    }
  });
});
