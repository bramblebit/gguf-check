# gguf-check

Statische Webseite (nur Browser, kein Upload), die GGUF-Modelldateien auf (B) Daten hinter dem letzten Tensor
und (C) getarnte/doppelte Template-Schlüssel sowie verdächtige Muster im Chat-Template prüft und (D) das
Template mit einer Referenzsammlung der Original-Templates vergleicht. Spezifikation: `.factory/spec.md`.

## Tech-Stack

TypeScript (strict), Vite, Vitest, ESLint + Prettier, Playwright (E2E). Kein UI-Framework. Eigener GGUF-Parser.

## Befehle

- `npm install` – Abhängigkeiten
- `npm run dev` – Dev-Server
- `npm run fixtures` – erzeugt `tests/fixtures/*.gguf` (nicht eingecheckt)
- `npm test` – Unit-Tests (Vitest; erzeugt Fixtures selbst bei Bedarf)
- `npm run test:e2e` – Playwright (braucht `npm run build` und `npx playwright install chromium`)
- `npm run lint` – ESLint + Prettier-Check; `npm run format` formatiert
- `npm run build` – Typecheck + statischer Build nach `dist/` (Unterpfad `/gguf-check/`, auch für `vite preview`; ADR 0016)
- `npm run check-authors` – prüft vor dem Hochladen, dass alle Commits von `Factory <factory@localhost>` stammen (siehe `PUBLISHING.md`)
- `npm run update-templates` – Referenzsammlung `src/reference/` neu holen (Internet nötig)

## Struktur

- `src/gguf/` Parser, ggml-Typtabelle, Prüfung B · `src/analysis/` Schlüssel-, Muster-, Familien-, Diff-, Export-Logik
- `src/rules/` Musterregeln (kommentiert, erweiterbar) · `src/reference/` generierte Referenzsammlung (nicht von Hand ändern)
- `src/worker/` Web Worker · `src/ui/` DOM-Code · `src/i18n/en.json` alle sichtbaren Texte

## Regeln

- Niemals eine ganze Datei laden: nur `Blob.slice()`. Nie Templates ausführen/rendern.
- Kein Grün, kein Urteil „safe“. Stufen: `suspicious` (rot), `review` (gelb), `none` (grau).
- Alle UI-Texte über `t('key')` aus `en.json`; keine festen Texte im Code (Test erzwingt das).
- Keine Netzwerkzugriffe zur Laufzeit; CSP `connect-src 'none'`. Keine externen Ressourcen.
- Neue Abhängigkeiten nur MIT/BSD/Apache und begründet. Commit-Nachrichten und Doku intern auf Deutsch, UI/README englisch.
- Neue Fachbegriffe → `docs/glossar.md`, neue Entscheidungen → `docs/adr/`.
