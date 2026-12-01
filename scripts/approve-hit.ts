#!/usr/bin/env tsx
// Gibt einen offenen Konvertierer-Treffer frei (Eintrag in scripts/reviewed-hits.json). Kein Internet nötig.
// Aufruf: tsx scripts/approve-hit.ts --list
//         tsx scripts/approve-hit.ts <id> --note "<Begründung>"
// Optional: --ref=<verzeichnis> --reviewed=<datei.json> (für Tests)
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReviewedHit } from '../src/analysis/reviewed';
import {
  allHits,
  approve,
  ApproveError,
  listOpen,
  loadReference,
} from './lib/approve';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const val = (n: string): string | null => {
  const i = args.findIndex((a) => a === `--${n}`);
  if (i >= 0) {
    const v = args[i + 1] ?? '';
    return v.startsWith('--') ? '' : v;
  }
  return args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null;
};
const refDir = resolve(val('ref') ?? join(ROOT, 'src', 'reference'));
const reviewedFile = resolve(
  val('reviewed') ?? join(ROOT, 'scripts', 'reviewed-hits.json'),
);

try {
  if (args.includes('--list')) {
    const reviewed = JSON.parse(
      await readFile(reviewedFile, 'utf8'),
    ) as ReviewedHit[];
    const open = listOpen(allHits(await loadReference(refDir), reviewed));
    console.log(
      open.length
        ? `${open.length} open hit(s):\n${open.join('\n')}`
        : 'No open hits.',
    );
  } else {
    const noteIdx = args.indexOf('--note');
    const id = args.find(
      (a, i) => !a.startsWith('--') && (noteIdx < 0 || i !== noteIdx + 1),
    );
    if (!id)
      throw new ApproveError(
        'Usage: npm run approve-hit -- <id> --note "<reason>"  |  --list',
      );
    const r = await approve({ id, note: val('note'), refDir, reviewedFile });
    console.log(
      r.status === 'added'
        ? `Approved ${id} (${r.entry.rule}, ${r.entry.family}). Commit scripts/reviewed-hits.json.`
        : `Hit ${id} is already approved (${r.entry.date}: "${r.entry.note}"). Nothing changed.`,
    );
  }
} catch (e) {
  if (e instanceof ApproveError) {
    console.error(`Error: ${e.message}`);
    process.exit(1);
  }
  throw e;
}
