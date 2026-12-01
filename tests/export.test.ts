import { describe, expect, it } from 'vitest';
import { analyzeFixture } from './helpers/run';
import { QWEN3_TEMPLATE } from './helpers/fixtures';
import {
  buildModelfile,
  exportPlan,
  jinjaFilename,
} from '../src/analysis/export';
import { reference } from './helpers/run';

describe('Export', () => {
  it('Modelfile für clean.gguf: FROM, TEMPLATE, stop-Parameter', async () => {
    const r = await analyzeFixture('clean.gguf');
    const m = r.exports?.modelfile;
    expect(m?.filename).toBe('Modelfile');
    const lines = m?.content.split('\n') ?? [];
    expect(lines[0]).toMatch(
      /^# Template: Qwen 3 – .+, source: [\w.-]+\/[\w.-]+@[0-9a-f]+$/,
    );
    expect(lines[1]).toBe('FROM ./clean.gguf');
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
    expect(r.exports?.jinja.filename).toMatch(
      /^qwen3-[a-z0-9]+(-[a-z0-9]+)*\.jinja$/,
    );
    expect(r.exports?.jinja.filename).not.toMatch(/[0-9a-f]{12}/);
  });

  it('Ollama-Blob-Dateiname ergibt Platzhalter', () => {
    const fam = reference.families[0]!;
    const out = buildModelfile(
      fam,
      fam.variants[0]!,
      'sha256-' + 'a'.repeat(64),
    );
    expect(out).toContain('FROM ./model.gguf');
  });

  it('ohne Ollama-Template kein Modelfile', () => {
    const fam = { ...reference.families[0]!, ollama: null };
    expect(buildModelfile(fam, fam.variants[0]!, 'x.gguf')).toBeNull();
  });
});

describe('Dateinamen des .jinja-Exports', () => {
  const family = {
    id: 'qwen3',
    name: 'Qwen 3',
    match: { architectures: [], hints: [] },
    ollama: null,
    variants: [
      {
        id: 'a',
        label: 'Qwen 3 – original release (2025-04)',
        sources: [],
        sha256: 'aaaaaaaaaaaa',
        template: 'x',
      },
      {
        id: 'b',
        label: 'Qwen 3 – original release (2025-04)',
        sources: [],
        sha256: 'bbbbbbbbbbbb',
        template: 'y',
      },
      {
        id: 'c',
        label: 'Qwen 3 – revision 2026-07-17 via unsloth',
        sources: [],
        sha256: 'cccccccccccc',
        template: 'z',
      },
    ],
  };
  it('Schema <familie>-<etikett>.jinja', () => {
    expect(jinjaFilename(family, family.variants[2]!)).toBe(
      'qwen3-revision-2026-07-17-via-unsloth.jinja',
    );
  });
  it('gleiches Etikett, anderer Inhalt: unterschiedliche Namen mit SHA-Kürzel', () => {
    const a = jinjaFilename(family, family.variants[0]!);
    const b = jinjaFilename(family, family.variants[1]!);
    expect(a).not.toBe(b);
    expect(a).toBe('qwen3-original-release-2025-04-aaaaaa.jinja');
    expect(b).toBe('qwen3-original-release-2025-04-bbbbbb.jinja');
  });
});

describe('Warnkasten statt Export (Spec A)', () => {
  it.each(['trailing-payload.gguf', 'duplicate-key.gguf', 'nul-alias.gguf'])(
    '%s: Plan „warn“',
    async (f) => {
      expect(exportPlan(await analyzeFixture(f))).toBe('warn');
    },
  );
  it('powershell-template.gguf: Export mit gelbem Hinweis', async () => {
    const r = await analyzeFixture('powershell-template.gguf');
    expect(r.checks.trailing?.level).not.toBe('suspicious');
    expect(r.checks.keys?.level).not.toBe('suspicious');
    expect(r.checks.patterns?.level).toBe('suspicious');
    expect(r.exports).toBeDefined();
    expect(exportPlan(r)).toBe('export-suspicious');
  });
  it('clean.gguf: Export unverändert', async () => {
    expect(exportPlan(await analyzeFixture('clean.gguf'))).toBe('export');
  });
});
