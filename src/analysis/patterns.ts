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

/** Treffer einer Regel im Template-Text (Zeichenindizes, [start, end)). */
export interface Finding {
  ruleId: string;
  level: RuleLevel;
  start: number;
  end: number;
  text: string;
}

/** Ersetzt Jinja-Kommentare `{# … #}` durch Leerzeichen (Zeilenumbrüche bleiben, Indizes bleiben gleich). */
export function maskComments(text: string): string {
  return text.replace(/\{#[\s\S]*?#\}/g, (m) => m.replace(/[^\n]/g, ' '));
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
  const masked = maskComments(text);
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

export function scanEntry(
  entry: Pick<TemplateEntry, 'label' | 'text'>,
  referenceMaxLength?: number,
): TemplateScan {
  const findings = scanTemplate(entry.text);
  let level: TemplateScan['level'] = 'none';
  for (const f of findings) {
    if (f.level === 'suspicious') level = 'suspicious';
    else if (level === 'none') level = 'review';
  }
  let tooLong: TemplateScan['tooLong'];
  if (referenceMaxLength && entry.text.length > referenceMaxLength * 1.5) {
    tooLong = {
      ratio: Math.round((entry.text.length / referenceMaxLength) * 10) / 10,
    };
    if (level === 'none') level = 'review';
  }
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
  if (level === 'none')
    return check('none', 'check.patterns.none', { count: scans.length });
  const details: CheckResult['details'] = [];
  for (const s of scans) {
    const byRule = new Map<string, number>();
    for (const f of s.findings)
      byRule.set(f.ruleId, (byRule.get(f.ruleId) ?? 0) + 1);
    for (const [id, count] of byRule) {
      const rule = ruleById(id);
      details.push({
        code:
          rule?.level === 'suspicious'
            ? 'check.patterns.hit.suspicious'
            : 'check.patterns.hit.review',
        params: {
          template: s.label,
          rule: id,
          count,
          explanation: rule?.explanation ?? '',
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
  const total = scans.reduce(
    (n, s) => n + s.findings.length + (s.tooLong ? 1 : 0),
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
