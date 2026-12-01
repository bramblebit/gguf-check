/**
 * ggml-Typtabelle: Blockgröße (Elemente pro Block) und Typgröße (Bytes pro Block).
 *
 * Quelle: llama.cpp, Commit 2efe7f1d41f5c7403387e4e8fe1fa02a81e126ba
 *  - ggml/include/ggml.h        (enum ggml_type: IDs)
 *  - ggml/src/ggml.c            (type_traits: blck_size, type_size)
 *  - ggml/src/ggml-common.h     (QK*-Konstanten, sizeof(block_*) – per C-Compiler ermittelt)
 * Entfernte Typen (4, 5, 31–33, 36–38) gelten hier wie unbekannte Typen.
 */
export interface GgmlType {
  id: number;
  name: string;
  /** Elemente pro Block */
  blockSize: number;
  /** Bytes pro Block */
  typeSize: number;
}

const T = (
  id: number,
  name: string,
  blockSize: number,
  typeSize: number,
): GgmlType => ({
  id,
  name,
  blockSize,
  typeSize,
});

export const GGML_TYPES: readonly GgmlType[] = [
  T(0, 'F32', 1, 4),
  T(1, 'F16', 1, 2),
  T(2, 'Q4_0', 32, 18),
  T(3, 'Q4_1', 32, 20),
  T(6, 'Q5_0', 32, 22),
  T(7, 'Q5_1', 32, 24),
  T(8, 'Q8_0', 32, 34),
  T(9, 'Q8_1', 32, 36),
  T(10, 'Q2_K', 256, 84),
  T(11, 'Q3_K', 256, 110),
  T(12, 'Q4_K', 256, 144),
  T(13, 'Q5_K', 256, 176),
  T(14, 'Q6_K', 256, 210),
  T(15, 'Q8_K', 256, 292),
  T(16, 'IQ2_XXS', 256, 66),
  T(17, 'IQ2_XS', 256, 74),
  T(18, 'IQ3_XXS', 256, 98),
  T(19, 'IQ1_S', 256, 50),
  T(20, 'IQ4_NL', 32, 18),
  T(21, 'IQ3_S', 256, 110),
  T(22, 'IQ2_S', 256, 82),
  T(23, 'IQ4_XS', 256, 136),
  T(24, 'I8', 1, 1),
  T(25, 'I16', 1, 2),
  T(26, 'I32', 1, 4),
  T(27, 'I64', 1, 8),
  T(28, 'F64', 1, 8),
  T(29, 'IQ1_M', 256, 56),
  T(30, 'BF16', 1, 2),
  T(34, 'TQ1_0', 256, 54),
  T(35, 'TQ2_0', 256, 66),
  T(39, 'MXFP4', 32, 17),
  T(40, 'NVFP4', 64, 36),
  T(41, 'Q1_0', 128, 18),
  T(42, 'Q2_0', 64, 18),
  T(43, 'F8_E4M3', 1, 1),
];

const BY_ID = new Map(GGML_TYPES.map((t) => [t.id, t]));

export function getGgmlType(id: number): GgmlType | undefined {
  return BY_ID.get(id);
}

/**
 * Größe eines Tensors in Bytes (BigInt, da Werte > 2^53 vorkommen können).
 * Gibt `null` zurück, wenn der Typ unbekannt ist oder die Form nicht zur Blockgröße passt.
 */
export function tensorByteSize(
  typeId: number,
  dims: readonly bigint[],
): bigint | null {
  const type = BY_ID.get(typeId);
  if (!type) return null;
  const ne0 = dims.length === 0 ? 1n : (dims[0] as bigint);
  const bs = BigInt(type.blockSize);
  if (ne0 % bs !== 0n) return null;
  let rows = 1n;
  for (let i = 1; i < dims.length; i++) rows *= dims[i] as bigint;
  return (ne0 / bs) * BigInt(type.typeSize) * rows;
}
