# 0015 – Eigener Jinja-Lexer statt Kommentar-Maskierung

Kontext: Die textbasierte Kommentar-Maskierung (ADR 0014) ließ sich mit `{{ '{#' }}https://…{{ '#}' }}` umgehen: String-Literale wurden als Kommentar-Grenzen gelesen.

Entscheidung:

- `src/jinja/lexer.ts` zerlegt Templates nach Jinja2-Regeln mit Standard-Delimitern in Tokens (`text`, `raw`, `comment`, `expression`, `statement`, `string`, `name`, `operator`, `number`, `other`, `unknown`). Er wertet nichts aus und liest jedes Zeichen höchstens einmal (linear; 30 MB in unter 2 s). Es gibt bewusst keine Jinja-Bibliothek: Wir brauchen nur die Zerlegung, und eine volle Implementierung wäre groß und könnte etwas ausführen.
- `net-url` und `net-domain` blenden nur Inhalte echter `comment`-Tokens aus (`maskComments`). Alle anderen Regeln prüfen weiter den gesamten Text, auch Kommentare (ADR 0014).
- Kaputte Templates (offenes `{{`, offener String, Kommentar oder `raw`-Block, offene Klammer) ergeben ab der Fehlerstelle ein `unknown`-Token. Die Musterprüfung meldet dann gelb „Template could not be fully parsed“ (Regel `template-unparsed`, nie als „bekannt“ herabgestuft), die übrigen Regeln laufen trotzdem über alles. Ein nicht zerlegbares Template kann gezielt gebaut sein, um Prüfungen zu umgehen.
- Alle Originale der Referenzsammlung müssen ohne `unknown` zerlegbar sein (Test).
- Die bestehenden Textmuster-Regeln (z. B. `cond-in-content`) bleiben unverändert; die Umstellung war nicht nötig.
- Warnkasten: Er nennt nur die tatsächlich vorliegenden Gründe (angehängte Daten, getarnter/doppelter Schlüssel, oder beide).
