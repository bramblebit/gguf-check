import { describe, expect, it } from 'vitest';
import { analyzeFixture } from './helpers/run';
import { QWEN3_TEMPLATE } from './helpers/fixtures';
import { buildModelfile } from '../src/analysis/export';
import { reference } from './helpers/run';

describe('Export', () => {
  it('Modelfile für clean.gguf: FROM, TEMPLATE, stop-Parameter', async () => {
    const r = await analyzeFixture('clean.gguf');
    const m = r.exports?.modelfile;
    expect(m?.filename).toBe('Modelfile');
    const lines = m?.content.split('\n') ?? [];
    expect(lines[0]).toBe('FROM ./clean.gguf');
    const qwen = reference.families.find((f) => f.id === 'qwen3');
    expect(m?.content).toContain(`TEMPLATE """${qwen?.ollama?.template}"""`);
    expect(m?.content).toMatch(/^PARAMETER stop "<\|im_start\|>"$/m);
    // Aufbau: genau ein FROM, ein TEMPLATE-Block mit geschlossenen Anführungszeichen
    expect(m?.content.match(/^FROM /gm)).toHaveLength(1);
    expect((m?.content.match(/"""/g) ?? []).length).toBe(2);
  });

  it('.jinja-Export ist byte-gleich mit dem Referenz-Template', async () => {
    const r = await analyzeFixture('clean.gguf');
    expect(r.exports?.jinja.content).toBe(QWEN3_TEMPLATE());
    expect(r.exports?.jinja.filename.endsWith('.jinja')).toBe(true);
  });

  it('Ollama-Blob-Dateiname ergibt Platzhalter', () => {
    const fam = reference.families[0]!;
    const out = buildModelfile(fam, 'sha256-' + 'a'.repeat(64));
    expect(out).toContain('FROM ./model.gguf');
  });

  it('ohne Ollama-Template kein Modelfile', () => {
    const fam = { ...reference.families[0]!, ollama: null };
    expect(buildModelfile(fam, 'x.gguf')).toBeNull();
  });
});
