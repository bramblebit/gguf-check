import { levelOf, type Finding, type TemplateScan } from './patterns';
import type { Comparison, DiffOp } from './reference';

/**
 * Bewertung von Musterfunden im Kontext des Originals (Spec C).
 *
 * - Exakte Übereinstimmung mit einem Referenzeintrag: gelbe Treffer sind nur Info (`known`).
 * - Sonst: gelbe Treffer, die ausschließlich in Zeilen liegen, die unverändert im ähnlichsten
 *   Referenzeintrag stehen, sind Info; Treffer in hinzugefügten/geänderten Zeilen bleiben gelb.
 * - Rote Treffer werden NIE herabgestuft.
 * - Unbekannte Familie (kein Vergleich): nichts ändert sich.
 */

/**
 * Pro Zeile des geprüften Templates: Block-Nummer, wenn die Zeile unverändert im Original steht,
 * sonst -1. Aufeinanderfolgende Zeilen haben nur dieselbe Nummer, wenn sie auch im Original
 * unmittelbar aufeinander folgen (kein hinzugefügtes oder entferntes Stück dazwischen).
 */
export function unchangedBlocks(ops: readonly DiffOp[]): number[] {
  const out: number[] = [];
  let block = 0;
  for (const o of ops) {
    if (o.kind === 'same') out.push(block);
    else {
      if (o.kind === 'added') out.push(-1);
      block++;
    }
  }
  return out;
}

/** Zeilennummer (0-basiert) eines Zeichenindex, mit denselben Zeilenenden wie `normalizeTemplate`. */
function lineStarts(text: string): number[] {
  const starts = [0];
  const re = /\r\n?|\n/g;
  for (let m = re.exec(text); m; m = re.exec(text))
    starts.push(m.index + m[0].length);
  return starts;
}

function lineOf(starts: readonly number[], index: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((starts[mid] as number) <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Markiert herabzustufende Treffer und berechnet die Stufe des Templates neu. */
export function applyOfficialContext(
  scan: TemplateScan,
  cmp: Comparison | undefined,
): TemplateScan {
  if (!cmp || (!cmp.match && !cmp.closest)) return scan;
  let isKnown: (f: Finding) => boolean;
  if (cmp.match) {
    isKnown = () => true;
  } else {
    const blocks = unchangedBlocks((cmp.closest as { diff: DiffOp[] }).diff);
    const starts = lineStarts(scan.text);
    isKnown = (f) => {
      // Ende ist exklusiv; ein leerer Treffer zählt als Zeile des Starts.
      const a = lineOf(starts, f.start);
      const b = lineOf(starts, Math.max(f.start, f.end - 1));
      const first = blocks[a];
      if (first === undefined || first < 0) return false;
      // Mehrzeilige Treffer: alle Zeilen müssen im selben, im Original zusammenhängenden Stück liegen.
      for (let i = a + 1; i <= b; i++) if (blocks[i] !== first) return false;
      return true;
    };
  }
  const findings = scan.findings.map((f) =>
    f.level === 'review' && f.ruleId !== 'scan-failed' && isKnown(f)
      ? { ...f, known: true }
      : f,
  );
  return { ...scan, findings, level: levelOf(findings, scan.tooLong) };
}
