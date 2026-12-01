import { GgufError, readRange, type BlobLike } from '../gguf/reader';
import { decodeUtf8, parseHeader, sniffMagic } from '../gguf/parser';
import { checkKeys, type TemplateEntry } from './keys';
import { scanEntry, summarizePatterns, type TemplateScan } from './patterns';
import { checkTrailing } from './trailing';
import { applyOfficialContext } from './context';
import {
  compareTemplate,
  detectFamilies,
  identityFromMetadata,
  normalizeTemplate,
  type Comparison,
  type DiffOp,
  type Reference,
  type RefFamily,
} from './reference';
import { buildExports, type ExportFiles } from './export';
import { check, worst, type CheckResult, type Level } from './types';

export type FileKind =
  'gguf' | 'template-file' | 'not-gguf' | 'unsupported' | 'error';

export interface TemplateView extends TemplateScan {
  clean: boolean;
}

export interface FamilyView {
  id: string;
  name: string;
}

export interface FileResult {
  name: string;
  size: number;
  kind: FileKind;
  level: Level;
  /** Fehler-/Hinweistext für Dateien ohne Prüfungen. */
  message?: CheckResult;
  info?: {
    version?: number;
    tensorCount?: number;
    architecture?: string;
    modelName?: string;
    family?: string;
  };
  checks: {
    trailing?: CheckResult;
    keys?: CheckResult;
    patterns?: CheckResult;
    reference?: CheckResult;
  };
  templates: TemplateView[];
  /** Diff zum ähnlichsten Original (pro Template-Label) */
  diffs: { label: string; against: string; ops: DiffOp[] }[];
  exports?: ExportFiles & { family: FamilyView; exportLabel: string };
  /** Tatsächlich gelesene Bytes (Statistik). */
  bytesRead?: number;
}

export type Progress = (
  stage: 'sniff' | 'header' | 'trailing' | 'templates' | 'reference',
) => void;

function finish(r: FileResult): FileResult {
  const levels = [
    r.message?.level,
    ...Object.values(r.checks).map((c) => c?.level),
    ...r.templates.map((t) => t.level),
  ].filter((l): l is Level => !!l);
  r.level = worst(levels);
  return r;
}

function isUtf8Text(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  return decodeUtf8(bytes).valid;
}

function base(name: string, size: number, kind: FileKind): FileResult {
  return {
    name,
    size,
    kind,
    level: 'none',
    checks: {},
    templates: [],
    diffs: [],
  };
}

/** Obergrenze für Template-Dateien (reiner Text); größere Dateien sind keine Templates. */
export const MAX_TEMPLATE_FILE_BYTES = 1 << 20;

export interface AnalyzeOptions {
  /** Prüfung B (Daten hinter dem letzten Tensor) auslassen, z. B. bei Dateiköpfen aus Range-Requests. */
  skipTrailing?: boolean;
}

export async function analyzeFile(
  name: string,
  blob: BlobLike,
  reference: Reference,
  progress: Progress = () => {},
  options: AnalyzeOptions = {},
): Promise<FileResult> {
  progress('sniff');
  const magic = await sniffMagic(blob);
  if (magic.kind === 'other') {
    if (blob.size > 0 && blob.size <= MAX_TEMPLATE_FILE_BYTES) {
      const bytes = await readRange(blob, 0, blob.size);
      if (isUtf8Text(bytes)) {
        const text = decodeUtf8(bytes).text;
        const res = base(name, blob.size, 'template-file');
        progress('templates');
        const scan = scanEntry({ label: name, text });
        res.templates = [{ ...scan, clean: true }];
        res.checks.patterns = summarizePatterns([scan], true);
        res.bytesRead = bytes.length;
        return finish(res);
      }
    }
    const res = base(name, blob.size, 'not-gguf');
    res.message = check('error', 'file.notGguf');
    return finish(res);
  }
  if (magic.kind === 'unsupported') {
    const res = base(name, blob.size, 'unsupported');
    res.message = check(
      'none',
      magic.reason === 'big_endian'
        ? 'file.bigEndian'
        : 'file.unsupportedVersion',
      { version: magic.version },
    );
    return finish(res);
  }

  const res = base(name, blob.size, 'gguf');
  progress('header');
  let header;
  try {
    header = await parseHeader(blob);
  } catch (e) {
    if (e instanceof GgufError) {
      res.kind =
        e.code === 'unsupported_version' || e.code === 'big_endian'
          ? 'unsupported'
          : 'error';
      res.message = check('error', `file.error.${e.code}`, e.params);
      return finish(res);
    }
    throw e;
  }
  res.bytesRead = header.bytesFetched;
  const id = identityFromMetadata(header.metadata);
  res.info = {
    version: header.version,
    tensorCount: header.tensorCount,
    architecture: id.architecture,
    modelName: id.name || id.basename,
  };

  progress('trailing');
  if (!options.skipTrailing) {
    const trailing = await checkTrailing(blob, header);
    res.checks.trailing = trailing.result;
  }

  progress('templates');
  const { result: keyResult, templates } = checkKeys(header.metadata);
  res.checks.keys = keyResult;

  progress('reference');
  const families = detectFamilies(reference, id);
  const maxLen = families.length
    ? Math.max(
        ...families.flatMap((f) => f.variants.map((v) => v.template.length)),
      )
    : undefined;
  const comparisons = families.length
    ? templates.map((t) => compareTemplate(t.text, families))
    : [];
  // Musterfunde im Kontext des Originals bewerten (Spec C); ohne bekannte Familie unverändert.
  const scans = templates.map((t, i) =>
    applyOfficialContext(scanEntry(t, maxLen), comparisons[i]),
  );
  res.templates = scans.map((s, i) => ({
    ...s,
    clean: (templates[i] as TemplateEntry).clean,
  }));
  res.checks.patterns = summarizePatterns(scans, templates.length > 0);
  res.checks.reference = compareAll(
    res,
    templates,
    comparisons,
    families,
    id.architecture,
    name,
  );
  return finish(res);
}

