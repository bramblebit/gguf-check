import reviewedJson from '../../scripts/reviewed-hits.json';
import { sha256Hex } from './sha256';

/** Ein vom Betreiber nach Lesen des Prüfberichts freigegebener Treffer (zeilengenau). */
export interface ReviewedHit {
  rule: string;
  /** SHA-256 der Fundzeile (nach `normalizeTemplate`). */
  sha256: string;
  family: string;
  note: string;
  date: string;
}

export const REVIEWED_HITS: readonly ReviewedHit[] =
  reviewedJson as unknown as ReviewedHit[];

/** Schlüssel einer Freigabe: Regel + Hash der Fundzeile(n). */
export const reviewKey = (rule: string, hitText: string): string =>
  `${rule}:${sha256Hex(hitText)}`;

export function reviewedKeys(list: readonly ReviewedHit[]): Set<string> {
  return new Set(list.map((e) => `${e.rule}:${e.sha256}`));
}
