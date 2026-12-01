import { levelOf, type Finding, type TemplateScan } from './patterns';
import {
  normalizeTemplate,
  type Comparison,
  type DiffOp,
  type RefFamily,
  type RefVariant,
} from './reference';
import { REVIEWED_HITS, reviewedKeys, reviewKey } from './reviewed';

/**
 * Bewertung von Musterfunden im Kontext des Originals (Spec C).
 *
 * - Exakte Übereinstimmung mit einem Referenzeintrag: gelbe Treffer sind nur Info (`known`).
 * - Sonst: gelbe Treffer, die ausschließlich in Zeilen liegen, die unverändert im ähnlichsten
 *   Referenzeintrag stehen, sind Info; Treffer in hinzugefügten/geänderten Zeilen bleiben gelb.
 * - Rote Treffer werden NIE herabgestuft.
 * - Unbekannte Familie (kein Vergleich): nichts ändert sich.
 * - Nur-Konvertierer-Zeilen (Spec „geprüfte Freigabe“): Steht die Fundzeile in keiner Fassung mit
 *   Hersteller-Quelle, wird sie nur herabgestuft, wenn (Regel, SHA-256 der Zeile) in
 *   `scripts/reviewed-hits.json` freigegeben ist. Sonst bleibt der Treffer gelb (`converter` = Quelle).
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

export const hasVendor = (v: RefVariant): boolean =>
  v.sources.some((s) => s.type === 'vendor');

/** Zeilen des Templates (normalisiert wie `normalizeTemplate`: Zeilenenden, Leerraum am Zeilenende). */
function normLines(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''));
}

/** Prüft, ob die Zeilenfolge `span` zusammenhängend in `padded` (= `\n` + Text + `\n`) steht. */
const containsLines = (padded: string, span: string): boolean =>
  padded.includes(`\n${span}\n`);

/**
 * Herkunft einer Fundzeile in den Referenzen der Familie: `vendor` = steht in einer Fassung mit
 * Hersteller-Quelle; sonst Name der ersten Konvertierer-Quelle, in der sie steht.
 */
export function makeOrigin(family: RefFamily, prefer: RefVariant) {
  const padded = new Map<RefVariant, string>();
  const get = (v: RefVariant) => {
    let p = padded.get(v);
    if (p === undefined) {
      p = `\n${normalizeTemplate(v.template)}\n`;
      padded.set(v, p);
    }
    return p;
  };
  return (
    span: string,
  ): { vendor: true } | { vendor: false; source: string } => {
    const all = [prefer, ...family.variants.filter((v) => v !== prefer)];
    if (all.some((v) => hasVendor(v) && containsLines(get(v), span)))
      return { vendor: true };
    const conv = all.find((v) => containsLines(get(v), span));
    const src =
      conv?.sources.find((s) => s.type === 'converter') ?? conv?.sources[0];
    return { vendor: false, source: src?.repo ?? '?' };
  };
}

/** Fundstelle eines Treffers: Zeilen (1-basiert) und der normalisierte Zeilentext, auf den sich Freigaben beziehen. */
export function locateHit(
  text: string,
  f: { start: number; end: number },
): { first: number; last: number; span: string; lines: string[] } {
  const starts = lineStarts(text);
  const lines = normLines(text);
  const a = lineOf(starts, f.start);
  const b = lineOf(starts, Math.max(f.start, f.end - 1));
  return {
    first: a + 1,
    last: b + 1,
    span: lines.slice(a, b + 1).join('\n'),
    lines,
  };
}

/** Markiert herabzustufende Treffer und berechnet die Stufe des Templates neu. */
export function applyOfficialContext(
  scan: TemplateScan,
  cmp: Comparison | undefined,
  reviewed: ReadonlySet<string> = reviewedKeys(REVIEWED_HITS),
): TemplateScan {
  const ref = cmp?.match ?? cmp?.closest;
  if (!cmp || !ref) return scan;
  const starts = lineStarts(scan.text);
  const lines = normLines(scan.text);
  /** Zeilenbereich eines Treffers (Ende exklusiv; ein leerer Treffer zählt als Zeile des Starts). */
  const range = (f: Finding): [number, number] => [
    lineOf(starts, f.start),
    lineOf(starts, Math.max(f.start, f.end - 1)),
  ];
  let unchanged: (f: Finding) => boolean;
  if (cmp.match) {
    unchanged = () => true;
  } else {
    const blocks = unchangedBlocks((cmp.closest as { diff: DiffOp[] }).diff);
    unchanged = (f) => {
      const [a, b] = range(f);
      const first = blocks[a];
      if (first === undefined || first < 0) return false;
      // Mehrzeilige Treffer: alle Zeilen müssen im selben, im Original zusammenhängenden Stück liegen.
      for (let i = a + 1; i <= b; i++) if (blocks[i] !== first) return false;
      return true;
    };
  }
  const origin = makeOrigin(ref.family, ref.variant);
  const findings = scan.findings.map((f): Finding => {
    if (
      f.level !== 'review' ||
      f.ruleId === 'scan-failed' ||
      f.ruleId === 'template-unparsed' ||
      !unchanged(f)
    )
      return f;
    const [a, b] = range(f);
    const span = lines.slice(a, b + 1).join('\n');
    const o = origin(span);
    if (o.vendor || reviewed.has(reviewKey(f.ruleId, span)))
      return { ...f, known: true };
    return { ...f, converter: o.source };
  });
  return { ...scan, findings, level: levelOf(findings, scan.tooLong) };
}
