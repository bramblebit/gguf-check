/* eslint-disable no-misleading-character-class, no-irregular-whitespace -- die Zeichenklassen enthalten absichtlich unsichtbare Zeichen */
import type { MetaEntry } from '../gguf/parser';
import { check, type CheckResult, type Level } from './types';

const TEMPLATE_KEY = 'tokenizer.chat_template';

/** Zero-Width-, Bidi- und weitere unsichtbare Zeichen. */
export const INVISIBLE_RE = /[­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ]/gu;
export const INVISIBLE_TEST_RE = new RegExp(INVISIBLE_RE.source, 'u');
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001F\u007F-\u009F]/u;

/** Einige häufige Verwechslungszeichen (kyrillisch/griechisch) → lateinisch. */
const CONFUSABLES: Record<string, string> = {
  а: 'a',
  е: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  у: 'y',
  х: 'x',
  і: 'i',
  ј: 'j',
  ѕ: 's',
  ԁ: 'd',
  һ: 'h',
  ո: 'n',
  ο: 'o',
  α: 'a',
  ε: 'e',
  ν: 'v',
  τ: 't',
  ι: 'i',
  κ: 'k',
  ρ: 'p',
};

export function normalizeKey(key: string): string {
  const s = key.normalize('NFKC').toLowerCase().replace(INVISIBLE_RE, '');
  // eslint-disable-next-line no-control-regex
  return [...s.replace(/[\u0000-\u001F\u007F-\u009F]/gu, '')]
    .map((c) => CONFUSABLES[c] ?? c)
    .join('');
}

/** Sichtbare Darstellung eines Schlüssels (NUL, Steuer- und unsichtbare Zeichen als \x00 / \\u200b). */
export function escapeKey(key: string): string {
  let out = '';
  for (const ch of key) {
    const cp = ch.codePointAt(0) as number;
    if (cp === 0x5c) out += '\\\\';
    else if (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f))
      out += `\\x${cp.toString(16).padStart(2, '0')}`;
    else if (ch.replace(INVISIBLE_RE, '') === '')
      out += `\\u${cp.toString(16).padStart(4, '0')}`;
    else out += ch;
  }
  return out;
}

/** Exakt gültiger Template-Schlüssel (byte-gleich, keine Sonderzeichen im Namen). */
export function isCleanTemplateKey(key: string): boolean {
  if (key === TEMPLATE_KEY) return true;
  if (!key.startsWith(`${TEMPLATE_KEY}.`)) return false;
  return /^[A-Za-z0-9_.-]+$/.test(key.slice(TEMPLATE_KEY.length + 1));
}

function isTemplateName(n: string): boolean {
  return n === TEMPLATE_KEY || n.startsWith(`${TEMPLATE_KEY}.`);
}

/** Sieht der Schlüssel (auch bei Abschneiden am ersten NUL-Byte, wie es C-Leser tun) wie ein Template-Schlüssel aus? */
export function looksLikeTemplateKey(key: string): boolean {
  const nul = key.indexOf('\u0000');
  return (
    isTemplateName(normalizeKey(key)) ||
    (nul >= 0 && isTemplateName(normalizeKey(key.slice(0, nul))))
  );
}

export interface TemplateEntry {
  /** Lesbarer Schlüsselname (escaped) */
  label: string;
  key: string;
  text: string;
  /** Der Schlüssel ist byte-genau ein regulärer Template-Schlüssel. */
  clean: boolean;
  /** Schlüssel, unter dem llama.cpp-artige Leser den Eintrag sehen (bei NUL abgeschnitten). */
  effectiveKey: string;
}

export interface KeysOutcome {
  result: CheckResult;
  templates: TemplateEntry[];
}

/** Prüfung C (Schlüssel): findet alle Templates und auffällige Schlüssel. */
export function checkKeys(metadata: readonly MetaEntry[]): KeysOutcome {
  const details: CheckResult['details'] = [];
  const templates: TemplateEntry[] = [];
  let level: Level = 'none';
  const seen = new Map<string, number>();

  // Doppelte Schlüssel nach Rohbytes zählen (nicht nach dekodiertem Text).
  const names = new Map<string, string>();
  for (const m of metadata) {
    const raw = Array.from(m.keyBytes, (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('');
    seen.set(raw, (seen.get(raw) ?? 0) + 1);
    names.set(raw, m.key);
  }
  for (const [raw, count] of seen) {
    if (count > 1) {
      level = 'suspicious';
      details.push({
        code: 'check.keys.duplicate',
        params: { key: escapeKey(names.get(raw) ?? ''), count },
      });
    }
  }

  for (const m of metadata) {
    const like = looksLikeTemplateKey(m.key);
    const bad =
      !m.keyValidUtf8 ||
      CONTROL_RE.test(m.key) ||
      INVISIBLE_TEST_RE.test(m.key);
    const clean = isCleanTemplateKey(m.key);
    if (like && !clean) {
      level = 'suspicious';
      const nul = m.key.indexOf('\u0000');
      details.push({
        code: nul >= 0 ? 'check.keys.nulAlias' : 'check.keys.lookalike',
        params: {
          key: escapeKey(m.key),
          visible:
            nul >= 0
              ? escapeKey(m.key.slice(0, nul))
              : escapeKey(normalizeKey(m.key)),
        },
      });
    } else if (bad) {
      level = 'suspicious';
      details.push({
        code: 'check.keys.weirdChars',
        params: { key: escapeKey(m.key) },
      });
    }
    if (like && typeof m.value !== 'string') {
      level = 'suspicious';
      details.push({
        code: 'check.keys.nonString',
        params: { key: escapeKey(m.key) },
      });
    }
    if (like && typeof m.value === 'string' && m.valueValidUtf8 === false) {
      if (level === 'none') level = 'review';
      details.push({
        code: 'check.keys.invalidValue',
        params: { key: escapeKey(m.key) },
      });
    }
    if (like && typeof m.value === 'string') {
      const nul = m.key.indexOf('\u0000');
      templates.push({
        label: escapeKey(m.key),
        key: m.key,
        text: m.value,
        clean,
        effectiveKey: nul >= 0 ? m.key.slice(0, nul) : m.key,
      });
    }
  }

  if (level === 'none') {
    return {
      result: check(
        'none',
        templates.length ? 'check.keys.none' : 'check.keys.noTemplate',
        { count: templates.length },
      ),
      templates,
    };
  }
  return {
    result: check(
      level,
      level === 'suspicious' ? 'check.keys.suspicious' : 'check.keys.review',
      { count: details.length },
      details,
    ),
    templates,
  };
}
