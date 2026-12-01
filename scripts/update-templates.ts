#!/usr/bin/env tsx
// Holt die Referenzsammlung (Hersteller-Repos samt Commit-Historie, GGUF-Köpfe offizieller Quellen,
// Ollama-Templates) und schreibt sie nach src/reference/.
// Aufruf: tsx scripts/update-templates.ts [--dry-run|--check] [--only=<familie>] [--allow-errors]
//         [--local=<datei.json>] [--out=<verzeichnis>] [--config=<datei.json>] [--no-cache]
// Optional: HF_TOKEN als Umgebungsvariable für zugangsbeschränkte Repos.
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HfSource } from './lib/hf';
import { LocalSource } from './lib/local';
import { RedPatternError, runUpdate, type Config } from './lib/update';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const val = (n: string) =>
  args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null;

const config = JSON.parse(
  await readFile(
    val('config') ?? join(ROOT, 'scripts', 'sources.json'),
    'utf8',
  ),
) as Config;
const localFile = val('local');
const source = localFile
  ? new LocalSource(JSON.parse(await readFile(localFile, 'utf8')))
  : new HfSource(
      flag('no-cache') ? null : join(ROOT, '.cache', 'update-templates'),
    );

try {
  const res = await runUpdate({
    config,
    source,
    outDir: resolve(val('out') ?? join(ROOT, 'src', 'reference')),
    only: val('only'),
    dryRun: flag('dry-run') || flag('check'),
    allowErrors: flag('allow-errors'),
    log: (s) => console.log(s),
  });
  console.log('\nZusammenfassung (Einträge pro Familie):');
  console.log('familie'.padEnd(22), 'gesamt  neu  unverändert  entfernt');
  for (const s of res.summary)
    console.log(
      s.id.padEnd(22),
      String(s.total).padStart(6),
      String(s.added).padStart(4),
      String(s.unchanged).padStart(12),
      String(s.removed).padStart(9),
    );
  const sum = (k: 'total' | 'added' | 'unchanged' | 'removed') =>
    res.summary.reduce((n, s) => n + s[k], 0);
  console.log(
    `\ngesamt: ${sum('total')}, neu: ${sum('added')}, unverändert: ${sum('unchanged')}, entfernt: ${sum('removed')}`,
  );
  if (res.errors.length) {
    console.error(`\n${res.errors.length} Fehler:`);
    for (const e of res.errors) console.error('  - ' + e);
  }
  if (res.warnings.length) {
    console.warn(
      `\n${res.warnings.length} Warnung(en) – gelbe Treffer in Fassungen ohne Hersteller-Quelle:`,
    );
    for (const w of res.warnings) console.warn('  - ' + w);
  }
  console.log(
    res.written ? '\nsrc/reference/ geschrieben.' : '\n(nichts geschrieben)',
  );
  process.exit(res.errors.length && !flag('allow-errors') ? 1 : 0);
} catch (e) {
  console.error(e instanceof RedPatternError ? `\nFEHLER: ${e.message}` : e);
  process.exit(2);
}
