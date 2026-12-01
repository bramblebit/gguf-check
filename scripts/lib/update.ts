/**
 * Kern von `npm run update-templates`: baut die Referenzsammlung aus einer Quelle (Hugging Face,
 * Ollama oder – für Tests – einer lokalen JSON-Datei) und schreibt sie nach `src/reference/`.
 * Reine Funktionen mit austauschbarer `Source`, damit alles ohne Netz testbar ist.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { scanTemplate } from '../../src/analysis/patterns';
import { locateHit, makeOrigin } from '../../src/analysis/context';
import { reviewedKeys, type ReviewedHit } from '../../src/analysis/reviewed';
import type { RefFamily } from '../../src/analysis/reference';

export type SourceType = 'vendor' | 'converter';

export interface SourceInfo {
  repo: string;
  path: string;
  commit: string;
  date: string;
  type: SourceType;
}
export interface OutVariant {
  id: string;
  label: string;
  file: string;
  sha256: string;
  sources: SourceInfo[];
}
export interface OutOllama {
  model: string;
  tag: string;
  digest: string;
  file: string;
  params: Record<string, unknown>;
  sha256: string;
}
export interface OutFamily {
  id: string;
  name: string;
  match: { architectures: string[]; hints: string[] };
  variants: OutVariant[];
  ollama: OutOllama | null;
}
export interface OutIndex {
  generatedAt: string;
  families: OutFamily[];
}

export interface VendorSpec {
  repo: string;
  paths?: string[];
}
export interface SearchSpec {
  author: string;
  search: string;
  include?: string;
  exclude?: string;
}
export interface FamilyConfig {
  id: string;
  name: string;
  match: OutFamily['match'];
  vendor: VendorSpec[];
  vendorSearch?: SearchSpec[];
  ggufRepos?: string[];
  ollama: { model: string; tag: string } | null;
}
export interface Config {
  ggufOwners: string[];
  maxGgufFilesPerRepo: number;
  families: FamilyConfig[];
}

export interface CommitRef {
  id: string;
  date: string;
}
export interface GgufFile {
  path: string;
  size: number;
}
export interface GgufTemplate {
  template: string | null;
  commit: string;
  date: string;
}

/** Datenquelle; die echte Implementierung steht in `scripts/lib/hf.ts`, die lokale in `local.ts`. */
export interface Source {
  searchRepos(author: string, search: string): Promise<string[]>;
  /** Neueste zuerst. `null`, wenn das Repo nicht existiert. */
  commits(repo: string): Promise<CommitRef[] | null>;
  /** Rohtext der Datei an diesem Commit; `null` bei 404. */
  file(repo: string, commit: string, path: string): Promise<string | null>;
  /** Dateien am Kopf des Repos; `null`, wenn es das Repo nicht gibt. */
  listFiles(repo: string): Promise<GgufFile[] | null>;
  ggufTemplate(repo: string, path: string): Promise<GgufTemplate>;
  ollama(
    model: string,
    tag: string,
  ): Promise<{
    template: string;
    params: Record<string, unknown>;
    digest: string;
  }>;
}

/** Geteilte Dateien (`…-00002-of-00005.gguf`): nur der erste Teil enthält die Metadaten. */
export function isFirstShard(path: string): boolean {
  const m = /-(\d+)-of-\d+\.gguf$/i.exec(path);
  return !m || Number(m[1]) === 1;
}

export const DEFAULT_PATHS = ['tokenizer_config.json', 'chat_template.jinja'];

export const sha256 = (s: string): string =>
  createHash('sha256').update(s, 'utf8').digest('hex');

/** Template aus `tokenizer_config.json` (String oder Liste mit „default“) bzw. Rohtext einer .jinja-Datei. */
export function extractTemplate(path: string, body: string): string | null {
  if (!path.endsWith('.json')) return body.trim() ? body : null;
  const ct = (JSON.parse(body) as { chat_template?: unknown }).chat_template;
  if (typeof ct === 'string') return ct.trim() ? ct : null;
  if (Array.isArray(ct)) {
    const d = ct.find(
      (e: { name?: string; template?: unknown }) => e && e.name === 'default',
    );
    if (d && typeof d.template === 'string') return d.template;
  }
  return null;
}

async function pool<T>(
  items: readonly T[],
  n: number,
  fn: (it: T) => Promise<void>,
): Promise<void> {
  const q = [...items];
  await Promise.all(
    Array.from({ length: n }, async () => {
      for (let it = q.shift(); it !== undefined; it = q.shift()) await fn(it);
    }),
  );
}

