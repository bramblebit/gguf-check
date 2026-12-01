import type { RefFamily, RefVariant } from './reference';

const BLOB_NAME = /^sha256[-:][0-9a-f]{64}$/i;
/** Dateinamen, die ohne Anführungszeichen sicher hinter `FROM` stehen können. */
const SAFE_NAME = /^[\w.+-]+$/;

export interface ExportFiles {
  /** `null`, wenn die Familie kein Ollama-Template hat. */
  modelfile: { filename: string; content: string } | null;
  jinja: { filename: string; content: string };
}

/** Go-Template-Text in `"""` einbetten; `"""` im Text würde das Modelfile brechen. */
function quoteTemplate(t: string): string | null {
  return t.includes('"""') ? null : `TEMPLATE """${t}"""`;
}

/** Klein, nur a–z, 0–9 und Bindestriche. */
export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Etikett ohne den Familiennamen davor („Qwen 3 – original release (2025-04)“ → „original release (2025-04)“). */
function shortLabel(family: RefFamily, variant: RefVariant): string {
  const prefix = `${family.name} – `;
  return variant.label.startsWith(prefix)
    ? variant.label.slice(prefix.length)
    : variant.label;
}

/**
 * Dateiname des .jinja-Exports: `<familie>-<etikett>.jinja`. Haben zwei Fassungen der Familie
 * denselben Namen (anderer Inhalt), hängt das SHA-Kürzel an.
 */
export function jinjaFilename(family: RefFamily, variant: RefVariant): string {
  const name = (v: RefVariant) =>
    [slug(family.id), slug(shortLabel(family, v))].filter(Boolean).join('-');
  const mine = name(variant);
  const clash = family.variants.some(
    (v) => v !== variant && v.sha256 !== variant.sha256 && name(v) === mine,
  );
  return `${clash ? `${mine}-${variant.sha256.slice(0, 6)}` : mine}.jinja`;
}

/** Erste Quelle (Hersteller vor Konvertierer) als `repo@commit`. */
function sourceOf(variant: RefVariant): string {
  const src =
    variant.sources.find((s) => s.type === 'vendor') ?? variant.sources[0];
  return src ? `${src.repo}@${src.commit}` : 'unknown';
}

/** Einzeiliger Kommentartext ohne Steuerzeichen. */
/* eslint-disable no-control-regex -- Steuerzeichen sollen hier gerade erfasst werden */
const oneLine = (s: string): string =>
  s.replace(/[\u0000-\u001f\u007f]+/g, ' ');
/* eslint-enable no-control-regex */

export function buildModelfile(
  family: RefFamily,
  variant: RefVariant,
  fileName: string,
): string | null {
  if (!family.ollama || !family.ollama.template) return null;
  const tpl = quoteTemplate(family.ollama.template);
  if (!tpl) return null;
  const from =
    !BLOB_NAME.test(fileName) && SAFE_NAME.test(fileName)
      ? `./${fileName}`
      : './model.gguf';
  const lines: string[] = [
    oneLine(`# Template: ${variant.label}, source: ${sourceOf(variant)}`),
  ];
  if (from !== `./${fileName}`)
    lines.push('# Replace ./model.gguf with the path to the file you checked.');
  lines.push(`FROM ${from}`, tpl);
  const stop = family.ollama.params.stop;
  if (Array.isArray(stop))
    for (const s of stop)
      lines.push(`PARAMETER stop ${JSON.stringify(String(s))}`);
  return `${lines.join('\n')}\n`;
}

export function buildExports(
  family: RefFamily,
  variant: RefVariant,
  fileName: string,
): ExportFiles {
  const modelfile = buildModelfile(family, variant, fileName);
  return {
    modelfile: modelfile ? { filename: 'Modelfile', content: modelfile } : null,
    jinja: {
      filename: jinjaFilename(family, variant),
      content: variant.template,
    },
  };
}

/**
 * Was der Abschnitt „Use a clean template“ zeigt (Spec A):
 * - `warn`: Datei selbst rot (Daten hinter dem letzten Tensor, getarnter/doppelter Schlüssel) –
 *   Warnkasten statt Export, nie Download-Knöpfe;
 * - `export-suspicious`: nur die Musterprüfung ist rot – Export mit gelbem Hinweis;
 * - `export`: wie bisher; `none`: kein Abschnitt.
 */
export type ExportPlan = 'warn' | 'export-suspicious' | 'export' | 'none';

export function exportPlan(r: {
  kind: string;
  checks: {
    trailing?: { level: string };
    keys?: { level: string };
    patterns?: { level: string };
  };
  exports?: unknown;
}): ExportPlan {
  if (
    r.kind === 'gguf' &&
    (r.checks.trailing?.level === 'suspicious' ||
      r.checks.keys?.level === 'suspicious')
  )
    return 'warn';
  if (!r.exports) return 'none';
  return r.checks.patterns?.level === 'suspicious'
    ? 'export-suspicious'
    : 'export';
}

/** Gründe für den roten Warnkasten: nur die tatsächlich vorliegenden (i18n-Schlüssel + Parameter). */
export function warnReasons(r: {
  checks: {
    trailing?: { level: string; params: Record<string, string | number> };
    keys?: { level: string };
  };
}): { code: string; params: Record<string, string> }[] {
  const out: { code: string; params: Record<string, string> }[] = [];
  if (r.checks.trailing?.level === 'suspicious')
    out.push({
      code: 'warn.trailing',
      params: { size: String(r.checks.trailing.params.size ?? '') },
    });
  if (r.checks.keys?.level === 'suspicious')
    out.push({ code: 'warn.keys', params: {} });
  return out;
}
