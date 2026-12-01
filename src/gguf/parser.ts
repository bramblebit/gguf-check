import { BlobReader, GgufError, readRange, type BlobLike } from './reader';

/** Obergrenzen, damit präparierte Dateien den Browser nicht lahmlegen. */
export const LIMITS = {
  maxKvCount: 100_000,
  maxTensorCount: 200_000,
  maxKeyBytes: 1 << 16,
  maxStringBytes: 32 << 20,
  maxArrayLength: 1 << 28,
  maxDims: 8,
  maxHeaderBytes: 1 << 27,
  maxArrayDepth: 1,
};

export const GGUF_TYPE = {
  UINT8: 0,
  INT8: 1,
  UINT16: 2,
  INT16: 3,
  UINT32: 4,
  INT32: 5,
  FLOAT32: 6,
  BOOL: 7,
  STRING: 8,
  ARRAY: 9,
  UINT64: 10,
  INT64: 11,
  FLOAT64: 12,
} as const;

const FIXED_SIZE: Record<number, number> = {
  0: 1,
  1: 1,
  2: 2,
  3: 2,
  4: 4,
  5: 4,
  6: 4,
  7: 1,
  10: 8,
  11: 8,
  12: 8,
};

export interface MetaEntry {
  /** Schlüssel, UTF-8 dekodiert (ungültige Bytes → U+FFFD). */
  key: string;
  /** Schlüssel als Rohbytes, exakt wie in der Datei. */
  keyBytes: Uint8Array;
  /** Schlüssel war gültiges UTF-8. */
  keyValidUtf8: boolean;
  valueType: number;
  /** Skalar oder String; bei Arrays `undefined`. */
  value?: string | number | bigint | boolean;
  /** Bei Arrays: Elementtyp und Länge. */
  arrayType?: number;
  arrayLength?: number;
  /** Strings, die nicht gültiges UTF-8 waren. */
  valueValidUtf8?: boolean;
}

export interface TensorInfo {
  name: string;
  dims: bigint[];
  type: number;
  /** Offset relativ zum Beginn des Datenbereichs. */
  offset: bigint;
}

export interface GgufHeader {
  version: number;
  kvCount: number;
  tensorCount: number;
  metadata: MetaEntry[];
  tensors: TensorInfo[];
  /** Dateiposition direkt hinter den Tensor-Infos. */
  headerEnd: number;
  alignment: number;
  bytesFetched: number;
}

export type Magic =
  | { kind: 'gguf'; version: number }
  | { kind: 'unsupported'; reason: 'big_endian' | 'version'; version: number }
  | { kind: 'other'; head: Uint8Array };

const utf8 = new TextDecoder('utf-8');
const utf8Strict = new TextDecoder('utf-8', { fatal: true });

export function decodeUtf8(bytes: Uint8Array): {
  text: string;
  valid: boolean;
} {
  try {
    return { text: utf8Strict.decode(bytes), valid: true };
  } catch {
    return { text: utf8.decode(bytes), valid: false };
  }
}

/** Erkennt die GGUF-Kennung an den ersten Bytes (nicht an der Endung). */
export async function sniffMagic(blob: BlobLike): Promise<Magic> {
  const head = await readRange(blob, 0, 8);
  const isGguf =
    head.length >= 4 &&
    head[0] === 0x47 &&
    head[1] === 0x47 &&
    head[2] === 0x55 &&
    head[3] === 0x46;
  if (!isGguf) return { kind: 'other', head };
  if (head.length < 8)
    return { kind: 'unsupported', reason: 'version', version: -1 };
  const dv = new DataView(head.buffer, head.byteOffset, 4 + 4);
  const version = dv.getUint32(4, true);
  if (version === 2 || version === 3) return { kind: 'gguf', version };
  const be = dv.getUint32(4, false);
  if (be === 2 || be === 3)
    return { kind: 'unsupported', reason: 'big_endian', version: be };
  return { kind: 'unsupported', reason: 'version', version };
}

function checkHeaderBudget(r: BlobReader): void {
  if (r.pos > LIMITS.maxHeaderBytes) {
    throw new GgufError('limit', 'header too large', {
      what: 'header',
      limit: LIMITS.maxHeaderBytes,
    });
  }
}

async function readString(
  r: BlobReader,
  limit: number,
  what: string,
): Promise<Uint8Array> {
  const len = await r.u64();
  if (len > BigInt(limit))
    throw new GgufError('limit', `${what} length ${len} exceeds limit`, {
      what,
      value: String(len),
      limit,
    });
  const n = Number(len);
  if (r.pos + n > r.size)
    throw new GgufError('truncated', `${what} extends beyond end of file`);
  return r.bytes(n);
}

