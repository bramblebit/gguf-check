import {
  CONCAT_PATTERN,
  DERIVED_RULES,
  KEYWORD_GROUPS,
  RULES,
  ruleById,
  type Rule,
  type RuleLevel,
} from '../rules';
import { check, type CheckResult } from './types';
import type { TemplateEntry } from './keys';
import { structureOf } from '../jinja/lexer';

/** Treffer einer Regel im Template-Text (Zeichenindizes, [start, end)). */
export interface Finding {
  ruleId: string;
  level: RuleLevel;
  start: number;
  end: number;
  text: string;
  /**
   * Gelber Treffer, der unverändert auch im offiziellen Template steht (nur Info, grau).
   * Wird von `applyOfficialContext` gesetzt; rote Treffer bekommen das nie.
   */
  known?: boolean;
  /**
   * Gelber Treffer in einer Zeile, die nur in Konvertierer-Fassungen steht und nicht freigegeben ist:
   * bleibt gelb; Wert = Quelle (Repo). Wird von `applyOfficialContext` gesetzt.
   */
  converter?: string;
}

/**
 * Ersetzt echte Jinja-Kommentare (vom Lexer erkannt, ADR 0015) durch Leerzeichen; Zeilenumbrüche und
 * Indizes bleiben gleich. `{#` in String-Literalen oder Text beginnt keinen Kommentar.
 */
export function maskComments(
  text: string,
  comments: readonly [number, number][] = structureOf(text).comments,
): string {
  if (comments.length === 0) return text;
  const parts: string[] = [];
  let at = 0;
  for (const [s, e] of comments) {
    parts.push(text.slice(at, s), text.slice(s, e).replace(/[^\n]/g, ' '));
    at = e;
  }
  parts.push(text.slice(at));
  return parts.join('');
}

const keywordRules = RULES.filter((r) => KEYWORD_GROUPS.has(r.group));
const INVISIBLE = RULES.find((r) => r.id === 'obf-invisible')
  ?.pattern as RegExp;

/** Obergrenze für Treffer je Regel und Template (Schutz vor präparierten Riesen-Templates). */
export const MAX_FINDINGS_PER_RULE = 200;

