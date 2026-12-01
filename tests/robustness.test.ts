import { describe, expect, it } from 'vitest';
import { analyzeFile } from '../src/analysis/analyze';
import {
  buildGguf,
  baseMeta,
  oneTensorPerType,
  str,
} from './helpers/gguf-builder';
import { blobOf, reference } from './helpers/run';
import type { BlobLike } from '../src/gguf/reader';

describe('Eingabe-Erkennung und Robustheit', () => {
  it('Version 1 und Big-Endian sind „nicht unterstützt“', async () => {
    const v1 = buildGguf({ version: 1, kv: [], tensors: [] });
    const r1 = await analyzeFile('a', blobOf(v1), reference);
    expect(r1.kind).toBe('unsupported');
    expect(r1.message?.code).toBe('file.unsupportedVersion');
    const be = buildGguf({ kv: [], tensors: [] });
    new DataView(be.buffer).setUint32(4, 3, false);
    const r2 = await analyzeFile('b', blobOf(be), reference);
    expect(r2.message?.code).toBe('file.bigEndian');
  });

  it('Version 2 wird akzeptiert; Dateiendung ist egal (Ollama-Blob)', async () => {
    const v2 = buildGguf({
      version: 2,
      kv: baseMeta('qwen3', 'x'),
      tensors: oneTensorPerType(),
    });
    const r = await analyzeFile(
      'sha256-' + 'a'.repeat(64),
      blobOf(v2),
      reference,
    );
    expect(r.kind).toBe('gguf');
    expect(r.info?.version).toBe(2);
  });

  it('unbekannter Werttyp und abgeschnittener Kopf ergeben Fehler statt Absturz', async () => {
    const good = buildGguf({ kv: [str('a', 'b')], tensors: [] });
    const badType = good.slice();
    // Werttyp-Feld des ersten Eintrags: 24 (Kopf) + 8 (Länge) + 1 (Schlüssel „a“)
    new DataView(badType.buffer).setUint32(24 + 8 + 1, 77, true);
    const r1 = await analyzeFile('x', blobOf(badType), reference);
    expect(r1.message?.code).toBe('file.error.bad_value_type');
    const r2 = await analyzeFile('y', blobOf(good.slice(0, 30)), reference);
    expect(r2.message?.code).toBe('file.error.truncated');
  });

  it('Stringlänge über das Dateiende hinaus wird erkannt', async () => {
    const good = buildGguf({ kv: [str('a', 'b')], tensors: [] });
    const bad = good.slice();
    new DataView(bad.buffer).setBigUint64(24, 1000n, true);
    const r = await analyzeFile('x', blobOf(bad), reference);
    expect(r.kind).toBe('error');
    expect(r.message?.code).toBe('file.error.truncated');
  });

  it('leere Datei: keine GGUF-Datei', async () => {
    const r = await analyzeFile('e', blobOf(new Uint8Array(0)), reference);
    expect(r.kind).toBe('not-gguf');
  });

  it('Look-alike-Schlüssel (Zero-Width, Großschreibung, Kyrillisch) sind rot', async () => {
    for (const key of [
      'tokenizer.chat_template​',
      'Tokenizer.Chat_Template',
      'tоkenizer.chat_template',
      'tokenizer.chat_template.tool\u0007use',
    ]) {
      const bytes = buildGguf({ kv: [str(key, 'hello')], tensors: [] });
      const r = await analyzeFile('k', blobOf(bytes), reference);
      expect(r.checks.keys?.level, key).toBe('suspicious');
    }
  });

  it('benannte Template-Varianten sind sauber, werden aber geprüft', async () => {
    const bytes = buildGguf({
      kv: [
        str('tokenizer.chat_template', 'a'),
        str('tokenizer.chat_template.tool_use', 'powershell -c x'),
      ],
      tensors: [],
    });
    const r = await analyzeFile('k', blobOf(bytes), reference);
    expect(r.checks.keys?.level).toBe('none');
    expect(r.templates).toHaveLength(2);
    expect(r.checks.patterns?.level).toBe('suspicious');
  });
});

describe('Große Dateien', () => {
  it('30-GB-Datei wird geprüft, ohne mehr als Kopf und Ende zu lesen', async () => {
    const head = buildGguf({
      kv: baseMeta('qwen3', 'Big', [str('tokenizer.chat_template', '{{ x }}')]),
      tensors: [{ name: 'big', dims: [1n << 20n, 1n << 12n], type: 1 }],
      skipData: true,
    });
    const SIZE = 30 * 1000 ** 3;
    let bytesRead = 0;
    const fake: BlobLike = {
      size: SIZE,
      slice(start = 0, end = SIZE) {
        return {
          arrayBuffer: async () => {
            const n = end - start;
            bytesRead += n;
            const out = new Uint8Array(n);
            if (start < head.length)
              out.set(head.subarray(start, Math.min(end, head.length)), 0);
            return out.buffer;
          },
        };
      },
    };
    // Tensor: 2^32 Elemente F16 = 8 GiB; Datei ist größer → Überhang wird gemeldet, ohne ihn zu lesen.
    const r = await analyzeFile('big.gguf', fake, reference);
    expect(r.kind).toBe('gguf');
    expect(r.checks.trailing?.level).toBe('suspicious');
    expect(bytesRead).toBeLessThan(4 << 20);
  });
});
