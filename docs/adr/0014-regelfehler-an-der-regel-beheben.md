# 0014 – Regelfehler an der Regel beheben, nicht per Freigabe

Kontext: Der Dry-Run meldete vier offene Konvertierer-Treffer; drei davon waren Fehler der Regeln.

Entscheidung:

- Eine Freigabe (ADR 0013) wirkt nur für genau eine Zeile. Regelfehler werden deshalb in `src/rules/` behoben, jeweils mit Kommentar und Positiv-/Negativ-Tests (`tests/regel-korrekturen.test.ts`).
- `net-url` ignoriert Jinja-Kommentare (`ignoreComments`). Alle anderen Regeln, vor allem Shell, SSTI und Verschleierung, prüfen Kommentare weiter: Eine Quellenangabe ist harmlos, Befehle oder Verschleierung im Kommentar bleiben ein Warnsignal.
- `cond-in-content`: Ausnahme für `'<tool_response>' in …` und `'</tool_response>' in …` (nur diese Literale); `{% for x in message.content %}` löst nicht aus, eine Bedingung auf `block.text` / `block['text']` dagegen schon.
- Freigaben nur mit Begründung: `npm run approve-hit -- <id> --note "…"`; ohne Notiz Abbruch, rote Treffer nie freigebbar. Die ID ist ein 8-stelliger Hash aus Familie, Regel und Zeilen-SHA.

Bekannte Grenze: Die Kommentar-Maskierung ist textbasiert. Ein Kommentar-Start in einem String-Literal (`'{#'` … `'#}'`) kann eine URL dazwischen für `net-url` (und `net-domain`) verdecken. Rote Regeln sind davon nicht betroffen, da sie Kommentare nicht maskieren.

Hinweis: Die bekannte Grenze der textbasierten Maskierung ist mit ADR 0015 (Lexer) behoben.
