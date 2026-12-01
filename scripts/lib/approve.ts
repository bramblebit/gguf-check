/**
 * Kern von `npm run approve-hit`: findet offene Konvertierer-Treffer in der zuletzt gebauten
 * Referenzsammlung (`src/reference/`, ohne Internet) und trägt eine Freigabe in
 * `scripts/reviewed-hits.json` ein. Rote Treffer sind nie freigebbar.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { scanTemplate } from '../../src/analysis/patterns';
import { locateHit } from '../../src/analysis/context';
import { reviewedKeys, type ReviewedHit } from '../../src/analysis/reviewed';
import type { RefFamily } from '../../src/analysis/reference';
import {
  collectHits,
  hitId,
  sha256,
  showLine,
  type ConverterHit,
  type OutIndex,
} from './update';

export class ApproveError extends Error {}

/** Referenzsammlung von der Platte lesen (Index + Templates). */
export async function loadReference(dir: string): Promise<RefFamily[]> {
  const index = JSON.parse(
    await readFile(join(dir, 'index.json'), 'utf8'),
  ) as OutIndex;
  const out: RefFamily[] = [];
  for (const f of index.families) {
    const variants = [];
    for (const v of f.variants)
      variants.push({
        id: v.id,
        label: v.label,
        sources: v.sources,
        sha256: v.sha256,
        template: await readFile(join(dir, v.file), 'utf8'),
      });
    out.push({
      id: f.id,
      name: f.name,
      match: f.match,
      ollama: null,
      variants,
    });
  }
  return out;
}

/** Alle Treffer (offen und freigegeben) aus Fassungen ohne Hersteller-Quelle. */
export function allHits(
  families: readonly RefFamily[],
  reviewed: readonly ReviewedHit[],
): ConverterHit[] {
  const keys = reviewedKeys(reviewed);
  return families.flatMap((f) =>
    f.variants.flatMap((v) => collectHits(f, f.variants, v.sha256, keys)),
  );
}

/** IDs roter Funde in Fassungen ohne Hersteller-Quelle (nur zur klaren Fehlermeldung). */
function redIds(families: readonly RefFamily[]): Set<string> {
  const ids = new Set<string>();
  for (const f of families)
    for (const v of f.variants) {
      if (v.sources.some((s) => s.type === 'vendor')) continue;
      for (const x of scanTemplate(v.template))
        if (x.level === 'suspicious')
          ids.add(
            hitId(f.id, `${x.ruleId}:${sha256(locateHit(v.template, x).span)}`),
          );
    }
  return ids;
}

export function listOpen(hits: readonly ConverterHit[]): string[] {
  return hits
    .filter((h) => !h.approved)
    .map(
      (h) =>
        `${h.id}  ${h.family}  ${h.label}  ${h.rule}  Zeile ${h.first}${h.last > h.first ? `–${h.last}` : ''}: ${showLine(h.line.split('\n')[0] as string, 120)}`,
    );
}

export interface ApproveResult {
  status: 'added' | 'already';
  entry: ReviewedHit;
}

/** Trägt die Freigabe ein; wirft `ApproveError` bei fehlender Begründung, roten oder unbekannten IDs. */
export async function approve(opt: {
  id: string;
  note: string | null;
  refDir: string;
  reviewedFile: string;
  today?: string;
}): Promise<ApproveResult> {
  if (!opt.note || !opt.note.trim())
    throw new ApproveError('A reason is required: use --note "<reason>".');
  const families = await loadReference(opt.refDir);
  const reviewed = JSON.parse(
    await readFile(opt.reviewedFile, 'utf8'),
  ) as ReviewedHit[];
  const hit = allHits(families, reviewed).find((h) => h.id === opt.id);
  if (!hit) {
    if (redIds(families).has(opt.id))
      throw new ApproveError(
        `Hit ${opt.id} is red (suspicious) and cannot be approved.`,
      );
    throw new ApproveError(
      `Unknown hit ID "${opt.id}". List open hits with: npm run approve-hit -- --list`,
    );
  }
  const sep = hit.key.indexOf(':');
  const entry: ReviewedHit = {
    rule: hit.key.slice(0, sep),
    sha256: hit.key.slice(sep + 1),
    family: hit.family,
    note: opt.note.trim(),
    date: opt.today ?? new Date().toISOString().slice(0, 10),
  };
  if (hit.approved) {
    const prev = reviewed.find(
      (e) => e.rule === entry.rule && e.sha256 === entry.sha256,
    );
    return { status: 'already', entry: prev ?? entry };
  }
  reviewed.push(entry);
  await writeFile(
    opt.reviewedFile,
    JSON.stringify(reviewed, null, 2) + '\n',
    'utf8',
  );
  return { status: 'added', entry };
}
