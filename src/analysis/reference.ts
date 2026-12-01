import type { MetaEntry } from '../gguf/parser';

/** Eine Fundstelle eines Templates: `vendor` = Hersteller-Repo, `converter` = offizielle GGUF-Quelle. */
export interface RefSource {
  repo: string;
  path: string;
  commit: string;
  /** Commit-Datum (ISO 8601). */
  date: string;
  type: 'vendor' | 'converter';
}

/** Eine Fassung eines Templates (dedupliziert über den SHA-256 des Texts), mit allen Fundstellen. */
export interface RefVariant {
  id: string;
  label: string;
  sources: RefSource[];
  sha256: string;
  template: string;
}
export interface RefFamily {
  id: string;
  name: string;
  match: { architectures: string[]; hints: string[] };
  variants: RefVariant[];
  ollama: {
    model: string;
    tag: string;
    params: Record<string, unknown>;
    template: string;
  } | null;
}
export interface Reference {
  generatedAt: string;
  families: RefFamily[];
}

/** Zeilenenden vereinheitlichen, Leerraum am Zeilenende und am Textende entfernen. */
export function normalizeTemplate(t: string): string {
  return t
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n+$/, '');
}

function str(m: MetaEntry | undefined): string {
  return typeof m?.value === 'string' ? m.value : '';
}

export interface ModelIdentity {
  architecture: string;
  name: string;
  basename: string;
  baseModels: string[];
}

export function identityFromMetadata(
  meta: readonly MetaEntry[],
): ModelIdentity {
  const get = (k: string) => str(meta.find((m) => m.key === k));
  const baseModels: string[] = [];
  for (const m of meta) {
    if (
      /^general\.base_model\.\d+\.(name|repo_url|organization)$/.test(m.key) &&
      typeof m.value === 'string'
    )
      baseModels.push(m.value);
  }
  return {
    architecture: get('general.architecture'),
    name: get('general.name'),
    basename: get('general.basename'),
    baseModels,
  };
}

/** Kandidatenfamilien: zuerst über Namens-Hinweise, sonst über die Architektur. */
export function detectFamilies(ref: Reference, id: ModelIdentity): RefFamily[] {
  const hay = [id.name, id.basename, ...id.baseModels]
    .join(' | ')
    .toLowerCase()
    .replace(/[_\s]+/g, '-');
  const arch = id.architecture.toLowerCase();
  const byHint = ref.families.filter((f) =>
    f.match.hints.some((h) =>
      hay.includes(h.toLowerCase().replace(/[_\s]+/g, '-')),
    ),
  );
  // Spezifischste Treffer bevorzugen: Familien, deren längster passender Hinweis ein Teil des längeren Treffers ist, fallen weg.
  const best = (f: RefFamily) =>
    Math.max(
      ...f.match.hints
        .filter((h) => hay.includes(h.toLowerCase().replace(/[_\s]+/g, '-')))
        .map((h) => h.length),
    );
  const maxLen = byHint.length ? Math.max(...byHint.map(best)) : 0;
  const hinted = byHint.filter((f) => best(f) >= maxLen - 1);
  const archOk = (f: RefFamily) =>
    !arch || f.match.architectures.some((a) => a.toLowerCase() === arch);
  const hintedArch = hinted.filter(archOk);
  if (hintedArch.length) return hintedArch;
  if (hinted.length) return hinted;
  return arch ? ref.families.filter(archOk) : [];
}

export type DiffOp = { kind: 'same' | 'added' | 'removed'; text: string };

