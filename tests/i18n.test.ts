import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json';

const root = path.resolve(import.meta.dirname, '..');

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'reference' ? [] : sources(p);
    return e.name.endsWith('.ts') && !p.includes('i18n') ? [p] : [];
  });
}

const code = ['src', 'src/ui', 'src/analysis', 'src/worker']
  .flatMap((d) => sources(path.join(root, d)))
  .filter((v, i, a) => a.indexOf(v) === i)
  .map((f) => fs.readFileSync(f, 'utf8'))
  .join('\n');

const keys = Object.keys(en);
const prefixes = new Set(keys.map((k) => k.split('.')[0]));
// Zeichenkettenliterale, die wie i18n-Schlüssel aussehen (Namensraum.irgendwas)
const literal = /['"`]([a-z]+(?:\.[A-Za-z0-9_${}.-]+)+)['"`]/g;
const used = [...code.matchAll(literal)]
  .map((m) => m[1] as string)
  .filter((k) => prefixes.has(k.split('.')[0] as string));

describe('i18n', () => {
  it('jeder im Code verwendete Schlüssel existiert in en.json', () => {
    const missing = used.filter((k) =>
      k.includes('${')
        ? !keys.some((e) => e.startsWith(k.split('${')[0] as string))
        : !(k in en),
    );
    expect(missing).toEqual([]);
  });

  it('jeder Schlüssel in en.json wird im Code verwendet', () => {
    const unused = keys.filter(
      (k) =>
        !used.some((u) =>
          u.includes('${') ? k.startsWith(u.split('${')[0] as string) : u === k,
        ),
    );
    expect(unused).toEqual([]);
  });

  it('keine fest eingebauten UI-Texte: t() wird nur mit Schlüsseln aufgerufen, textNodes nur über t()', () => {
    const ui = sources(path.join(root, 'src/ui')).concat(
      path.join(root, 'src/main.ts'),
    );
    for (const f of ui) {
      const src = fs.readFileSync(f, 'utf8');
      // h('tag', {...}, 'Literal mit Buchstaben') – feste Texte als Kindknoten wären ein Verstoß
      const bad = [
        ...src.matchAll(
          /\bh\(\s*'[a-z0-9]+'\s*,\s*(?:\{[^}]*\}|\{\})\s*,\s*'([^']*[A-Za-z]{3,}[^']*)'/g,
        ),
      ].map((m) => m[1]);
      expect(bad, f).toEqual([]);
    }
  });
});
