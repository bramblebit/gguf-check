import { describe, expect, it } from 'vitest';
import {
  GGML_TYPES,
  getGgmlType,
  tensorByteSize,
} from '../src/gguf/ggml-types';

// Erwartete Werte unabhängig aus sizeof(block_*) in llama.cpp (ggml-common.h) übernommen.
const EXPECTED: Record<string, [number, number, number]> = {
  F32: [0, 1, 4],
  F16: [1, 1, 2],
  Q4_0: [2, 32, 18],
  Q4_1: [3, 32, 20],
  Q5_0: [6, 32, 22],
  Q5_1: [7, 32, 24],
  Q8_0: [8, 32, 34],
  Q8_1: [9, 32, 36],
  Q2_K: [10, 256, 84],
  Q3_K: [11, 256, 110],
  Q4_K: [12, 256, 144],
  Q5_K: [13, 256, 176],
  Q6_K: [14, 256, 210],
  Q8_K: [15, 256, 292],
  IQ2_XXS: [16, 256, 66],
  IQ2_XS: [17, 256, 74],
  IQ3_XXS: [18, 256, 98],
  IQ1_S: [19, 256, 50],
  IQ4_NL: [20, 32, 18],
  IQ3_S: [21, 256, 110],
  IQ2_S: [22, 256, 82],
  IQ4_XS: [23, 256, 136],
  I8: [24, 1, 1],
  I16: [25, 1, 2],
  I32: [26, 1, 4],
  I64: [27, 1, 8],
  F64: [28, 1, 8],
  IQ1_M: [29, 256, 56],
  BF16: [30, 1, 2],
  TQ1_0: [34, 256, 54],
  TQ2_0: [35, 256, 66],
  MXFP4: [39, 32, 17],
  NVFP4: [40, 64, 36],
  Q1_0: [41, 128, 18],
  Q2_0: [42, 64, 18],
  F8_E4M3: [43, 1, 1],
};

describe('ggml-Typtabelle', () => {
  it('enthält genau die erwarteten Typen', () => {
    expect(GGML_TYPES.map((t) => t.name).sort()).toEqual(
      Object.keys(EXPECTED).sort(),
    );
  });

  for (const [name, [id, blck, size]] of Object.entries(EXPECTED)) {
    it(`Tensorgröße ${name}`, () => {
      expect(getGgmlType(id)?.name).toBe(name);
      // 3 Blöcke je Zeile, 5 Zeilen, 2 Matrizen
      expect(tensorByteSize(id, [BigInt(blck * 3), 5n, 2n])).toBe(
        BigInt(size * 3 * 5 * 2),
      );
      expect(tensorByteSize(id, [BigInt(blck)])).toBe(BigInt(size));
    });
  }

  it('lehnt Formen ab, die nicht zur Blockgröße passen', () => {
    expect(tensorByteSize(2, [33n, 1n])).toBeNull();
  });

  it('liefert null bei unbekanntem Typ', () => {
    expect(tensorByteSize(31, [32n])).toBeNull();
    expect(tensorByteSize(9999, [32n])).toBeNull();
  });

  it('rechnet mit sehr großen Formen ohne Überlauf', () => {
    expect(tensorByteSize(0, [1n << 40n, 1n << 20n])).toBe((1n << 60n) * 4n);
  });
});
