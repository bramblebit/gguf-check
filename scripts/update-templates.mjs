#!/usr/bin/env node
// Holt die Original-Chat-Templates (HF + Ollama) und schreibt sie nach src/reference/.
// Aufruf: node scripts/update-templates.mjs [--dry-run|--check] [--only=<familie>]
// Optional: HF_TOKEN als Umgebungsvariable für zugangsbeschränkte Repos.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = join(ROOT, 'scripts', 'sources.json');
const OUT = join(ROOT, 'src', 'reference');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run') || args.includes('--check');
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7) || null;

const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const headers = process.env.HF_TOKEN
  ? { Authorization: `Bearer ${process.env.HF_TOKEN}` }
  : {};

async function http(url, opts = {}, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, {
        ...opts,
        headers: { ...headers, ...(opts.headers || {}) },
      });
      if (r.status >= 500 || r.status === 429)
        throw new Error(`HTTP ${r.status}`);
      if (!r.ok) throw new Error(`HTTP ${r.status} für ${url}`);
      return r;
    } catch (e) {
      last = e;
      if (/HTTP 4\d\d für/.test(e.message)) break; // 4xx nicht wiederholen
      await new Promise((res) => setTimeout(res, 500 * (i + 1)));
    }
  }
  throw last;
}
const text = async (url, opts) =>
  new TextDecoder('utf-8').decode(await (await http(url, opts)).arrayBuffer());

function extractTemplate(path, body) {
  if (!path.endsWith('.json')) return body; // .jinja roh, byte-genau
  const ct = JSON.parse(body).chat_template;
  if (typeof ct === 'string') return ct;
  if (Array.isArray(ct)) {
    const d = ct.find((e) => e && e.name === 'default');
    if (d && typeof d.template === 'string') return d.template;
    throw new Error('chat_template-Liste ohne "default"-Eintrag');
  }
  throw new Error('kein chat_template-Feld in ' + path);
}

async function fetchVariant(v) {
  const rev = JSON.parse(
    await text(
      `https://huggingface.co/api/models/${v.repo}/revision/${encodeURIComponent(v.ref || 'main')}`,
    ),
  );
  const commit = rev.sha;
  if (!/^[0-9a-f]{40}$/.test(commit || ''))
    throw new Error('ungültiger Commit-Hash: ' + commit);
  const body = await text(
    `https://huggingface.co/${v.repo}/resolve/${commit}/${v.path}`,
  );
  const template = extractTemplate(v.path, body);
  if (!template.trim()) throw new Error('leeres Template');
  return { template, commit };
}

async function fetchOllama(o) {
  const base = `https://registry.ollama.ai/v2/library/${o.model}`;
  const m = JSON.parse(
    await text(`${base}/manifests/${o.tag}`, {
      headers: {
        Accept: 'application/vnd.docker.distribution.manifest.v2+json',
      },
    }),
  );
  const layer = (t) => m.layers.find((l) => l.mediaType === t);
  const tl = layer('application/vnd.ollama.image.template');
  if (!tl) throw new Error('kein Template-Layer');
  const template = await text(`${base}/blobs/${tl.digest}`);
  let params = {};
  const pl = layer('application/vnd.ollama.image.params');
  if (pl) params = JSON.parse(await text(`${base}/blobs/${pl.digest}`));
  return { template, params, digest: tl.digest };
}

async function pool(items, n, fn) {
  const q = [...items];
  await Promise.all(
    Array.from({ length: n }, async () => {
      for (let it; (it = q.shift());) await fn(it);
    }),
  );
}

const cfg = JSON.parse(await readFile(SOURCES, 'utf8'));
let old = { families: [] };
try {
  old = JSON.parse(await readFile(join(OUT, 'index.json'), 'utf8'));
} catch {
  /* ignorieren */
}
const oldFam = new Map(old.families.map((f) => [f.id, f]));
const now = new Date().toISOString();
const errors = [];
const report = [];
const files = new Map(); // relativer Pfad -> Inhalt

const families = cfg.families.filter((f) => !only || f.id === only);
const jobs = [];
for (const f of families) {
  f.fetched = f.variants.map(() => null);
  f.variants.forEach((v, i) => jobs.push({ kind: 'hf', f, v, i }));
  if (f.ollama) jobs.push({ kind: 'ollama', f });
}
await pool(jobs, 8, async (j) => {
  try {
    if (j.kind === 'hf') j.f.fetched[j.i] = await fetchVariant(j.v);
    else j.f.ollamaData = await fetchOllama(j.f.ollama);
  } catch (e) {
    errors.push(
      `${j.f.id}/${j.kind === 'hf' ? `${j.v.id} (${j.v.repo}/${j.v.path})` : `ollama ${j.f.ollama.model}:${j.f.ollama.tag}`}: ${e.message}`,
    );
  }
});