/** Zeilenweiser Diff (LCS). Für sehr große Eingaben vereinfacht. */
export function lineDiff(a: string, b: string): DiffOp[] {
  const x = a.split('\n');
  const y = b.split('\n');
  let pre = 0;
  while (pre < x.length && pre < y.length && x[pre] === y[pre]) pre++;
  let suf = 0;
  while (
    suf < x.length - pre &&
    suf < y.length - pre &&
    x[x.length - 1 - suf] === y[y.length - 1 - suf]
  )
    suf++;
  const xm = x.slice(pre, x.length - suf);
  const ym = y.slice(pre, y.length - suf);
  const ops: DiffOp[] = x.slice(0, pre).map((text) => ({ kind: 'same', text }));
  if (xm.length * ym.length > 4_000_000) {
    ops.push(
      ...xm.map((text): DiffOp => ({ kind: 'removed', text })),
      ...ym.map((text): DiffOp => ({ kind: 'added', text })),
    );
  } else {
    const w = ym.length + 1;
    const dp = new Uint32Array((xm.length + 1) * w);
    for (let i = xm.length - 1; i >= 0; i--) {
      for (let j = ym.length - 1; j >= 0; j--) {
        dp[i * w + j] =
          xm[i] === ym[j]
            ? (dp[(i + 1) * w + j + 1] as number) + 1
            : Math.max(
                dp[(i + 1) * w + j] as number,
                dp[i * w + j + 1] as number,
              );
      }
    }
    let i = 0;
    let j = 0;
    while (i < xm.length && j < ym.length) {
      if (xm[i] === ym[j]) {
        ops.push({ kind: 'same', text: xm[i] as string });
        i++;
        j++;
      } else if (
        (dp[(i + 1) * w + j] as number) >= (dp[i * w + j + 1] as number)
      ) {
        ops.push({ kind: 'removed', text: xm[i++] as string });
      } else {
        ops.push({ kind: 'added', text: ym[j++] as string });
      }
    }
    while (i < xm.length)
      ops.push({ kind: 'removed', text: xm[i++] as string });
    while (j < ym.length) ops.push({ kind: 'added', text: ym[j++] as string });
  }
  ops.push(
    ...x.slice(x.length - suf).map((text): DiffOp => ({ kind: 'same', text })),
  );
  return ops;
}

function changedLines(ops: readonly DiffOp[]): number {
  let n = 0;
  for (const o of ops) if (o.kind !== 'same') n++;
  return n;
}

export interface Comparison {
  /** Genau übereinstimmende Variante. */
  match?: { family: RefFamily; variant: RefVariant };
  /** Ähnlichste Variante samt Diff (nur bei Abweichung). */
  closest?: {
    family: RefFamily;
    variant: RefVariant;
    diff: DiffOp[];
    /** Anzahl hinzugefügter plus entfernter Zeilen. */
    changed: number;
  };
}

/** Zeilen-Multimenge als Schnellfilter: untere Schranke für die Zahl geänderter Zeilen. */
function lineCounts(lines: readonly string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l, (m.get(l) ?? 0) + 1);
  return m;
}

function quickDistance(
  a: Map<string, number>,
  aTotal: number,
  b: Map<string, number>,
  bTotal: number,
): number {
  let common = 0;
  for (const [k, n] of a) common += Math.min(n, b.get(k) ?? 0);
  return aTotal - common + (bTotal - common);
}

/** Anzahl Kandidaten, für die nach dem Schnellfilter der genaue Diff berechnet wird. */
const EXACT_CANDIDATES = 6;

/**
 * Vergleicht gegen ALLE Varianten der Familien (alle Größen, Fassungen, Quellen).
 * Exakte Übereinstimmung (nach Normalisierung) gewinnt; sonst die Variante mit den
 * wenigsten geänderten Zeilen.
 */
export function compareTemplate(
  text: string,
  families: readonly RefFamily[],
): Comparison {
  const norm = normalizeTemplate(text);
  const lines = norm.split('\n');
  const counts = lineCounts(lines);
  const cands: {
    family: RefFamily;
    variant: RefVariant;
    ref: string;
    quick: number;
  }[] = [];
  for (const family of families) {
    for (const variant of family.variants) {
      const ref = normalizeTemplate(variant.template);
      if (ref === norm) return { match: { family, variant } };
      const rl = ref.split('\n');
      cands.push({
        family,
        variant,
        ref,
        quick: quickDistance(counts, lines.length, lineCounts(rl), rl.length),
      });
    }
  }
  cands.sort((a, b) => a.quick - b.quick);
  let best: Comparison['closest'];
  for (const c of cands.slice(0, EXACT_CANDIDATES)) {
    const diff = lineDiff(c.ref, norm);
    const changed = changedLines(diff);
    if (!best || changed < best.changed)
      best = { family: c.family, variant: c.variant, diff, changed };
  }
  return { closest: best };
}
