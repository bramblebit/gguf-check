/**
 * Gepufferter, sequentieller Leser über `Blob.slice()`.
 * Es wird nie die ganze Datei geladen, sondern nur Stücke ab der aktuellen Position.
 */

/** Minimale Blob-Schnittstelle (erlaubt Test-Doubles mit gefälschter Größe). */
export interface BlobLike {
  readonly size: number;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

export type GgufErrorCode =
  | 'truncated'
  | 'limit'
  | 'bad_value_type'
  | 'bad_tensor'
  | 'bad_alignment'
  | 'unsupported_version'
  | 'big_endian';

export class GgufError extends Error {
  constructor(
    readonly code: GgufErrorCode,
    message: string,
    readonly params: Record<string, string | number> = {},
  ) {
    super(message);
    this.name = 'GgufError';
  }
}

const CHUNK = 1 << 20;

export async function readRange(
  blob: BlobLike,
  start: number,
  end: number,
): Promise<Uint8Array> {
  const s = Math.max(0, Math.min(start, blob.size));
  const e = Math.max(s, Math.min(end, blob.size));
  if (e === s) return new Uint8Array(0);
  return new Uint8Array(await blob.slice(s, e).arrayBuffer());
}

export class BlobReader {
  pos = 0;
  /** Anzahl tatsächlich angeforderter Bytes (für Tests und Statistik). */
  bytesFetched = 0;
  private buf: Uint8Array = new Uint8Array(0);
  private view = new DataView(this.buf.buffer);
  private bufStart = 0;

  constructor(private readonly blob: BlobLike) {}

  get size(): number {
    return this.blob.size;
  }

  /** Stellt sicher, dass [pos, pos+n) im Puffer liegt. */
  async ensure(n: number): Promise<void> {
    if (this.pos + n > this.blob.size) {
      throw new GgufError(
        'truncated',
        `read beyond end of file at ${this.pos}`,
      );
    }
    const bufEnd = this.bufStart + this.buf.length;
    if (this.pos >= this.bufStart && this.pos + n <= bufEnd) return;
    const len = Math.min(Math.max(n, CHUNK), this.blob.size - this.pos);
    this.buf = await readRange(this.blob, this.pos, this.pos + len);
    this.bytesFetched += this.buf.length;
    this.view = new DataView(
      this.buf.buffer,
      this.buf.byteOffset,
      this.buf.byteLength,
    );
    this.bufStart = this.pos;
  }

  async u8(): Promise<number> {
    await this.ensure(1);
    const v = this.view.getUint8(this.pos - this.bufStart);
    this.pos += 1;
    return v;
  }
  async u32(): Promise<number> {
    await this.ensure(4);
    const v = this.view.getUint32(this.pos - this.bufStart, true);
    this.pos += 4;
    return v;
  }
  async u64(): Promise<bigint> {
    await this.ensure(8);
    const v = this.view.getBigUint64(this.pos - this.bufStart, true);
    this.pos += 8;
    return v;
  }
  async scalar(type: number): Promise<number | bigint | boolean> {
    switch (type) {
      case 0:
        return this.u8();
      case 1: {
        await this.ensure(1);
        const v = this.view.getInt8(this.pos - this.bufStart);
        this.pos += 1;
        return v;
      }
      case 2: {
        await this.ensure(2);
        const v = this.view.getUint16(this.pos - this.bufStart, true);
        this.pos += 2;
        return v;
      }
      case 3: {
        await this.ensure(2);
        const v = this.view.getInt16(this.pos - this.bufStart, true);
        this.pos += 2;
        return v;
      }
      case 4:
        return this.u32();
      case 5: {
        await this.ensure(4);
        const v = this.view.getInt32(this.pos - this.bufStart, true);
        this.pos += 4;
        return v;
      }
      case 6: {
        await this.ensure(4);
        const v = this.view.getFloat32(this.pos - this.bufStart, true);
        this.pos += 4;
        return v;
      }
      case 7:
        return (await this.u8()) !== 0;
      case 10:
        return this.u64();
      case 11: {
        await this.ensure(8);
        const v = this.view.getBigInt64(this.pos - this.bufStart, true);
        this.pos += 8;
        return v;
      }
      case 12: {
        await this.ensure(8);
        const v = this.view.getFloat64(this.pos - this.bufStart, true);
        this.pos += 8;
        return v;
      }
      default:
        throw new GgufError('bad_value_type', `unknown value type ${type}`, {
          type,
        });
    }
  }
  /** Liest `n` Bytes (Kopie). */
  async bytes(n: number): Promise<Uint8Array> {
    await this.ensure(n);
    const start = this.pos - this.bufStart;
    const out = this.buf.slice(start, start + n);
    this.pos += n;
    return out;
  }
  /** Überspringt `n` Bytes ohne Lesen. */
  skip(n: number): void {
    if (this.pos + n > this.blob.size)
      throw new GgufError(
        'truncated',
        `skip beyond end of file at ${this.pos}`,
      );
    this.pos += n;
  }
}
