import { describe, expect, it } from 'vitest';
import { analyzeFile } from '../src/analysis/analyze';
import { structureOf } from '../src/jinja/lexer';
import { buildModelfile } from '../src/analysis/export';
import { MAX_FINDINGS_PER_RULE, scanTemplate } from '../src/analysis/patterns';
import {
  baseMeta,
  buildGguf,
  oneTensorPerType,
  str,
} from './helpers/gguf-builder';
import { blobOf, reference } from './helpers/run';

describe('Härtung gegen präparierte Templates', () => {
  it('30-MB-Base64-Block bringt die Musterprüfung nicht zum Absturz', () => {
    const f = scanTemplate('a'.repeat(30_000_000));
    expect(f.length).toBeGreaterThan(0);
  });

  it('30-MB-Template wird in unter 2 s zerlegt und geprüft', () => {
    const big = "{{ 'x' }}a{# c #}{% if y %}{ b } ".repeat(1_200_000);
    expect(big.length).toBeGreaterThan(30_000_000);
    const t0 = performance.now();
    const toks = structureOf(big);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(toks.unknownAt).toBeNull();
    const t1 = performance.now();
    scanTemplate(big);
    expect(performance.now() - t1).toBeLessThan(20_000);
    const t2 = performance.now();
    expect(structureOf('{{ '.repeat(10_000_000)).unknownAt).toBe(0);
    expect(performance.now() - t2).toBeLessThan(2000);
  });

  it('Treffer je Regel sind begrenzt', () => {
    const f = scanTemplate('iex '.repeat(50_000));
    expect(f.length).toBeLessThanOrEqual(MAX_FINDINGS_PER_RULE * 3);
  });

  it('Prüfung B bleibt erhalten, auch wenn das Template riesig ist', async () => {
    const bytes = buildGguf({
      kv: baseMeta('qwen3', 'x', [
        str('tokenizer.chat_template', 'a'.repeat(5_000_000)),
      ]),
      tensors: oneTensorPerType(),
      trailing: new Uint8Array([77, 90, 1, 2, 3]),
    });
    const r = await analyzeFile('x.gguf', blobOf(bytes), reference);
    expect(r.checks.trailing?.level).toBe('suspicious');
    expect(r.checks.patterns?.level).not.toBe('none');
  });

  it('Template-Schlüssel mit Nicht-String-Wert ist rot', async () => {
    const bytes = buildGguf({
      kv: [{ key: 'tokenizer.chat_template', v: { type: 'u32', value: 5 } }],
      tensors: [],
    });
    const r = await analyzeFile('x.gguf', blobOf(bytes), reference);
    expect(r.checks.keys?.level).toBe('suspicious');
  });

  it('zwei verschiedene ungültige Schlüssel gelten nicht als Dublette', async () => {
    const bytes = buildGguf({
      kv: [
        { key: new Uint8Array([0xff, 0x61]), v: { type: 'u32', value: 1 } },
        { key: new Uint8Array([0xfe, 0x61]), v: { type: 'u32', value: 1 } },
      ],
      tensors: [],
    });
    const r = await analyzeFile('x.gguf', blobOf(bytes), reference);
    expect(
      r.checks.keys?.details.every((d) => d.code !== 'check.keys.duplicate'),
    ).toBe(true);
    expect(r.checks.keys?.level).toBe('suspicious');
  });

  it('nicht prüfbare Dateien tragen nie „No known patterns“', async () => {
    const r = await analyzeFile(
      'b.bin',
      blobOf(new Uint8Array([1, 2, 0, 3])),
      reference,
    );
    expect(r.level).toBe('error');
  });

  it('Modelfile: Dateiname mit Leerzeichen/Zeilenumbruch ergibt Platzhalter', () => {
    const fam = reference.families.find((f) => f.id === 'qwen3');
    if (!fam) throw new Error('qwen3 fehlt');
    expect(buildModelfile(fam, fam.variants[0]!, 'my model.gguf')).toContain(
      'FROM ./model.gguf',
    );
    expect(
      buildModelfile(fam, fam.variants[0]!, 'a\nSYSTEM x.gguf'),
    ).not.toMatch(/^SYSTEM/m);
    expect(
      buildModelfile(fam, fam.variants[0]!, 'ok-name_1.Q4_K_M.gguf'),
    ).toContain('FROM ./ok-name_1.Q4_K_M.gguf');
  });
});