interface Found {
  template: string;
  sources: SourceInfo[];
}

/** Menschenlesbare Etiketten je Familie aus Familienname und Commit-Datum (Spec A5). */
export function assignLabels(
  familyName: string,
  entries: { sha: string; sources: SourceInfo[] }[],
): Map<string, string> {
  const dateOf = (e: { sources: SourceInfo[] }) =>
    [...e.sources]
      .sort(
        (a, b) =>
          (a.type === b.type ? 0 : a.type === 'vendor' ? -1 : 1) ||
          a.date.localeCompare(b.date),
      )[0]
      ?.date.slice(0, 10) ?? '';
  // „original release“ ist die früheste Fassung mit Hersteller-Quelle (GGUF-Dateien tragen das Datum
  // ihres letzten Commits, nicht der Veröffentlichung); reine Konvertierer-Fassungen sind immer „revision“.
  const hasVendor = (e: { sources: SourceInfo[] }) =>
    e.sources.some((s) => s.type === 'vendor');
  const sorted = [...entries].sort(
    (a, b) =>
      Number(hasVendor(b)) - Number(hasVendor(a)) ||
      dateOf(a).localeCompare(dateOf(b)) ||
      a.sha.localeCompare(b.sha),
  );
  const labels = new Map<string, string>();
  const base = sorted.map((e, i) => {
    const d = dateOf(e);
    const via =
      e.sources.some((s) => s.type === 'vendor') || !e.sources[0]
        ? ''
        : ` via ${e.sources[0].repo.split('/')[0]}`;
    return {
      sha: e.sha,
      month:
        i === 0 && hasVendor(e)
          ? `original release (${d.slice(0, 7)})`
          : `revision ${d.slice(0, 7)}`,
      day:
        i === 0 && hasVendor(e) ? `original release (${d})` : `revision ${d}`,
      via,
    };
  });
  const count = (key: 'month' | 'day', v: string, via: string) =>
    base.filter((b) => b[key] === v && b.via === via).length;
  for (const b of base) {
    let l = `${familyName} – ${b.month}${b.via}`;
    if (count('month', b.month, b.via) > 1) {
      l = `${familyName} – ${b.day}${b.via}`;
      if (count('day', b.day, b.via) > 1) l += ` [${b.sha.slice(0, 6)}]`;
    }
    labels.set(b.sha, l);
  }
  return labels;
}

export interface UpdateOptions {
  config: Config;
  source: Source;
  outDir: string;
  /** Nur diese Familie neu holen (andere bleiben unverändert). */
  only?: string | null;
  dryRun?: boolean;
  log?: (s: string) => void;
  /** Fehler (außer roten Treffern) nicht als Abbruchgrund werten. */
  allowErrors?: boolean;
  now?: string;
  /** Freigegebene Konvertierer-Treffer (`scripts/reviewed-hits.json`). */
  reviewed?: readonly ReviewedHit[];
}

/** Gelber Treffer in einer Fassung ohne Hersteller-Quelle, die auch in keiner Hersteller-Fassung steht. */
export interface ConverterHit {
  /** Kurze stabile ID für `npm run approve-hit`. */
  id: string;
  family: string;
  familyName: string;
  label: string;
  sources: string[];
  rule: string;
  /** Zeilennummern (1-basiert) */
  first: number;
  last: number;
  line: string;
  context: { before: string[]; after: string[]; firstLine: number };
  approved: boolean;
  key: string;
}

/* eslint-disable no-control-regex -- Steuerzeichen sollen hier gerade erfasst werden */
const INVISIBLE_CHARS =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/g;
/* eslint-enable no-control-regex */

