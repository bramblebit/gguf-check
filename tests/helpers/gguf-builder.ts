import { GGML_TYPES, tensorByteSize } from '../../src/gguf/ggml-types';

export type KvValue =
  | { type: 'string'; value: string }
  | { type: 'u32'; value: number }
  | { type: 'u64'; value: bigint }
  | { type: 'bool'; value: boolean }
  | { type: 'f32'; value: number }
  | { type: 'array-string'; value: string[] }
  | { type: 'array-u32'; value: number[] };

export interface Kv {
  /** String oder Rohbytes (für ungültige Schlüssel) */
  key: string | Uint8Array;
  v: KvValue;
}

export interface TensorSpec {
  name: string;
  dims: bigint[];
  type: number;
}

export interface BuildOptions {
  version?: number;
  kv: Kv[];
  tensors: TensorSpec[];
  alignment?: number;
  /** Bytes, die hinter den Datenbereich angehängt werden */
  trailing?: Uint8Array;
  /** Datei nach dieser Byteanzahl abschneiden */
  truncateAt?: number;
  /** Zusätzliche Bytes hinter den letzten Tensor, aber innerhalb der Ausrichtung (Padding) */
  padding?: number;
  /** Größe des Datenbereichs überschreiben (nur Offsets setzen, Daten nicht schreiben) */
  skipData?: boolean;
}

class Out {
  chunks: Uint8Array[] = [];
  length = 0;
  push(b: Uint8Array) {
    this.chunks.push(b);
    this.length += b.length;
  }
  u32(n: number) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, n, true);
    this.push(b);
  }
  u64(n: bigint) {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigUint64(0, n, true);
    this.push(b);
  }
  str(s: string | Uint8Array) {
    const b = typeof s === 'string' ? new TextEncoder().encode(s) : s;
    this.u64(BigInt(b.length));
    this.push(b);
  }
  done(): Uint8Array {
    const out = new Uint8Array(this.length);
    let o = 0;
    for (const c of this.chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }
}

function writeValue(o: Out, v: KvValue) {
  switch (v.type) {
    case 'string':
      o.u32(8);
      o.str(v.value);
      break;
    case 'u32':
      o.u32(4);
      o.u32(v.value);
      break;
    case 'u64':
      o.u32(10);
      o.u64(v.value);
      break;
    case 'bool':
      o.u32(7);
      o.push(new Uint8Array([v.value ? 1 : 0]));
      break;
    case 'f32': {
      o.u32(6);
      const b = new Uint8Array(4);
      new DataView(b.buffer).setFloat32(0, v.value, true);
      o.push(b);
      break;
    }
    case 'array-string':
      o.u32(9);
      o.u32(8);
      o.u64(BigInt(v.value.length));
      for (const s of v.value) o.str(s);
      break;
    case 'array-u32':
      o.u32(9);
      o.u32(4);
      o.u64(BigInt(v.value.length));
      for (const n of v.value) o.u32(n);
      break;
  }
}

export function buildGguf(opt: BuildOptions): Uint8Array {
  const alignment = opt.alignment ?? 32;
  const o = new Out();
  o.push(new TextEncoder().encode('GGUF'));
  o.u32(opt.version ?? 3);
  o.u64(BigInt(opt.tensors.length));
  o.u64(BigInt(opt.kv.length));
  for (const kv of opt.kv) {
    o.str(kv.key);
    writeValue(o, kv.v);
  }
  let offset = 0n;
  const al = BigInt(alignment);
  for (const t of opt.tensors) {
    o.str(t.name);
    o.u32(t.dims.length);
    for (const d of t.dims) o.u64(d);
    o.u32(t.type);
    o.u64(offset);
    const size = tensorByteSize(t.type, t.dims) ?? 0n;
    offset += ((size + al - 1n) / al) * al;
  }
  const headerEnd = o.length;
  const pad = (alignment - (headerEnd % alignment)) % alignment;
  o.push(new Uint8Array(pad));
  if (!opt.skipData) {
    // letzten Tensor nicht auf Ausrichtung auffüllen: Ende = Beginn + max(offset+size)
    let end = 0n;
    let off = 0n;
    for (const t of opt.tensors) {
      const size = tensorByteSize(t.type, t.dims) ?? 0n;
      if (off + size > end) end = off + size;
      off += ((size + al - 1n) / al) * al;
    }
    o.push(new Uint8Array(Number(end)));
  }
  if (opt.padding) o.push(new Uint8Array(opt.padding));
  if (opt.trailing) o.push(opt.trailing);
  const bytes = o.done();
  return opt.truncateAt !== undefined ? bytes.slice(0, opt.truncateAt) : bytes;
}

/** Ein Tensor je bekanntem ggml-Typ, jeweils genau ein Block groß. */
export function oneTensorPerType(): TensorSpec[] {
  return GGML_TYPES.map((t) => ({
    name: `blk.0.${t.name.toLowerCase()}.weight`,
    dims: [BigInt(t.blockSize), 2n],
    type: t.id,
  }));
}

export function str(key: string, value: string): Kv {
  return { key, v: { type: 'string', value } };
}

export function baseMeta(arch: string, name: string, extra: Kv[] = []): Kv[] {
  return [
    str('general.architecture', arch),
    str('general.name', name),
    ...extra,
  ];
}