const outFamilies = [];
for (const f of families) {
  const prev = oldFam.get(f.id);
  const variants = [];
  const bySha = new Map();
  f.variants.forEach((v, i) => {
    const r = f.fetched[i];
    if (!r) return;
    const sha = sha256(r.template);
    const same = bySha.get(sha);
    if (same) {
      same.label += ` = ${v.label}`;
      same.source.note = [same.source.note, `identisch: ${v.repo}`]
        .filter(Boolean)
        .join(' | ');
      report.push(['gleich ', `${f.id}/${v.id} -> ${same.id} (dedupliziert)`]);
      return;
    }
    const pv = prev?.variants.find((p) => p.id === v.id);
    const unchanged = pv && pv.sha256 === sha && pv.source.commit === r.commit;
    const entry = {
      id: v.id,
      label: v.label,
      file: `templates/${f.id}--${v.id}.jinja`,
      source: {
        repo: v.repo,
        path: v.path,
        commit: r.commit,
        fetchedAt: unchanged ? pv.source.fetchedAt : now,
        ...(v.note ? { note: v.note } : {}),
      },
      sha256: sha,
    };
    bySha.set(sha, entry);
    variants.push(entry);
    files.set(entry.file, r.template);
    report.push([
      !pv ? 'neu    ' : pv.sha256 !== sha ? 'GEÄNDERT' : 'ok     ',
      `${f.id}/${v.id}${pv && pv.source.commit !== r.commit && pv.sha256 === sha ? ' (neuer Commit, Text gleich)' : ''}`,
    ]);
  });
  let ollama = null;
  if (f.ollama && f.ollamaData) {
    const d = f.ollamaData;
    const sha = sha256(d.template);
    const po = prev?.ollama;
    const unchanged = po && po.sha256 === sha && po.digest === d.digest;
    ollama = {
      model: f.ollama.model,
      tag: f.ollama.tag,
      digest: d.digest,
      file: `ollama/${f.id}.tmpl`,
      params: d.params,
      fetchedAt: unchanged ? po.fetchedAt : now,
      sha256: sha,
    };
    files.set(ollama.file, d.template);
    report.push([
      !po ? 'neu    ' : po.sha256 !== sha ? 'GEÄNDERT' : 'ok     ',
      `${f.id}/ollama ${f.ollama.model}:${f.ollama.tag}`,
    ]);
  }
  if (variants.length || ollama)
    outFamilies.push({
      id: f.id,
      name: f.name,
      match: f.match,
      variants,
      ollama,
    });
}

// Bei --only die übrigen Familien aus dem alten Index übernehmen
if (only) {
  for (const p of old.families) if (p.id !== only) outFamilies.push(p);
  const ord = new Map(cfg.families.map((f, i) => [f.id, i]));
  outFamilies.sort((a, b) => (ord.get(a.id) ?? 999) - (ord.get(b.id) ?? 999));
}

for (const [s, msg] of report) console.log(`${s}  ${msg}`);
const cnt = (s) => report.filter((r) => r[0].trim() === s).length;
console.log(
  `\nneu: ${cnt('neu')}, geändert: ${cnt('GEÄNDERT')}, unverändert: ${cnt('ok')}, dedupliziert: ${cnt('gleich')}`,
);

if (errors.length) {
  console.error(`\n${errors.length} Fehler:`);
  for (const e of errors) console.error('  - ' + e);
}

const changed = report.some((r) => /neu|GEÄNDERT/.test(r[0]));
const index = {
  generatedAt: changed || !old.generatedAt ? now : old.generatedAt,
  families: outFamilies,
};

if (dryRun) {
  console.log('\n(--dry-run: nichts geschrieben)');
} else if (errors.length && !old.families.length) {
  console.error(
    '\nIndex wird wegen Fehlern ohne Vorbestand nicht geschrieben.',
  );
} else {
  if (!only) {
    // Stale Dateien entfernen (nur bei vollständigem Lauf ohne Fehler)
    if (!errors.length) {
      for (const dir of ['templates', 'ollama']) {
        let ex = [];
        try {
          ex = await readdir(join(OUT, dir));
        } catch {
          /* ignorieren */
        }
        for (const n of ex)
          if (!files.has(`${dir}/${n}`)) await rm(join(OUT, dir, n));
      }
    }
  }
  for (const [rel, content] of files) {
    await mkdir(dirname(join(OUT, rel)), { recursive: true });
    await writeFile(join(OUT, rel), content, 'utf8');
  }
  await writeFile(
    join(OUT, 'index.json'),
    JSON.stringify(index, null, 2) + '\n',
    'utf8',
  );
  console.log(
    `\n${files.size} Dateien + index.json nach src/reference/ geschrieben.`,
  );
}
process.exit(errors.length ? 1 : 0);
