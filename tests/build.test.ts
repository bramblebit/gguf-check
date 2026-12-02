import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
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

  it('erster Seitenaufruf ohne Referenzsammlung ≤ 300 KB gzip; Sammlung ist ein eigener Chunk', () => {
    const all = files(dist);
    const ref = all.filter((p) => /[\\/]reference-[^\\/]*\.js$/.test(p));
    expect(ref.length).toBe(1);
    const first = all.filter((p) => !ref.includes(p));
    const gz = first.reduce(
      (n, f) => n + gzipSync(fs.readFileSync(f)).length,
      0,
    );
    expect(gz).toBeLessThanOrEqual(300 * 1024);
    // index.html und die Seiten-Skripte laden den Chunk nicht direkt (nur der Worker, bei Bedarf)
    const refName = path.basename(ref[0] as string);
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    expect(html).not.toContain(refName);
    const mainJs = first.filter(
      (p) => p.endsWith('.js') && !/worker/i.test(path.basename(p)),
    );
    for (const f of mainJs)
      expect(fs.readFileSync(f, 'utf8'), f).not.toContain(refName);
  });

  it('alle Ressourcen-URLs beginnen mit /gguf-check/', () => {
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    const urls = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(
      (m) => m[1] as string,
    );
    expect(urls.length).toBeGreaterThan(2);
    for (const u of urls) expect(u).toMatch(/^\/gguf-check\//);
    for (const f of files(dist).filter((p) => /\.(css|js)$/.test(p))) {
      const text = fs.readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/url\(\s*["']?\/(?!gguf-check\/)/);
      expect(text, f).not.toMatch(/["'`]\/assets\//);
    }
  });

  it('enthält kein OWNER-Platzhalter, weder im Code noch im Build', () => {
    const dirs = [path.join(root, 'src'), dist, path.join(root, 'public')];
    for (const f of dirs.flatMap((d) => files(d)))
      expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/\bOWNER\b/);
  });

  it('externe Links nur als <a href> auf erlaubte Hosts', () => {
    const allowed = new Set([
      'bramblebit.github.io',
      'github.com',
      'docs.github.com',
    ]);
    for (const f of files(dist).filter((p) => /\.(js|html|css)$/.test(p))) {
      const text = fs.readFileSync(f, 'utf8');
      for (const m of text.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
        const host = (m[1] as string).toLowerCase();
        // w3.org: XML-Namensraum in SVG-Code, keine Ressource
        if (host === 'www.w3.org') continue;
        // example.com: Beispieltexte der Musterregeln (reservierte Dokumentationsdomain), keine Ressource
        if (host === 'example.com') continue;
        expect(allowed.has(host), `${f}: ${m[0]}`).toBe(true);
      }
    }
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    expect(html).not.toMatch(/(?:src|href)=["'](?:https?:)?\/\//);
  });
});