function runRule(
  pattern: RegExp,
  text: string,
): { start: number; end: number }[] {
  const re = new RegExp(
    pattern.source,
    pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`,
  );
  const out: { start: number; end: number }[] = [];
  for (const m of text.matchAll(re)) {
    if (m[0].length === 0) continue;
    out.push({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
    if (out.length >= MAX_FINDINGS_PER_RULE) break;
  }
  return out;
}

function matchesOf(rule: Rule, text: string): { start: number; end: number }[] {
  if (rule.find) return rule.find(text).slice(0, MAX_FINDINGS_PER_RULE);
  return runRule(rule.pattern, text);
}

const failed = (): Finding => ({
  ruleId: DERIVED_RULES.scanFailed.id,
  level: DERIVED_RULES.scanFailed.level,
  start: 0,
  end: 0,
  text: '',
});

function hasKeyword(text: string): boolean {
  return keywordRules.some((r) => runRule(r.pattern, text).length > 0);
}

/** Wendet alle Regeln auf den Template-Text an. Reiner Text, keine Auswertung. */
export function scanTemplate(text: string): Finding[] {
  try {
    return scanUnsafe(text);
  } catch {
    // z. B. RangeError bei gigantischen Eingaben: nicht abstürzen, sondern „Review“ melden.
    return [failed()];
  }
}

function scanUnsafe(text: string): Finding[] {
  const findings: Finding[] = [];
  /** Eine Regel, die an gigantischen Eingaben scheitert, ergibt „scan-failed“ statt eines Absturzes. */
  const safe = (rule: Rule, input: string) => {
    try {
      return matchesOf(rule, input);
    } catch {
      findings.push(failed());
      return [];
    }
  };
  const { comments, unknownAt } = structureOf(text);
  const masked = maskComments(text, comments);
  if (unknownAt !== null) {
    // Ein nicht zerlegbares Template ist selbst ein Warnsignal (Spec A3): Regeln laufen trotzdem über alles.
    findings.push({
      ruleId: DERIVED_RULES.unparsed.id,
      level: DERIVED_RULES.unparsed.level,
      start: unknownAt,
      end: Math.min(text.length, unknownAt + 80),
      text: text.slice(unknownAt, unknownAt + 80),
    });
  }
  for (const rule of RULES) {
    for (const m of safe(rule, rule.ignoreComments ? masked : text)) {
      findings.push({
        ruleId: rule.id,
        level: rule.level,
        start: m.start,
        end: m.end,
        text: text.slice(m.start, m.end),
      });
    }
  }

  // Verschleierung 1: aneinandergehängte Zeichenketten ergeben ein gefährliches Schlüsselwort.
  for (const m of safe({ pattern: CONCAT_PATTERN } as Rule, text)) {
    const piece = text.slice(m.start, m.end);
    const joined = [...piece.matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)]
      .map((x) => x[1] ?? x[2] ?? '')
      .join('');
    if (hasKeyword(joined) && !hasKeyword(piece)) {
      findings.push({
        ruleId: DERIVED_RULES.hiddenKeyword.id,
        level: DERIVED_RULES.hiddenKeyword.level,
        start: m.start,
        end: m.end,
        text: piece,
      });
    }
  }

  // Verschleierung 2: Schlüsselwort erscheint erst, wenn unsichtbare Zeichen entfernt werden.
  const map: number[] = [];
  const parts: string[] = [];
  const invisibleRe = new RegExp(INVISIBLE.source, 'u');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (invisibleRe.test(ch)) continue;
    parts.push(ch);
    map.push(i);
  }
  const stripped = parts.join('');
  if (stripped.length !== text.length) {
    for (const rule of keywordRules) {
      for (const m of safe(rule, stripped)) {
        const start = map[m.start] as number;
        const end = (map[m.end - 1] as number) + 1;
        if (end - start !== m.end - m.start) {
          findings.push({
            ruleId: DERIVED_RULES.hiddenKeyword.id,
            level: DERIVED_RULES.hiddenKeyword.level,
            start,
            end,
            text: text.slice(start, end),
          });
        }
      }
    }
  }

  return dedupe(findings).sort((a, b) => a.start - b.start || b.end - a.end);
}

function dedupe(f: Finding[]): Finding[] {
  const seen = new Set<string>();
  return f.filter((x) => {
    const k = `${x.ruleId}:${x.start}:${x.end}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export interface TemplateScan {
  label: string;
  text: string;
  findings: Finding[];
  /** Zusätzlich: Länge deutlich über der Referenz */
  tooLong?: { ratio: number };
  level: 'none' | 'review' | 'suspicious';
}

/** Stufe aus den Treffern; als „bekannt“ markierte (herabgestufte) Treffer zählen nicht. */
export function levelOf(
  findings: readonly Finding[],
  tooLong?: TemplateScan['tooLong'],
): TemplateScan['level'] {
  let level: TemplateScan['level'] = 'none';
  for (const f of findings) {
    if (f.known && f.level === 'review') continue;
    if (f.level === 'suspicious') level = 'suspicious';
    else if (level === 'none') level = 'review';
  }
  if (tooLong && level === 'none') level = 'review';
  return level;
}

export function scanEntry(
  entry: Pick<TemplateEntry, 'label' | 'text'>,
  referenceMaxLength?: number,
): TemplateScan {
  const findings = scanTemplate(entry.text);
  let tooLong: TemplateScan['tooLong'];
  if (referenceMaxLength && entry.text.length > referenceMaxLength * 1.5) {
    tooLong = {
      ratio: Math.round((entry.text.length / referenceMaxLength) * 10) / 10,
    };
  }
  const level = levelOf(findings, tooLong);
  return { label: entry.label, text: entry.text, findings, tooLong, level };
}

/** Prüfung C (Muster) über alle Templates. */
export function summarizePatterns(
  scans: readonly TemplateScan[],
  hasTemplate: boolean,
): CheckResult {
  if (!hasTemplate) return check('none', 'check.patterns.noTemplate');
  const level = scans.some((s) => s.level === 'suspicious')
    ? 'suspicious'
    : scans.some((s) => s.level === 'review')
      ? 'review'
      : 'none';
  const known = scans.reduce(
    (n, s) => n + s.findings.filter((f) => f.known).length,
    0,
  );
  const details: CheckResult['details'] = [];
  for (const s of scans) {
    const byRule = new Map<
      string,
      { id: string; count: number; known: boolean; converter?: string }
    >();
    for (const f of s.findings) {
      const key = `${f.known ? 'k' : f.converter ? 'c' : 'n'}:${f.ruleId}:${f.converter ?? ''}`;
      const e = byRule.get(key) ?? {
        id: f.ruleId,
        count: 0,
        known: !!f.known,
        converter: f.converter,
      };
      e.count++;
      byRule.set(key, e);
    }
    for (const { id, count, known: isKnown, converter } of byRule.values()) {
      const rule = ruleById(id);
      details.push({
        code: isKnown
          ? 'check.patterns.hit.known'
          : converter
            ? 'check.patterns.hit.converter'
            : rule?.level === 'suspicious'
              ? 'check.patterns.hit.suspicious'
              : 'check.patterns.hit.review',
        params: {
          template: s.label,
          rule: id,
          count,
          explanation: rule?.explanation ?? '',
          source: converter ?? '',
        },
      });
    }
    if (s.tooLong)
      details.push({
        code: 'check.patterns.hit.review',
        params: {
          template: s.label,
          rule: 'length',
          count: 1,
          explanation: DERIVED_RULES.length.explanation,
        },
      });
  }
  if (level === 'none') {
    if (known === 0)
      return check('none', 'check.patterns.none', { count: scans.length });
    return check('none', 'check.patterns.noneKnown', { count: known }, details);
  }
  const total = scans.reduce(
    (n, s) =>
      n + s.findings.filter((f) => !f.known).length + (s.tooLong ? 1 : 0),
    0,
  );
  return check(
    level,
    level === 'suspicious'
      ? 'check.patterns.suspicious'
      : 'check.patterns.review',
    { count: total },
    details,
  );
}
