import type { Finding } from '../analysis/patterns';
import type { DiffOp } from '../analysis/reference';
import { ruleById } from '../rules';
import { t } from '../i18n';
import { h } from './dom';

export const MAX_LINES = 5000;

interface Span {
  start: number;
  end: number;
  level: 'suspicious' | 'review' | 'known';
  tips: string[];
}

/** Überlappende Treffer zu Abschnitten zusammenfassen. */
export function mergeFindings(findings: readonly Finding[]): Span[] {
  const sorted = findings
    .filter((f) => f.end > f.start)
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const spans: Span[] = [];
  for (const f of sorted) {
    const rule = ruleById(f.ruleId);
    const tip = `${f.known ? `${t('template.known')} ` : ''}${f.ruleId}: ${rule?.explanation ?? ''}`;
    const level = f.known ? 'known' : f.level;
    const last = spans[spans.length - 1];
    if (last && f.start < last.end) {
      last.end = Math.max(last.end, f.end);
      if (level === 'suspicious') last.level = 'suspicious';
      else if (level === 'review' && last.level === 'known')
        last.level = 'review';
      if (!last.tips.includes(tip)) last.tips.push(tip);
    } else {
      spans.push({ start: f.start, end: f.end, level, tips: [tip] });
    }
  }
  return spans;
}

/** Template mit Zeilennummern und markierten Treffern (Hover/Fokus zeigt die Regel-Erklärung). */
export function renderTemplate(
  text: string,
  findings: readonly Finding[],
): HTMLElement {
  const spans = mergeFindings(findings);
  const lines = text.split('\n');
  const root = h('div', {
    class: 'code',
    role: 'region',
    'aria-label': t('template.heading'),
  });
  let offset = 0;
  let si = 0;
  const shown = Math.min(lines.length, MAX_LINES);
  for (let n = 0; n < shown; n++) {
    const line = lines[n] as string;
    const lineStart = offset;
    const lineEnd = offset + line.length;
    const code = h('span', { class: 'code-text' });
    let pos = lineStart;
    while (si < spans.length && (spans[si] as Span).start < lineEnd + 1) {
      const s = spans[si] as Span;
      if (s.end <= lineStart) {
        si++;
        continue;
      }
      const a = Math.max(s.start, lineStart);
      const b = Math.min(s.end, lineEnd);
      if (a > pos) code.append(text.slice(pos, a));
      if (b > a) {
        const mark = h(
          'mark',
          {
            class: `hit hit-${s.level}`,
            tabindex: '0',
            'data-tip': s.tips.join('\n'),
            'aria-label': `${t(`level.${s.level}`)}: ${s.tips.join(' ')}`,
          },
          text.slice(a, b),
        );
        code.append(mark);
        pos = b;
      }
      if (s.end > lineEnd) break; // Treffer läuft in die nächste Zeile weiter
      si++;
    }
    if (pos < lineEnd) code.append(text.slice(pos, lineEnd));
    root.append(
      h(
        'div',
        { class: 'code-line' },
        h(
          'span',
          { class: 'code-no', 'aria-label': t('template.line', { n: n + 1 }) },
          String(n + 1),
        ),
        code,
      ),
    );
    offset = lineEnd + 1;
  }
  if (lines.length > shown)
    root.append(
      h(
        'p',
        { class: 'muted' },
        t('template.truncated', { shown, total: lines.length }),
      ),
    );
  return root;
}

export function renderDiff(ops: readonly DiffOp[]): HTMLElement {
  const root = h('div', { class: 'code diff' });
  const shown = ops.slice(0, MAX_LINES);
  for (const op of shown) {
    const sign = op.kind === 'added' ? '+' : op.kind === 'removed' ? '−' : ' ';
    root.append(
      h(
        'div',
        { class: `code-line diff-${op.kind}` },
        h(
          'span',
          { class: 'code-no', 'aria-label': t(`diff.${op.kind}`) },
          sign,
        ),
        h('span', { class: 'code-text' }, op.text),
      ),
    );
  }
  if (ops.length > shown.length)
    root.append(
      h(
        'p',
        { class: 'muted' },
        t('template.truncated', { shown: shown.length, total: ops.length }),
      ),
    );
  return root;
}
