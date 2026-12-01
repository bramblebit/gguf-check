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

export function buildModelfile(
  family: RefFamily,
  fileName: string,
): string | null {
  if (!family.ollama || !family.ollama.template) return null;
  const tpl = quoteTemplate(family.ollama.template);
  if (!tpl) return null;
  const from =
    !BLOB_NAME.test(fileName) && SAFE_NAME.test(fileName)
      ? `./${fileName}`
      : './model.gguf';
  const lines: string[] = [];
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
  const base = family.id.replace(/[^a-z0-9._-]/gi, '-');
  const modelfile = buildModelfile(family, fileName);
  return {
    modelfile: modelfile ? { filename: 'Modelfile', content: modelfile } : null,
    jinja: {
      filename: `${base}-${variant.id.replace(/[^a-z0-9._-]/gi, '-')}.jinja`,
      content: variant.template,
    },
  };
}