/** Unsichtbare Zeichen als `\uXXXX` sichtbar machen und auf 200 Zeichen kürzen. */
export function showLine(line: string, max = 200): string {
  const cut = line.length > max ? `${line.slice(0, max)}…` : line;
  return cut.replace(
    INVISIBLE_CHARS,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/** Markdown-Prüfbericht für Menschen (`reports/konvertierer-treffer.md`). */
export function renderReport(
  hits: readonly ConverterHit[],
  now: string,
): string {
  const out = [
    '# Treffer aus Konvertierer-Fassungen',
    '',
    `Erzeugt von \`npm run update-templates\` am ${now.slice(0, 10)}. Zu lesen von einem Menschen.`,
    '',
    'Gelbe Mustertreffer in Referenzfassungen ohne Hersteller-Quelle (unsloth, lmstudio-community, …),',
    'deren Zeile auch in keiner Hersteller-Fassung der Familie steht. Nach dem Lesen harmlose Treffer mit',
    '`npm run approve-hit -- <ID> --note "<Begründung>"` freigeben (Eintrag in `scripts/reviewed-hits.json`); bis dahin',
    'bleiben sie in Nutzerdateien gelb. Zeilenangaben: 1-basiert, Leerraum am Zeilenende entfernt.',
    '',
    `Offen: ${hits.filter((h) => !h.approved).length}, freigegeben: ${hits.filter((h) => h.approved).length}.`,
    '',
  ];
  if (hits.length === 0) out.push('Keine Treffer.', '');
  const fence = (body: string): string => {
    const n = Math.max(
      3,
      ...[...body.matchAll(/~+/g)].map((m) => m[0].length + 1),
    );
    const f = '~'.repeat(n);
    return `${f}\n${body}\n${f}`;
  };
  for (const h of hits) {
    const where =
      h.first === h.last ? `Zeile ${h.first}` : `Zeilen ${h.first}–${h.last}`;
    out.push(
      `## ${h.familyName} – ${h.label}`,
      '',
      `- Familie: \`${h.family}\``,
      `- Quelle(n): ${h.sources.join(', ')}`,
      `- Regel: \`${h.rule}\``,
      `- ${where}${h.approved ? ' (freigegeben)' : ' (**offen**)'}`,
      `- ID: \`${h.id}\``,
      `- Schlüssel: \`${h.key}\``,
      '',
    );
    const body: string[] = [];
    let n = h.context.firstLine;
    for (const l of h.context.before)
      body.push(`  ${String(n++).padStart(5)}  ${showLine(l)}`);
    for (const l of h.line.split('\n'))
      body.push(`> ${String(n++).padStart(5)}  ${showLine(l)}`);
    for (const l of h.context.after)
      body.push(`  ${String(n++).padStart(5)}  ${showLine(l)}`);
    out.push(fence(body.join('\n')), '');
  }
  return out.join('\n');
}

/** Stabile, kurze ID eines Treffers (Familie, Regel und SHA-256 der Fundzeile). */
export const hitId = (family: string, key: string): string =>
  sha256(`${family}|${key}`).slice(0, 8);

/**
 * Offene und freigegebene Treffer einer Fassung ohne Hersteller-Quelle (leer, wenn die Fassung eine
 * Hersteller-Quelle hat). Zeilen, die auch in Hersteller-Fassungen der Familie stehen, zählen nicht.
 */
export function collectHits(
  fam: { id: string; name: string; match: OutFamily['match'] },
  variants: RefFamily['variants'],
  variantSha: string,
  approvedKeys: ReadonlySet<string>,
): ConverterHit[] {
  const self = variants.find((x) => x.sha256 === variantSha);
  if (!self || self.sources.some((s) => s.type === 'vendor')) return [];
  const refFam: RefFamily = {
    id: fam.id,
    name: fam.name,
    match: fam.match,
    ollama: null,
    variants,
  };
  const origin = makeOrigin(refFam, self);
  const t = self.template;
  const hits: ConverterHit[] = [];
  const seen = new Set<string>();
  for (const f of scanTemplate(t).filter((f) => f.level === 'review')) {
    const loc = locateHit(t, f);
    if (origin(loc.span).vendor) continue;
    const key = `${f.ruleId}:${sha256(loc.span)}`;
    const dedupeKey = `${key}:${loc.first}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const ctx = 3;
    const from = Math.max(0, loc.first - 1 - ctx);
    hits.push({
      id: hitId(fam.id, key),
      family: fam.id,
      familyName: fam.name,
      label: self.label,
      sources: [
        ...new Set(
          self.sources.map((s) => `${s.repo}@${s.commit.slice(0, 10)}`),
        ),
      ],
      rule: f.ruleId,
      first: loc.first,
      last: loc.last,
      line: loc.span,
      context: {
        firstLine: from + 1,
        before: loc.lines.slice(from, loc.first - 1),
        after: loc.lines.slice(loc.last, loc.last + ctx),
      },
      approved: approvedKeys.has(key),
      key,
    });
  }
  return hits;
}

export interface FamilySummary {
  id: string;
  total: number;
  added: number;
  unchanged: number;
  removed: number;
}
export interface UpdateResult {
  index: OutIndex;
  summary: FamilySummary[];
  errors: string[];
  /** Offene (nicht freigegebene) Treffer aus Konvertierer-Fassungen, mit Fundstelle. */
  warnings: string[];
  /** Alle Treffer aus Konvertierer-Fassungen (offen und freigegeben). */
  hits: ConverterHit[];
  approvedCount: number;
  /** Einträge in `reviewed-hits.json`, zu denen es keinen Treffer mehr gibt. */
  stale: string[];
  /** Prüfbericht (Markdown). */
  report: string;
  written: boolean;
}

export class RedPatternError extends Error {
  constructor(readonly hits: string[]) {
    super(
      `Roter Mustertreffer in Referenztemplates – Regel prüfen, nichts geschrieben:\n  - ${hits.join('\n  - ')}`,
    );
    this.name = 'RedPatternError';
  }
}

function redHits(label: string, template: string): string[] {
  return scanTemplate(template)
    .filter((f) => f.level === 'suspicious')
    .map((f) => `${label}: ${f.ruleId} „${f.text.slice(0, 60)}“`);
}

export async function runUpdate(opt: UpdateOptions): Promise<UpdateResult> {
  const { config, source, outDir } = opt;
  const log = opt.log ?? (() => undefined);
  const now = opt.now ?? new Date().toISOString();
  const errors: string[] = [];
  let old: OutIndex = { generatedAt: '', families: [] };
  try {
    old = JSON.parse(await readFile(join(outDir, 'index.json'), 'utf8'));
  } catch {
    /* kein Vorbestand */
  }
  const oldFam = new Map(old.families.map((f) => [f.id, f]));
  const families = config.families.filter(
    (f) => !opt.only || f.id === opt.only,
  );
  const files = new Map<string, string>();
  const outFamilies: OutFamily[] = [];
  const redErrors: string[] = [];
  const warnings: string[] = [];
  const hits: ConverterHit[] = [];
  const reviewedList = opt.reviewed ?? [];
  const approvedKeys = reviewedKeys(reviewedList);
  const summary: FamilySummary[] = [];

  for (const fam of families) {
    log(`\n== ${fam.id}`);
    const found = new Map<string, Found>(); // sha -> Eintrag
    const add = (template: string, src: SourceInfo) => {
      const sha = sha256(template);
      const e = found.get(sha) ?? { template, sources: [] };
      // Hersteller: je Repo+Datei; GGUF-Quellen: je Repo (gleiche Templates über Quantisierungen).
      const dup = e.sources.find(
        (s) =>
          s.repo === src.repo &&
          s.type === src.type &&
          (src.type === 'converter' || s.path === src.path),
      );
      if (dup) {
        if (
          src.date < dup.date ||
          (src.date === dup.date && src.path < dup.path)
        )
          Object.assign(dup, src);
      } else e.sources.push(src);
      found.set(sha, e);
    };

    // 1. Hersteller-Repos (feste Liste + Suche), alle Fassungen aus der Commit-Historie
    const vendors = new Map<string, VendorSpec>();
    for (const v of fam.vendor) vendors.set(v.repo, v);
    for (const s of fam.vendorSearch ?? []) {
      try {
        const inc = new RegExp(s.include ?? '.');
        const exc = s.exclude ? new RegExp(s.exclude, 'i') : null;
        for (const id of await source.searchRepos(s.author, s.search)) {
          const name = id.split('/')[1] ?? '';
          if (inc.test(name) && !exc?.test(name) && !vendors.has(id))
            vendors.set(id, { repo: id });
        }
      } catch (e) {
        errors.push(
          `${fam.id}: Suche ${s.author}/${s.search}: ${(e as Error).message}`,
        );
      }
    }
    await pool([...vendors.values()], 4, async (v) => {
      try {
        const commits = await source.commits(v.repo);
        if (!commits) throw new Error('Repo nicht gefunden');
        const paths = v.paths ?? DEFAULT_PATHS;
        let any = false;
        for (const path of paths) {
          const hist: { c: CommitRef; template: string }[] = [];
          let seen = false;
          // Neueste zuerst; sobald die Datei nach einem Treffer fehlt, ist sie älter nicht mehr vorhanden.
          for (let i = 0; i < commits.length; i++) {
            const c = commits[i] as CommitRef;
            const body = await source.file(v.repo, c.id, path);
            if (body === null) {
              if (seen) break;
              continue;
            }
            seen = true;
            let t: string | null = null;
            try {
              t = extractTemplate(path, body);
            } catch {
              t = null; // z. B. kaputtes JSON in einer alten Fassung
            }
            if (t) hist.push({ c, template: t });
          }
          for (const h of hist) {
            any = true;
            add(h.template, {
              repo: v.repo,
              path,
              commit: h.c.id,
              date: h.c.date,
              type: 'vendor',
            });
          }
        }
        if (!any) log(`  (kein Template) ${v.repo}`);
        else log(`  ok ${v.repo}`);
      } catch (e) {
        errors.push(`${fam.id}: ${v.repo}: ${(e as Error).message}`);
      }
    });

    // 2. Offizielle GGUF-Quellen: nur Dateikopf per Range-Request
    const ggufRepos = new Set(fam.ggufRepos ?? []);
    for (const v of vendors.keys()) {
      const [owner, name] = v.split('/') as [string, string];
      for (const o of new Set([owner, ...config.ggufOwners]))
        ggufRepos.add(`${o}/${name}-GGUF`);
    }
    // Alle (nicht geteilten) GGUF-Dateien je Repo: Templates können zwischen Quantisierungen abweichen
    // (Neu-Uploads einzelner Dateien); abweichende werden alle aufgenommen.
    const tasks: { repo: string; file: GgufFile }[] = [];
    await pool([...ggufRepos], 8, async (repo) => {
      try {
        const list = await source.listFiles(repo);
        if (!list) return; // Repo gibt es nicht
        const ggufs = list
          .filter(
            (f) =>
              /\.gguf$/i.test(f.path) &&
              !/mmproj/i.test(f.path) &&
              isFirstShard(f.path),
          )
          .sort((a, b) => a.size - b.size || a.path.localeCompare(b.path))
          .slice(0, Math.max(1, config.maxGgufFilesPerRepo));
        for (const file of ggufs) tasks.push({ repo, file });
        log(`  gguf ${repo} (${ggufs.length} Dateien)`);
      } catch (e) {
        errors.push(`${fam.id}: GGUF ${repo}: ${(e as Error).message}`);
      }
    });
    await pool(tasks, 10, async ({ repo, file }) => {
      try {
        const r = await source.ggufTemplate(repo, file.path);
        if (!r.template) return;
        add(r.template, {
          repo,
          path: file.path,
          commit: r.commit,
          date: r.date,
          type: 'converter',
        });
      } catch (e) {
        errors.push(
          `${fam.id}: GGUF ${repo}/${file.path}: ${(e as Error).message}`,
        );
      }
    });

    // 3. Etiketten, Dateien, Zusammenfassung
    const entries = [...found.entries()].map(([sha, e]) => ({
      sha,
      sources: e.sources.sort(
        (a, b) =>
          (a.type === b.type ? 0 : a.type === 'vendor' ? -1 : 1) ||
          a.date.localeCompare(b.date) ||
          a.repo.localeCompare(b.repo) ||
          a.path.localeCompare(b.path),
      ),
    }));
    const labels = assignLabels(fam.name, entries);
    const variants: OutVariant[] = entries
      .map((e) => ({
        id: e.sha.slice(0, 12),
        label: labels.get(e.sha) as string,
        file: `templates/${fam.id}--${e.sha.slice(0, 12)}.jinja`,
        sha256: e.sha,
        sources: e.sources,
      }))
      .sort(
        (a, b) =>
          (a.sources[0]?.date ?? '').localeCompare(b.sources[0]?.date ?? '') ||
          a.id.localeCompare(b.id),
      );
    for (const v of variants) {
      const t = (found.get(v.sha256) as Found).template;
      files.set(v.file, t);
      redErrors.push(...redHits(`${fam.id}/${v.label}`, t));
      // Gelbe Treffer in Fassungen ohne Hersteller-Quelle gelten in Nutzerdateien nur nach menschlicher
      // Freigabe als Info: hier mit Fundstelle sammeln (Zeilen, die auch in Hersteller-Fassungen stehen, nicht).
      hits.push(
        ...collectHits(
          fam,
          variants.map((x) => ({
            id: x.id,
            label: x.label,
            sources: x.sources,
            sha256: x.sha256,
            template: (found.get(x.sha256) as Found).template,
          })),
          v.sha256,
          approvedKeys,
        ),
      );
    }

    let ollama: OutOllama | null = null;
    if (fam.ollama) {
      try {
        const d = await source.ollama(fam.ollama.model, fam.ollama.tag);
        ollama = {
          model: fam.ollama.model,
          tag: fam.ollama.tag,
          digest: d.digest,
          file: `ollama/${fam.id}.tmpl`,
          params: d.params,
          sha256: sha256(d.template),
        };
        files.set(ollama.file, d.template);
        redErrors.push(...redHits(`${fam.id}/ollama`, d.template));
      } catch (e) {
        errors.push(`${fam.id}: ollama: ${(e as Error).message}`);
      }
    }
    const prev = oldFam.get(fam.id);
    const prevSha = new Set(prev?.variants.map((v) => v.sha256));
    const newSha = new Set(variants.map((v) => v.sha256));
    summary.push({
      id: fam.id,
      total: variants.length,
      added: variants.filter((v) => !prevSha.has(v.sha256)).length,
      unchanged: variants.filter((v) => prevSha.has(v.sha256)).length,
      removed: [...prevSha].filter((s) => !newSha.has(s)).length,
    });
    // Bei Abruffehlern (--allow-errors) den Altbestand einer Familie nicht durch ein leeres Ergebnis ersetzen.
    if (!variants.length && prev && errors.length) {
      outFamilies.push(prev);
      for (const v of prev.variants)
        files.set(v.file, await readFile(join(outDir, v.file), 'utf8'));
      if (prev.ollama)
        files.set(
          prev.ollama.file,
          await readFile(join(outDir, prev.ollama.file), 'utf8'),
        );
      continue;
    }
    if (variants.length || ollama)
      outFamilies.push({
        id: fam.id,
        name: fam.name,
        match: fam.match,
        variants,
        ollama,
      });
  }

  if (redErrors.length) throw new RedPatternError(redErrors);

  if (opt.only) {
    for (const p of old.families) if (p.id !== opt.only) outFamilies.push(p);
    const ord = new Map(config.families.map((f, i) => [f.id, i]));
    outFamilies.sort((a, b) => (ord.get(a.id) ?? 999) - (ord.get(b.id) ?? 999));
  }
  const changed = summary.some((s) => s.added || s.removed);
  const index: OutIndex = {
    generatedAt: changed || !old.generatedAt ? now : old.generatedAt,
    families: outFamilies,
  };

  let written = false;
  const blocked = (errors.length > 0 && !opt.allowErrors) || opt.dryRun;
  if (!blocked) {
    if (!opt.only) {
      for (const dir of ['templates', 'ollama']) {
        let ex: string[] = [];
        try {
          ex = await readdir(join(outDir, dir));
        } catch {
          /* leer */
        }
        for (const n of ex)
          if (!files.has(`${dir}/${n}`)) await rm(join(outDir, dir, n));
      }
    }
    // Dateien der nicht neu geholten Familien bleiben bei --only erhalten.
    for (const [rel, content] of files) {
      await mkdir(dirname(join(outDir, rel)), { recursive: true });
      await writeFile(join(outDir, rel), content, 'utf8');
    }
    await mkdir(outDir, { recursive: true });
    await writeFile(
      join(outDir, 'index.json'),
      JSON.stringify(index, null, 2) + '\n',
      'utf8',
    );
    written = true;
  }
  const open = hits.filter((h) => !h.approved);
  for (const h of open)
    warnings.push(
      `[${h.id}] ${h.family}/${h.label}: ${h.rule}, Zeile ${h.first}${h.last > h.first ? `–${h.last}` : ''}: ${showLine(h.line.split('\n')[0] as string)} (nur Konvertierer-Quelle: ${h.sources.join(', ')})`,
    );
  const currentKeys = new Set(hits.map((h) => `${h.family}|${h.key}`));
  const handled = new Set(families.map((f) => f.id));
  const stale = reviewedList
    .filter(
      (e) =>
        handled.has(e.family) &&
        !currentKeys.has(`${e.family}|${e.rule}:${e.sha256}`),
    )
    .map(
      (e) =>
        `${e.family}: ${e.rule} ${e.sha256.slice(0, 12)} („${e.note}“) – veraltet, kein Treffer mehr`,
    );
  return {
    index,
    summary,
    errors,
    warnings,
    hits,
    approvedCount: hits.length - open.length,
    stale,
    report: renderReport(hits, now),
    written,
  };
}
