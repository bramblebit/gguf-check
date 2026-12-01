import index from './index.json';
import type { Reference } from '../analysis/reference';

const jinja = import.meta.glob('./templates/*.jinja', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const tmpl = import.meta.glob('./ollama/*.tmpl', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/**
 * Referenzsammlung, beim Build eingebunden (siehe ADR 0006).
 * Dieses Modul darf nur per dynamischem `import()` aus dem Worker geladen werden (ADR 0009),
 * damit die Sammlung nicht im ersten Seitenaufruf steckt.
 */
export function loadReference(): Reference {
  type RawFamily = (typeof index.families)[number];
  return {
    generatedAt: index.generatedAt,
    families: (index.families as RawFamily[]).map((f) => ({
      id: f.id,
      name: f.name,
      match: f.match,
      variants: f.variants.map((v) => ({
        id: v.id,
        label: v.label,
        sources: v.sources as Reference['families'][number]['variants'][number]['sources'],
        sha256: v.sha256,
        template: jinja[`./${v.file}`] ?? '',
      })),
      ollama: f.ollama
        ? {
            model: f.ollama.model,
            tag: f.ollama.tag,
            params: f.ollama.params as Record<string, unknown>,
            template: tmpl[`./${f.ollama.file}`] ?? '',
          }
        : null,
    })),
  };
}
