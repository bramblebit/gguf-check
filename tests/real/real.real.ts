/**
 * Echte Dateien aus offiziellen Quellen – NUR der Dateikopf wird per Range-Request gelesen.
 * Braucht Internet: `npm run test:real`. Läuft nicht in `npm test`, aber im GitHub-Workflow.
 * Unterstützt ein Server keine Range-Requests, wird der Fall mit deutlichem Hinweis übersprungen.
 */
import { describe, expect, it, type TestContext } from 'vitest';
import { analyzeFile, type FileResult } from '../../src/analysis/analyze';
import { RangeBlob, RangeUnsupportedError } from '../../src/gguf/remote';
import { rangeFetch, http, HfSource } from '../../scripts/lib/hf';
import { scanTemplate } from '../../src/analysis/patterns';
import { reference } from '../helpers/run';

interface Case {
  title: string;
  repo: string;
  /** Dateiname oder Auswahl aus der Dateiliste. */
  file: string | ((files: string[]) => string | undefined);
}

const hf = new HfSource(null);

/** Testliste. lmstudio-community: je eine Qwen-3- und eine Gemma-3-Datei. */
const CASES: Case[] = [
  {
    title: 'ggml-org Qwen3-0.6B Q4_0',
    repo: 'ggml-org/Qwen3-0.6B-GGUF',
    file: 'Qwen3-0.6B-Q4_0.gguf',
  },
  {
    title: 'ggml-org gemma-3-270m-it Q8_0',
    repo: 'ggml-org/gemma-3-270m-it-GGUF',
    file: (f) => f.find((n) => /Q8_0\.gguf$/i.test(n)),
  },
  {
    title: 'unsloth Qwen3-0.6B (kleinste Datei)',
    repo: 'unsloth/Qwen3-0.6B-GGUF',
    file: (f) => f.find((n) => /Q4_K_M\.gguf$/i.test(n)) ?? f[0],
  },
  {
    title: 'lmstudio-community Qwen3-0.6B',
    repo: 'lmstudio-community/Qwen3-0.6B-GGUF',
    file: (f) => f.find((n) => /Q4_K_M\.gguf$/i.test(n)) ?? f[0],
  },
  {
    title: 'lmstudio-community gemma-3-270m-it',
    repo: 'lmstudio-community/gemma-3-270m-it-GGUF',
    file: (f) => f.find((n) => /Q4_K_M\.gguf$/i.test(n)) ?? f[0],
  },
];

function skipRange(ctx: TestContext, e: unknown): never {
  if (e instanceof RangeUnsupportedError) {
    console.warn(
      `\n⚠⚠ ÜBERSPRUNGEN: ${e.message} – dieser Fall gilt NICHT als bestanden.\n`,
    );
    ctx.skip(e.message);
  }
  throw e;
}

async function check(
  url: string,
  name: string,
  ctx: TestContext,
): Promise<FileResult> {
  try {
    const blob = await RangeBlob.open(url, rangeFetch);
    const r = await analyzeFile(name, blob, reference, () => {}, {
      skipTrailing: true,
    });
    // Nur Kopf gelesen: deutlich weniger als die Datei
    expect(blob.bytesFetched).toBeLessThan(blob.size);
    return r;
  } catch (e) {
    return skipRange(ctx, e);
  }
}

function expectClean(r: FileResult): void {
  expect(r.level).toBe('none');
  for (const c of Object.values(r.checks))
    expect(['review', 'suspicious']).not.toContain(c?.level);
  for (const t of r.templates) expect(t.level).toBe('none');
}

describe('echte Dateien offizieller Quellen (nur Dateikopf)', () => {
  for (const c of CASES) {
    it(c.title, async (ctx) => {
      const files = ((await hf.listFiles(c.repo)) ?? [])
        .map((f) => f.path)
        .filter((p) => /\.gguf$/i.test(p) && !/mmproj/i.test(p))
        .sort();
      const file = typeof c.file === 'string' ? c.file : c.file(files);
      expect(file, `keine passende Datei in ${c.repo}`).toBeTruthy();
      const r = await check(
        `https://huggingface.co/${c.repo}/resolve/main/${encodeURI(file as string)}`,
        file as string,
        ctx,
      );
      expectClean(r);
      expect(r.info?.family, 'Familie erkannt').toBeTruthy();
      expect([
        'check.reference.match',
        'check.reference.matchConverter',
      ]).toContain(r.checks.reference?.code);
    });
  }

  it('Ollama-Bibliothek qwen3:0.6b (GGUF-Blob und Template-Blob)', async (ctx) => {
    const base = 'https://registry.ollama.ai/v2/library/qwen3';
    const res = await http(`${base}/manifests/0.6b`, {
      headers: {
        Accept: 'application/vnd.docker.distribution.manifest.v2+json',
      },
    });
    expect(res.ok).toBe(true);
    const m = (await res.json()) as {
      layers: { mediaType: string; digest: string }[];
    };
    const model = m.layers.find(
      (l) => l.mediaType === 'application/vnd.ollama.image.model',
    );
    const tpl = m.layers.find(
      (l) => l.mediaType === 'application/vnd.ollama.image.template',
    );
    expect(model && tpl).toBeTruthy();
    const r = await check(`${base}/blobs/${model!.digest}`, model!.digest, ctx);
    expectClean(r);
    // Go-Template-Blob: Musterprüfung ohne roten Treffer
    const text = await (await http(`${base}/blobs/${tpl!.digest}`)).text();
    expect(scanTemplate(text).filter((f) => f.level === 'suspicious')).toEqual(
      [],
    );
  });
});