async function skipArray(
  r: BlobReader,
  elemType: number,
  length: number,
): Promise<void> {
  if (elemType === GGUF_TYPE.ARRAY)
    throw new GgufError('bad_value_type', 'nested arrays are not supported', {
      type: elemType,
    });
  const fixed = FIXED_SIZE[elemType];
  if (fixed !== undefined) {
    r.skip(fixed * length);
    return;
  }
  if (elemType !== GGUF_TYPE.STRING)
    throw new GgufError(
      'bad_value_type',
      `unknown array element type ${elemType}`,
      { type: elemType },
    );
  for (let i = 0; i < length; i++) {
    const len = await r.u64();
    if (len > BigInt(LIMITS.maxStringBytes))
      throw new GgufError('limit', 'array string too long', {
        what: 'string',
        value: String(len),
        limit: LIMITS.maxStringBytes,
      });
    r.skip(Number(len));
    if ((i & 0xffff) === 0) checkHeaderBudget(r);
  }
}

/** Parst Dateikopf (Metadaten + Tensor-Infos). Wirft `GgufError` bei defekten Dateien. */
export async function parseHeader(blob: BlobLike): Promise<GgufHeader> {
  const magic = await sniffMagic(blob);
  if (magic.kind === 'other')
    throw new GgufError('unsupported_version', 'not a GGUF file');
  if (magic.kind === 'unsupported') {
    throw new GgufError(
      magic.reason === 'big_endian' ? 'big_endian' : 'unsupported_version',
      'unsupported GGUF file',
      { version: magic.version },
    );
  }
  const r = new BlobReader(blob);
  r.pos = 8;
  const tensorCountBig = await r.u64();
  const kvCountBig = await r.u64();
  if (kvCountBig > BigInt(LIMITS.maxKvCount)) {
    throw new GgufError('limit', 'metadata count too large', {
      what: 'metadata',
      value: String(kvCountBig),
      limit: LIMITS.maxKvCount,
    });
  }
  if (tensorCountBig > BigInt(LIMITS.maxTensorCount)) {
    throw new GgufError('limit', 'tensor count too large', {
      what: 'tensors',
      value: String(tensorCountBig),
      limit: LIMITS.maxTensorCount,
    });
  }
  const kvCount = Number(kvCountBig);
  const tensorCount = Number(tensorCountBig);

  const metadata: MetaEntry[] = [];
  for (let i = 0; i < kvCount; i++) {
    const keyBytes = await readString(r, LIMITS.maxKeyBytes, 'key');
    const k = decodeUtf8(keyBytes);
    const valueType = await r.u32();
    const entry: MetaEntry = {
      key: k.text,
      keyBytes,
      keyValidUtf8: k.valid,
      valueType,
    };
    if (valueType === GGUF_TYPE.STRING) {
      const raw = await readString(r, LIMITS.maxStringBytes, 'string');
      const s = decodeUtf8(raw);
      entry.value = s.text;
      entry.valueValidUtf8 = s.valid;
    } else if (valueType === GGUF_TYPE.ARRAY) {
      const arrayType = await r.u32();
      const lenBig = await r.u64();
      if (lenBig > BigInt(LIMITS.maxArrayLength)) {
        throw new GgufError('limit', 'array too large', {
          what: 'array',
          value: String(lenBig),
          limit: LIMITS.maxArrayLength,
        });
      }
      entry.arrayType = arrayType;
      entry.arrayLength = Number(lenBig);
      await skipArray(r, arrayType, entry.arrayLength);
    } else {
      entry.value = await r.scalar(valueType);
    }
    metadata.push(entry);
    checkHeaderBudget(r);
  }

  const tensors: TensorInfo[] = [];
  for (let i = 0; i < tensorCount; i++) {
    const nameBytes = await readString(r, LIMITS.maxKeyBytes, 'tensor name');
    const nDims = await r.u32();
    if (nDims > LIMITS.maxDims)
      throw new GgufError('bad_tensor', `tensor has ${nDims} dimensions`, {
        dims: nDims,
      });
    const dims: bigint[] = [];
    for (let d = 0; d < nDims; d++) dims.push(await r.u64());
    const type = await r.u32();
    const offset = await r.u64();
    tensors.push({ name: decodeUtf8(nameBytes).text, dims, type, offset });
    checkHeaderBudget(r);
  }

  const alignEntry = metadata.find((m) => m.key === 'general.alignment');
  let alignment = 32;
  if (alignEntry) {
    const v = alignEntry.value;
    const n =
      typeof v === 'number'
        ? v
        : typeof v === 'bigint' && v < 1n << 31n
          ? Number(v)
          : 0;
    if (n <= 0 || (n & (n - 1)) !== 0 || n > 1 << 24)
      throw new GgufError('bad_alignment', 'invalid general.alignment', {
        value: String(v),
      });
    alignment = n;
  }

  return {
    version: magic.version,
    kvCount,
    tensorCount,
    metadata,
    tensors,
    headerEnd: r.pos,
    alignment,
    bytesFetched: r.bytesFetched,
  };
}
