import en from './en.json';

export type Messages = Record<string, string>;

let messages: Messages = en;

/** Übersetzt einen Schlüssel; `{name}`-Platzhalter werden ersetzt. Unbekannte Schlüssel werden sichtbar (zum Debuggen). */
export function t(
  key: string,
  params: Record<string, string | number> = {},
): string {
  const raw = messages[key];
  if (raw === undefined) return key;
  return raw.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in params ? String(params[name]) : m,
  );
}

/** Für spätere Sprachen: andere Sprachdatei laden. */
export function setMessages(m: Messages): void {
  messages = m;
}
