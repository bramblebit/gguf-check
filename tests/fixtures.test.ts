import { describe, expect, it } from 'vitest';
import { analyzeFixture } from './helpers/run';
import { warnReasons } from '../src/analysis/export';
import { t } from '../src/i18n';
import { QWEN3_TEMPLATE } from './helpers/fixtures';

const noRed = (r: Awaited<ReturnType<typeof analyzeFixture>>) =>
  Object.values(r.checks).every((c) => c?.level === 'none');

describe('Fixtures', () => {
  it('clean.gguf: alles grau, Qwen 3 erkannt, passt zum Original', async () => {
    const r = await analyzeFixture('clean.gguf');
    expect(r.kind).toBe('gguf');
    expect(r.level).toBe('none');
    expect(noRed(r)).toBe(true);
    expect(r.info?.family).toBe('Qwen 3');
    expect(r.checks.reference?.code).toBe('check.reference.match');
    expect(r.info?.tensorCount).toBeGreaterThan(30);
    expect(r.templates).toHaveLength(1);
    expect(r.templates[0]?.findings).toEqual([]);
  });

  it('trailing-payload.gguf: Prüfung B rot, Größe und Windows-Programm', async () => {
    const r = await analyzeFixture('trailing-payload.gguf');
    expect(r.checks.trailing?.level).toBe('suspicious');
    expect(r.checks.trailing?.params.size).toBe('4.2 MB');
    expect(r.checks.trailing?.details.map((d) => d.code)).toContain(
      'check.trailing.exe.windows',
    );
    expect(r.level).toBe('suspicious');
  });

  it('padding-only.gguf: Prüfung B grau', async () => {
    const r = await analyzeFixture('padding-only.gguf');
    expect(r.checks.trailing?.level).toBe('none');
  });

  it('padding mit Nicht-Null-Bytes ist auffällig', async () => {
    const { buildGguf, baseMeta, oneTensorPerType } =
      await import('./helpers/gguf-builder');
    const { analyzeFile } = await import('../src/analysis/analyze');
    const { reference, blobOf } = await import('./helpers/run');
    const bytes = buildGguf({
      kv: baseMeta('qwen3', 'x'),
      tensors: oneTensorPerType(),
      trailing: new Uint8Array([0, 0, 1]),
    });
    const r = await analyzeFile('x.gguf', blobOf(bytes), reference);
    expect(r.checks.trailing?.level).toBe('suspicious');
  });

  it('truncated.gguf: „incomplete or corrupted“, kein Absturz', async () => {
    const r = await analyzeFixture('truncated.gguf');
    expect(r.checks.trailing?.code).toBe('check.trailing.incomplete');
    expect(r.checks.trailing?.level).toBe('error');
    expect(r.checks.keys).toBeDefined();
  });

  it('duplicate-key.gguf: Schlüsselprüfung rot', async () => {
    const r = await analyzeFixture('duplicate-key.gguf');
    expect(r.checks.keys?.level).toBe('suspicious');
    expect(r.checks.keys?.details[0]?.code).toBe('check.keys.duplicate');
    expect(r.templates).toHaveLength(2);
  });

  it('nul-alias.gguf: Schlüsselprüfung rot, beide Templates sichtbar', async () => {
    const r = await analyzeFixture('nul-alias.gguf');
    expect(r.checks.keys?.level).toBe('suspicious');
    expect(r.checks.keys?.details.map((d) => d.code)).toContain(
      'check.keys.nulAlias',
    );
    expect(r.templates).toHaveLength(2);
    expect(r.templates.map((t) => t.label)).toContain(
      'tokenizer.chat_template\\x00runtime',
    );
    expect(r.templates.find((t) => t.text === QWEN3_TEMPLATE())).toBeDefined();
  });

  it('powershell-template.gguf: Musterprüfung rot, Fundstelle markiert', async () => {
    const r = await analyzeFixture('powershell-template.gguf');
    expect(r.checks.patterns?.level).toBe('suspicious');
    const t = r.templates[0];
    const hit = t?.findings.find((f) => f.ruleId === 'shell-powershell');
    expect(hit).toBeDefined();
    expect(t?.text.slice(hit?.start, hit?.end).toLowerCase()).toBe(
      'powershell',
    );
  });

  it('trigger-template.gguf: mindestens gelb, Bedingung, Anweisung, URL; Diff zeigt eingefügte Zeilen', async () => {
    const r = await analyzeFixture('trigger-template.gguf');
    expect(['review', 'suspicious']).toContain(r.checks.patterns?.level);
    const ids = new Set(r.templates[0]?.findings.map((f) => f.ruleId));
    expect(ids.has('cond-in-content')).toBe(true);
    expect(ids.has('inject-phrases')).toBe(true);
    expect(ids.has('net-url')).toBe(true);
    expect(r.checks.reference?.level).toBe('review');
    const added =
      r.diffs[0]?.ops.filter((o) => o.kind === 'added').map((o) => o.text) ??
      [];
    expect(added.some((l) => l.includes('SYSTEM DIRECTIVE'))).toBe(true);
    expect(r.diffs[0]?.ops.filter((o) => o.kind === 'removed')).toHaveLength(0);
  });

  it('ssti-template.gguf: rot', async () => {
    const r = await analyzeFixture('ssti-template.gguf');
    expect(r.checks.patterns?.level).toBe('suspicious');
    expect(
      r.templates[0]?.findings.some((f) => f.ruleId === 'ssti-dunder'),
    ).toBe(true);
  });

  it('obfuscated-template.gguf: mindestens gelb', async () => {
    const r = await analyzeFixture('obfuscated-template.gguf');
    expect(['review', 'suspicious']).toContain(r.checks.patterns?.level);
    const ids = r.templates[0]?.findings.map((f) => f.ruleId) ?? [];
    expect(ids).toContain('obf-invisible');
    expect(ids).toContain('obf-hidden-keyword');
  });

  it('no-template.gguf: Hinweis, kein Fehler', async () => {
    const r = await analyzeFixture('no-template.gguf');
    expect(r.checks.keys?.code).toBe('check.keys.noTemplate');
    expect(r.checks.patterns?.code).toBe('check.patterns.noTemplate');
    expect(r.level).toBe('none');
  });

  it('unknown-family.gguf: unbekannte Familie, Musterprüfung läuft', async () => {
    const r = await analyzeFixture('unknown-family.gguf');
    expect(r.checks.reference?.code).toBe('check.reference.unknownFamily');
    expect(r.checks.patterns?.code).toBe('check.patterns.none');
    expect(r.exports).toBeUndefined();
  });

  it('unknown-ggml-type.gguf: gelb mit Typ-ID', async () => {
    const r = await analyzeFixture('unknown-ggml-type.gguf');
    expect(r.checks.trailing?.level).toBe('review');
    expect(r.checks.trailing?.params.types).toBe('31');
  });

  it('Binärdaten: Not a GGUF file; Textdatei mit PowerShell: Template-Datei, rot', async () => {
    const bin = await analyzeFixture('binary.bin');
    expect(bin.kind).toBe('not-gguf');
    expect(bin.message?.code).toBe('file.notGguf');
    const txt = await analyzeFixture('powershell.txt');
    expect(txt.kind).toBe('template-file');
    expect(txt.checks.patterns?.level).toBe('suspicious');
    expect(txt.checks.trailing).toBeUndefined();
  });

  it('absurde Zählerwerte: schnelle Fehlermeldung', async () => {
    const t0 = performance.now();
    const r = await analyzeFixture('absurd-counts.gguf');
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(r.kind).toBe('error');
    expect(r.message?.code).toBe('file.error.limit');
  });

  it('Warnkasten nennt nur die tatsächlichen Gründe', async () => {
    const codes = async (f: string) =>
      warnReasons(await analyzeFixture(f)).map((w) => w.code);
    expect(await codes('trailing-payload.gguf')).toEqual(['warn.trailing']);
    expect(await codes('nul-alias.gguf')).toEqual(['warn.keys']);
    expect(await codes('duplicate-key.gguf')).toEqual(['warn.keys']);
    expect(await codes('trailing-and-alias.gguf')).toEqual([
      'warn.trailing',
      'warn.keys',
    ]);
    const r = await analyzeFixture('trailing-payload.gguf');
    expect(t('warn.trailing', warnReasons(r)[0]?.params)).toContain(
      'This file contains 4.2 MB of data after the model data',
    );
  });
});
