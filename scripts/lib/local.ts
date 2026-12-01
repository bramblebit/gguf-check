/** Lokale Quelle für Tests (`--local=<datei.json>`): kein Netzwerkzugriff. */
import type { CommitRef, GgufFile, GgufTemplate, Source } from './update';

export interface LocalData {
  /** `"<autor>|<suchbegriff>"` -> Repos */
  search?: Record<string, string[]>;
  /** Repo -> Commits (neueste zuerst) mit Dateien */
  repos: Record<
    string,
    { id: string; date: string; files: Record<string, string> }[]
  >;
  /** Repo -> GGUF-Dateien mit eingebettetem Template */
  gguf?: Record<
    string,
    {
      path: string;
      size: number;
      template: string | null;
      commit: string;
      date: string;
    }[]
  >;
  ollama?: Record<
    string,
    { template: string; params?: Record<string, unknown>; digest?: string }
  >;
}

export class LocalSource implements Source {
  constructor(private readonly d: LocalData) {}
  async searchRepos(author: string, search: string) {
    return this.d.search?.[`${author}|${search}`] ?? [];
  }
  async commits(repo: string): Promise<CommitRef[] | null> {
    return this.d.repos[repo]?.map((c) => ({ id: c.id, date: c.date })) ?? null;
  }
  async file(repo: string, commit: string, path: string) {
    return (
      this.d.repos[repo]?.find((c) => c.id === commit)?.files[path] ?? null
    );
  }
  async listFiles(repo: string): Promise<GgufFile[] | null> {
    const g = this.d.gguf?.[repo];
    return g ? g.map((f) => ({ path: f.path, size: f.size })) : null;
  }
  async ggufTemplate(repo: string, path: string): Promise<GgufTemplate> {
    const f = this.d.gguf?.[repo]?.find((x) => x.path === path);
    if (!f) throw new Error('Datei fehlt');
    return { template: f.template, commit: f.commit, date: f.date };
  }
  async ollama(model: string, tag: string) {
    const o = this.d.ollama?.[`${model}:${tag}`];
    if (!o) throw new Error('kein Ollama-Eintrag');
    return {
      template: o.template,
      params: o.params ?? {},
      digest: o.digest ?? 'sha256:local',
    };
  }
}
