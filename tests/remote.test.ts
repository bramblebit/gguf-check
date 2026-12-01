import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseHeader } from '../src/gguf/parser';
import { RangeBlob, RangeUnsupportedError } from '../src/gguf/remote';
import { analyzeFile } from '../src/analysis/analyze';
import { FIXTURES } from './helpers/fixtures';
import { reference } from './helpers/run';

/** Kleiner Server mit und ohne Range-Unterstützung; zählt die ausgelieferten Bytes. */
let server: http.Server;
let base = '';
let served = 0;
const data = FIXTURES['trailing-payload.gguf']!(); // ~4 MB, Kopf klein

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? '');
    if (req.url === '/norange' || !m) {
      res.writeHead(200).end(Buffer.from(data));
      return;
    }
    const s = Number(m[1]);
    const e = Math.min(Number(m[2]), data.length - 1);
    const part = data.subarray(s, e + 1);
    served += part.length;
    res
      .writeHead(206, {
        'content-range': `bytes ${s}-${e}/${data.length}`,
        'content-length': part.length,
      })
      .end(Buffer.from(part));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe('RangeBlob', () => {
  it('liest nur den Dateikopf, nicht die ganze Datei', async () => {
    served = 0;
    const blob = await RangeBlob.open(`${base}/f.gguf`);
    expect(blob.size).toBe(data.length);
    const h = await parseHeader(blob);
    expect(h.metadata.some((m) => m.key === 'tokenizer.chat_template')).toBe(
      true,
    );
    expect(served).toBeLessThan(data.length / 2);
  });

  it('führt alle Prüfungen außer B aus', async () => {
    const blob = await RangeBlob.open(`${base}/f.gguf`);
    const r = await analyzeFile('f.gguf', blob, reference, () => {}, {
      skipTrailing: true,
    });
    expect(r.checks.trailing).toBeUndefined();
    expect(r.checks.patterns).toBeDefined();
    expect(r.checks.reference?.level).toBe('none');
  });

  it('meldet fehlende Range-Unterstützung deutlich', async () => {
    await expect(RangeBlob.open(`${base}/norange`)).rejects.toBeInstanceOf(
      RangeUnsupportedError,
    );
  });
});
