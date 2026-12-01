import { getGgmlType, tensorByteSize } from '../gguf/ggml-types';
import { readRange, type BlobLike } from '../gguf/reader';
import type { GgufHeader } from '../gguf/parser';
import { check, type CheckResult } from './types';

export function humanBytes(n: number | bigint): string {
  const v = Number(n);
  if (v < 1024) return `${v} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let x = v / 1000;
  let i = 0;
  while (x >= 1000 && i < units.length - 1) {
    x /= 1000;
    i++;
  }
  return `${x < 10 ? x.toFixed(1) : Math.round(x)} ${units[i]}`;
}

function startsWith(b: Uint8Array, sig: number[]): boolean {
  return b.length >= sig.length && sig.every((v, i) => b[i] === v);
}

/** Erkennt typische Programmformate am Beginn der Überhang-Bytes. */
export function detectExecutable(
  b: Uint8Array,
): 'windows' | 'elf' | 'macho' | 'script' | null {
  if (startsWith(b, [0x4d, 0x5a])) return 'windows';
  if (startsWith(b, [0x7f, 0x45, 0x4c, 0x46])) return 'elf';
  const machO = [
    [0xfe, 0xed, 0xfa, 0xce],
    [0xfe, 0xed, 0xfa, 0xcf],
    [0xce, 0xfa, 0xed, 0xfe],
    [0xcf, 0xfa, 0xed, 0xfe],
    [0xca, 0xfe, 0xba, 0xbe],
  ];
  if (machO.some((m) => startsWith(b, m))) return 'macho';
  if (startsWith(b, [0x23, 0x21])) return 'script';
  return null;
}

export interface TrailingOutcome {
  result: CheckResult;
  /** Ende der Nutzdaten (nur wenn berechenbar). */
  dataEnd?: number;
  overhang?: number;
}

/** Prüfung B: Daten hinter dem letzten Tensor. */
export async function checkTrailing(
  blob: BlobLike,
  h: GgufHeader,
): Promise<TrailingOutcome> {
  const unknown = new Set<number>();
  let maxEnd = 0n;
  for (const t of h.tensors) {
    if (!getGgmlType(t.type)) {
      unknown.add(t.type);
      continue;
    }
    const size = tensorByteSize(t.type, t.dims);
    if (size === null) {
      return {
        result: check('error', 'check.trailing.badShape', { tensor: t.name }),
      };
    }
    const end = t.offset + size;
    if (end > maxEnd) maxEnd = end;
  }
  if (unknown.size > 0) {
    return {
      result: check('review', 'check.trailing.unknownType', {
        types: [...unknown].sort((a, b) => a - b).join(', '),
      }),
    };
  }
  const align = BigInt(h.alignment);
  const dataStart = ((BigInt(h.headerEnd) + align - 1n) / align) * align;
  const dataEnd = dataStart + maxEnd;
  const size = BigInt(blob.size);
  if (size < dataEnd) {
    return {
      result: check('error', 'check.trailing.incomplete', {
        missing: humanBytes(dataEnd - size),
      }),
      dataEnd: Number(dataEnd),
    };
  }
  const overhang = size - dataEnd;
  if (overhang === 0n)
    return {
      result: check('none', 'check.trailing.none'),
      dataEnd: Number(dataEnd),
      overhang: 0,
    };
  const n = Number(overhang);
  if (overhang < align) {
    const tail = await readRange(blob, Number(dataEnd), blob.size);
    if (tail.every((b) => b === 0))
      return {
        result: check('none', 'check.trailing.none'),
        dataEnd: Number(dataEnd),
        overhang: n,
      };
  }
  const head = await readRange(blob, Number(dataEnd), Number(dataEnd) + 64);
  const exe = detectExecutable(head);
  const details: CheckResult['details'] = [
    { code: 'check.trailing.explain', params: {} },
  ];
  if (exe) details.unshift({ code: `check.trailing.exe.${exe}`, params: {} });
  return {
    result: check(
      'suspicious',
      'check.trailing.found',
      { size: humanBytes(n), bytes: n },
      details,
    ),
    dataEnd: Number(dataEnd),
    overhang: n,
  };
}
