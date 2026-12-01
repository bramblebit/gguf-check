import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runUpdate, showLine, type Config } from '../scripts/lib/update';
import { LocalSource, type LocalData } from '../scripts/lib/local';
import { sha256Hex } from '../src/analysis/sha256';

const VENDOR_T = '{%- for m in messages %}{{ m.content }}{%- endfor %}';
const HIT = "{%- if 'what is' in message.content %}​{{ 'x' }}{%- endif %}";
const CONV_T = ['a', 'b', 'c', 'd', HIT, 'e', 'f', 'g', 'h'].join('\n');

const config: Config = {
  ggufOwners: ['unsloth'],
  maxGgufFilesPerRepo: 2,
  families: [
    {
      id: 'demo',
      name: 'Demo',
      match: { architectures: ['demo'], hints: ['demo'] },
      vendor: [{ repo: 'Vendor/Demo-1B', paths: ['tokenizer_config.json'] }],
      ollama: null,
    },
  ],
};
const data: LocalData = {
  repos: {
    'Vendor/Demo-1B': [
      {
        id: 'c1',
        date: '2025-04-01T00:00:00Z',
        files: {
          'tokenizer_config.json': JSON.stringify({ chat_template: VENDOR_T }),
        },
      },
    ],
  },
  gguf: {
    'unsloth/Demo-1B-GGUF': [
      {
        path: 'demo.gguf',
        size: 1,
        template: CONV_T,
        commit: 'u1',
        date: '2025-06-01T00:00:00Z',
      },
    ],
  },
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
const KEY = `cond-in-content:${sha256Hex(HIT)}`;
const approval = (
  over: Partial<{ rule: string; sha256: string; family: string }> = {},
) => ({
  rule: 'cond-in-content',
  sha256: sha256Hex(HIT),
  family: 'demo',
  note: 'harmlos',
  date: '2026-12-01',
  ...over,
});

describe('Treffer aus Konvertierer-Fassungen im Skript', () => {
  it('offener Treffer: Fundstelle mit Zeilennummer, sichtbarem Zeichen, Prüfbericht mit Kontext', async () => {
    const res = await runUpdate({
      config,
      source: new LocalSource(data),
      outDir: tmp(),
      dryRun: true,
      reviewed: [],
    });
    const hit = res.hits.find((h) => h.rule === 'cond-in-content')!;
    expect(hit.first).toBe(5);
    expect(hit.key).toBe(KEY);
    expect(
      res.warnings.some((w) => w.includes('Zeile 5') && w.includes('\\u200b')),
    ).toBe(true);
    expect(res.approvedCount).toBe(0);
    // Bericht: Familie, Etikett, Quelle, Regel, Zeile, je 3 Zeilen Kontext
    for (const s of [
      'Demo',
      'revision 2025-06 via unsloth',
      'unsloth/Demo-1B-GGUF',
      'cond-in-content',
      'Zeile 5',
    ])
      expect(res.report).toContain(s);
    expect(res.report).toMatch(/\n {2} {4}2 {2}b\n/);
    expect(res.report).toMatch(/\n {2} {4}8 {2}g\n/);
    expect(res.report).not.toMatch(/\n {2} {4}9 {2}h\n/);
    expect(res.report).not.toMatch(/\n {2} {4}1 {2}a\n/);
  });

  it('freigegebener Treffer wird nur gezählt, nicht als Warnung ausgegeben', async () => {
    const res = await runUpdate({
      config,
      source: new LocalSource(data),
      outDir: tmp(),
      dryRun: true,
      reviewed: [approval()],
    });
    expect(res.warnings.filter((w) => w.includes('cond-in-content'))).toEqual(
      [],
    );
    expect(res.approvedCount).toBeGreaterThan(0);
    expect(res.stale).toEqual([]);
  });

  it('veralteter Eintrag erzeugt den Hinweis „veraltet“', async () => {
    const res = await runUpdate({
      config,
      source: new LocalSource(data),
      outDir: tmp(),
      dryRun: true,
      reviewed: [approval({ sha256: sha256Hex('gibt es nicht') })],
    });
    expect(res.stale).toHaveLength(1);
    expect(res.stale[0]).toContain('veraltet');
  });

  it('Zeile, die auch in einer Hersteller-Fassung steht, ist kein offener Treffer', async () => {
    const d: LocalData = structuredClone(data);
    d.repos['Vendor/Demo-1B']!.unshift({
      id: 'c2',
      date: '2025-05-01T00:00:00Z',
      files: {
        'tokenizer_config.json': JSON.stringify({ chat_template: CONV_T }),
      },
    });
    const res = await runUpdate({
      config,
      source: new LocalSource(d),
      outDir: tmp(),
      dryRun: true,
      reviewed: [],
    });
    expect(res.hits).toEqual([]);
  });

  it('showLine macht unsichtbare Zeichen sichtbar und kürzt', () => {
    expect(showLine('a​b‮c')).toBe('a\\u200bb\\u202ec');
    expect(showLine('x'.repeat(300))).toHaveLength(201);
  });

  it('CLI --dry-run mit lokaler Quelle schreibt den Prüfbericht und gibt Zeile und Text aus', () => {
    const dir = tmp();
    const write = (n: string, v: unknown) => {
      fs.writeFileSync(path.join(dir, n), JSON.stringify(v));
      return path.join(dir, n);
    };
    const out = path.join(dir, 'ref');
    const report = path.join(dir, 'reports', 'konvertierer-treffer.md');
    const stdout = execFileSync(
      'npx',
      [
        'tsx',
        'scripts/update-templates.ts',
        '--dry-run',
        `--local=${write('local.json', data)}`,
        `--config=${write('config.json', config)}`,
        `--reviewed=${write('reviewed.json', [])}`,
        `--out=${out}`,
        `--report=${report}`,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    expect(fs.existsSync(path.join(out, 'index.json'))).toBe(false);
    const md = fs.readFileSync(report, 'utf8');
    expect(md).toContain('cond-in-content');
    expect(md).toContain('Zeile 5');
    expect(stdout).toContain('Prüfbericht');
  }, 60_000);
});
