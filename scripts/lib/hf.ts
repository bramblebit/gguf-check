/** Echte Quellen: Hugging Face (API, Dateien, GGUF-Köpfe per Range-Request) und Ollama-Registry. */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseHeader } from '../../src/gguf/parser';
import { RangeBlob } from '../../src/gguf/remote';
import type { CommitRef, GgufFile, GgufTemplate, Source } from './update';

const HF = 'https://huggingface.co';

export async function http(
  url: string,
  init: RequestInit = {},
  tries = 4,
): Promise<Response> {
  const token = process.env.HF_TOKEN;
  const headers: Record<string, string> = {
    ...(token && url.startsWith(HF)
      ? { Authorization: `Bearer ${token}` }
      : {}),
    ...((init.headers as Record<string, string>) ?? {}),
  };
  let last: Error = new Error('unbekannt');
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, {
        ...init,
        headers,
        signal: AbortSignal.timeout(120_000),
      });
      if (r.status === 429 || r.status >= 500) {
        const wait = Number(r.headers.get('retry-after')) || 1 + i * 2;
        await r.body?.cancel().catch(() => undefined);
        last = new Error(`HTTP ${r.status} für ${url}`);
        await new Promise((res) => setTimeout(res, wait * 1000));
        continue;
      }
      return r;
    } catch (e) {
      last = e as Error;
      await new Promise((res) => setTimeout(res, 500 * (i + 1)));
    }
  }
  throw last;
}

/** fetch für den Range-Leser (mit Wiederholungen, folgt Weiterleitungen). */
export const rangeFetch = (
  url: string,
  init?: { headers?: Record<string, string> },
): Promise<Response> => http(url, { headers: init?.headers });

export class HfSource implements Source {
  constructor(private readonly cacheDir: string | null = null) {}

  private async cached(
    key: string,
    load: () => Promise<string | null>,
  ): Promise<string | null> {
    if (!this.cacheDir) return load();
    const f = join(this.cacheDir, createHash('sha1').update(key).digest('hex'));
    try {
      const v = await readFile(f, 'utf8');
      return v === '\u0000404' ? null : v;
    } catch {
      /* nicht im Cache */
    }
    const v = await load();
    await mkdir(this.cacheDir, { recursive: true });
    await writeFile(f, v ?? '\u0000404', 'utf8');
    return v;
  }

  async searchRepos(author: string, search: string): Promise<string[]> {
    const r = await http(
      `${HF}/api/models?author=${encodeURIComponent(author)}&search=${encodeURIComponent(search)}&limit=300`,
    );
    if (!r.ok) throw new Error(`Suche: HTTP ${r.status}`);
    return ((await r.json()) as { id: string }[]).map((m) => m.id);
  }

  async commits(repo: string): Promise<CommitRef[] | null> {
    const out: CommitRef[] = [];
    for (let p = 0; p < 60; p++) {
      const r = await http(`${HF}/api/models/${repo}/commits/main?p=${p}`);
      if (r.status === 404 || r.status === 401 || r.status === 403)
        return p === 0 ? null : out;
      if (!r.ok) throw new Error(`Commits: HTTP ${r.status}`);
      const page = (await r.json()) as { id: string; date: string }[];
      if (page.length === 0) break;
      out.push(...page.map((c) => ({ id: c.id, date: c.date })));
    }
    return out;
  }

  file(repo: string, commit: string, path: string): Promise<string | null> {
    return this.cached(`${repo}@${commit}/${path}`, async () => {
      const r = await http(`${HF}/${repo}/resolve/${commit}/${path}`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status} für ${repo}/${path}`);
      return new TextDecoder('utf-8').decode(await r.arrayBuffer());
    });
  }

  async listFiles(repo: string): Promise<GgufFile[] | null> {
    const r = await http(`${HF}/api/models/${repo}/tree/main?recursive=true`);
    if (r.status === 404 || r.status === 401 || r.status === 403) return null;
    if (!r.ok) throw new Error(`Dateiliste: HTTP ${r.status}`);
    return (
      (await r.json()) as {
        type: string;
        path: string;
        size: number;
        lfs?: { size: number };
      }[]
    )
      .filter((e) => e.type === 'file')
      .map((e) => ({ path: e.path, size: e.lfs?.size ?? e.size }));
  }

  async ggufTemplate(repo: string, path: string): Promise<GgufTemplate> {
    const r = await http(`${HF}/api/models/${repo}/paths-info/main`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ paths: [path], expand: true }),
    });
    if (!r.ok) throw new Error(`paths-info: HTTP ${r.status}`);
    const info = (
      (await r.json()) as { lastCommit?: { id: string; date: string } }[]
    )[0]?.lastCommit;
    if (!info) throw new Error('kein Commit zur Datei');
    // Template des Dateikopfs im Cache ablegen (Commit macht den Schlüssel eindeutig).
    const t = await this.cached(`gguf:${repo}@${info.id}/${path}`, async () => {
      const blob = await RangeBlob.open(
        `${HF}/${repo}/resolve/${info.id}/${encodeURI(path)}`,
        rangeFetch,
      );
      const header = await parseHeader(blob);
      const m = header.metadata.find(
        (e) => e.key === 'tokenizer.chat_template',
      );
      return typeof m?.value === 'string' ? m.value : null;
    });
    return { template: t, commit: info.id, date: info.date };
  }

  async ollama(model: string, tag: string) {
    const base = `https://registry.ollama.ai/v2/library/${model}`;
    const text = async (url: string, accept?: string) => {
      const r = await http(url, accept ? { headers: { Accept: accept } } : {});
      if (!r.ok) throw new Error(`HTTP ${r.status} für ${url}`);
      return new TextDecoder('utf-8').decode(await r.arrayBuffer());
    };
    const m = JSON.parse(
      await text(
        `${base}/manifests/${tag}`,
        'application/vnd.docker.distribution.manifest.v2+json',
      ),
    ) as { layers: { mediaType: string; digest: string }[] };
    const layer = (t: string) => m.layers.find((l) => l.mediaType === t);
    const tl = layer('application/vnd.ollama.image.template');
    if (!tl) throw new Error('kein Template-Layer');
    const template = await text(`${base}/blobs/${tl.digest}`);
    let params: Record<string, unknown> = {};
    const pl = layer('application/vnd.ollama.image.params');
    if (pl) params = JSON.parse(await text(`${base}/blobs/${pl.digest}`));
    return { template, params, digest: tl.digest };
  }
}
