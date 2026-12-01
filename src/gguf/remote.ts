/**
 * Liest nur den Dateikopf einer entfernten GGUF-Datei per HTTP-Range-Request.
 * Wird NUR von `npm run update-templates` und `npm run test:real` benutzt (Node), nie von der Seite.
 * Dieselbe `parseHeader`-Logik wie im Browser: `RangeBlob` täuscht eine `BlobLike` vor.
 */
import type { BlobLike } from './reader';

export class RangeUnsupportedError extends Error {
  constructor(url: string) {
    super(`Server unterstützt keine Range-Requests: ${url}`);
    this.name = 'RangeUnsupportedError';
  }
}

export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string> },
) => Promise<Response>;

/** Erste Anforderung und Wachstum: schrittweise größere Bereiche, bis der Kopf vollständig ist. */
const FIRST = 1 << 20;
const MAX_STEP = 32 << 20;
/** Obergrenze für den insgesamt gelesenen Dateikopf (Schutz vor endlosem Lesen). */
const MAX_TOTAL = 256 << 20;

export class RangeBlob implements BlobLike {
  bytesFetched = 0;
  requests = 0;
  private buf: Uint8Array = new Uint8Array(0);
  private step = FIRST;

  private constructor(
    readonly url: string,
    readonly size: number,
    private readonly fetchFn: FetchLike,
    first: Uint8Array,
  ) {
    this.buf = first;
    this.bytesFetched = first.length;
    this.requests = 1;
  }

  /** Liest die ersten Bytes, prüft Range-Unterstützung und ermittelt die Gesamtgröße. */
  static async open(
    url: string,
    fetchFn: FetchLike = (u, i) => fetch(u, i),
  ): Promise<RangeBlob> {
    const res = await fetchFn(url, {
      headers: { Range: `bytes=0-${FIRST - 1}` },
    });
    if (res.status !== 206) {
      await res.body?.cancel().catch(() => undefined);
      if (res.status === 200) throw new RangeUnsupportedError(url);
      throw new Error(`HTTP ${res.status} für ${url}`);
    }
    const m = /\/(\d+)\s*$/.exec(res.headers.get('content-range') ?? '');
    if (!m) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`Dateigröße im Content-Range-Header fehlt: ${url}`);
    }
    const first = new Uint8Array(await res.arrayBuffer());
    return new RangeBlob(url, Number(m[1]), fetchFn, first);
  }

  private async grow(until: number): Promise<void> {
    while (this.buf.length < until) {
      const from = this.buf.length;
      const to = Math.min(
        this.size,
        MAX_TOTAL,
        Math.max(until, from + this.step),
      );
      const res = await this.fetchFn(this.url, {
        headers: { Range: `bytes=${from}-${to - 1}` },
      });
      if (res.status !== 206) {
        await res.body?.cancel().catch(() => undefined);
        throw new RangeUnsupportedError(this.url);
      }
      const part = new Uint8Array(await res.arrayBuffer());
      if (part.length === 0) throw new Error('leere Range-Antwort');
      const next = new Uint8Array(from + part.length);
      next.set(this.buf);
      next.set(part, from);
      this.buf = next;
      this.bytesFetched += part.length;
      this.requests++;
      this.step = Math.min(this.step * 2, MAX_STEP);
    }
  }

  slice(start = 0, end = this.size): { arrayBuffer(): Promise<ArrayBuffer> } {
    return {
      arrayBuffer: async () => {
        const e = Math.min(end, this.size);
        // Nie die ganze Datei: nur der Kopf bis MAX_TOTAL ist lesbar.
        if (e > MAX_TOTAL) throw new Error('Dateikopf größer als erlaubt');
        await this.grow(e);
        const out = this.buf.slice(start, e);
        return out.buffer.slice(
          out.byteOffset,
          out.byteOffset + out.byteLength,
        ) as ArrayBuffer;
      },
    };
  }
}