function compareAll(
  res: FileResult,
  templates: TemplateEntry[],
  comparisons: Comparison[],
  families: RefFamily[],
  arch: string,
  fileName: string,
): CheckResult {
  if (templates.length === 0)
    return check('none', 'check.reference.noTemplate');
  if (families.length === 0)
    return check('none', 'check.reference.unknownFamily', {
      architecture: arch || '?',
    });
  // Der „reguläre“ Template-Schlüssel steht im Vordergrund; benannte Varianten werden ebenfalls verglichen.
  const results: { entry: TemplateEntry; cmp: Comparison }[] = templates.map(
    (entry, i) => ({ entry, cmp: comparisons[i] as Comparison }),
  );
  const main =
    results.find(
      (r) =>
        r.entry.effectiveKey === 'tokenizer.chat_template' && r.entry.clean,
    ) ?? results[0];
  const details: CheckResult['details'] = [];
  let level: Level = 'none';
  for (const { entry, cmp } of results) {
    if (cmp.match) {
      details.push({
        code: 'check.reference.matchDetail',
        params: {
          template: entry.label,
          variant: cmp.match.variant.label,
        },
      });
      for (const src of cmp.match.variant.sources) {
        details.push({
          code: 'check.reference.sourceDetail',
          params: {
            repo: src.repo,
            path: src.path,
            commit: src.commit.slice(0, 10),
            date: src.date.slice(0, 10),
            type: src.type,
          },
        });
      }
    } else if (cmp.closest) {
      level = 'review';
      const added = cmp.closest.diff.filter((d) => d.kind === 'added').length;
      const removed = cmp.closest.diff.filter(
        (d) => d.kind === 'removed',
      ).length;
      details.push({
        code: 'check.reference.diffDetail',
        params: {
          template: entry.label,
          variant: cmp.closest.variant.label,
          added,
          removed,
        },
      });
      res.diffs.push({
        label: entry.label,
        against: cmp.closest.variant.label,
        ops: cmp.closest.diff,
      });
    }
  }
  const exportSource = main?.cmp.match ?? main?.cmp.closest;
  if (exportSource) {
    res.info = { ...res.info, family: exportSource.family.name };
    const files = buildExports(
      exportSource.family,
      exportSource.variant,
      fileName,
    );
    res.exports = {
      ...files,
      family: { id: exportSource.family.id, name: exportSource.family.name },
      exportLabel: exportSource.variant.label,
    };
  }
  if (level === 'none') {
    const m = main?.cmp.match;
    // Passt nur zu einer Konvertierer-Fassung (keine Hersteller-Quelle): grau, aber mit Quelle benannt.
    if (m && !m.variant.sources.some((s) => s.type === 'vendor'))
      return check(
        'none',
        'check.reference.matchConverter',
        {
          variant: m.variant.label,
          source: m.variant.sources[0]?.repo ?? '?',
        },
        details,
      );
    return check(
      'none',
      'check.reference.match',
      { variant: m?.variant.label ?? '' },
      details,
    );
  }
  return check(
    'review',
    'check.reference.differs',
    { family: main?.cmp.closest?.family.name ?? families[0]?.name ?? '' },
    details,
  );
}

export { normalizeTemplate };
