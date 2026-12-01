export type Level = 'none' | 'error' | 'review' | 'suspicious';

export const LEVEL_RANK: Record<Level, number> = {
  none: 0,
  error: 1,
  review: 2,
  suspicious: 3,
};

export function worst(levels: readonly Level[]): Level {
  return levels.reduce<Level>(
    (a, b) => (LEVEL_RANK[b] > LEVEL_RANK[a] ? b : a),
    'none',
  );
}

export type Params = Record<string, string | number>;

/** Ergebnis einer Prüfung. `code` ist ein Schlüssel in en.json, `params` die Platzhalter. */
export interface CheckResult {
  level: Level;
  code: string;
  params: Params;
  /** Zusatzzeilen (i18n-Schlüssel + Parameter) für den aufklappbaren Bereich. */
  details: { code: string; params: Params }[];
}

export function check(
  level: Level,
  code: string,
  params: Params = {},
  details: CheckResult['details'] = [],
): CheckResult {
  return { level, code, params, details };
}
