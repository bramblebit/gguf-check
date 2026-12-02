# Glossar

- **GGUF**: Dateiformat für lokale KI-Modelle (llama.cpp, Ollama, LM Studio): Dateikopf (Metadaten, Tensor-Infos) + Datenbereich (Gewichte).
- **Metadaten**: Schlüssel-Wert-Paare im Dateikopf, z. B. `general.architecture`, `tokenizer.chat_template`.
- **Tensor-Info**: Kopfeintrag mit Name, Form, ggml-Typ und Offset eines Tensors im Datenbereich.
- **Chat-Template**: Jinja2-Programm in den Metadaten, das aus Nachrichten den Text baut, den das Modell liest.
- **Überhang (trailing data)**: Bytes hinter dem Ende des letzten Tensors; von Inferenzprogrammen ignoriert, kann versteckte Dateien enthalten.
- **Getarnter Schlüssel**: Metadaten-Schlüssel, der wie ein Template-Schlüssel aussieht, aber nicht byte-gleich ist (NUL-Byte, unsichtbare Zeichen).
- **Referenzsammlung**: mitgelieferte Original-Templates der Hersteller (`src/reference/`), gegen die verglichen wird.
- **Modellfamilie**: Gruppe von Modellen mit gleichem Original-Template (z. B. Qwen 3).
- **Stufe**: Bewertung einer Prüfung: `suspicious` (rot), `review` (gelb), `none` (grau, „No known patterns“). Es gibt bewusst kein Grün.
- **SSTI**: Server-Side Template Injection; Jinja-Code, der in ungeschützter Umgebung Programmcode ausführt.
- **Template-Datei**: Reine UTF-8-Textdatei ohne GGUF-Kennung (z. B. Ollama-Template-Blob); nur Musterprüfung.
- **Alignment**: `general.alignment` (Standard 32); der Datenbereich beginnt am nächsten Vielfachen hinter den Tensor-Infos.
- **Regel**: Eintrag in `src/rules/` mit ID, Stufe, Erklärung, Beispiel und Muster.
- **Could not check** (Stufe `error`): Datei wurde nicht oder nur teilweise geprüft (keine GGUF-Datei, nicht unterstützt, defekt). Kein Urteil über Sicherheit.

## Referenz-Varianten und Kontextbewertung

- **Fassung / Referenzeintrag**: ein Template-Text der Referenzsammlung, eindeutig über seinen SHA-256; kann mehrere Quellen haben.
- **Quelle (`vendor` / `converter`)**: Fundstelle einer Fassung. `vendor` = Hersteller-Repo, `converter` = offizielle GGUF-Quelle (ggml-org, Hersteller-GGUF, lmstudio-community, unsloth).
- **Etikett**: automatisch erzeugter Name einer Fassung, z. B. „Qwen 3 – original release (2025-04)“.
- **Range-Request**: HTTP-Anfrage nur eines Byte-Bereichs; damit wird der GGUF-Dateikopf gelesen, ohne die Datei zu laden (nur im Update-Skript und in `test:real`).
- **Bekannter Treffer (`known`)**: gelber Mustertreffer, der unverändert im offiziellen Template steht; wird als Info (grau) angezeigt.
- **Beste Übereinstimmung**: der Referenzeintrag mit den wenigsten geänderten Zeilen (hinzugefügt + entfernt) zum geprüften Template.

## Warnung und Freigabe

- **Warnkasten**: roter Kasten „Do not use this file“ statt Export-Abschnitt, wenn Daten hinter dem letzten Tensor oder ein getarnter/doppelter Template-Schlüssel gefunden wurden.
- **Exportplan**: Entscheidung (`warn`, `export-suspicious`, `export`, `none`), was der Export-Abschnitt zeigt.
- **Freigabeliste (`scripts/reviewed-hits.json`)**: vom Betreiber gelesene, als harmlos eingestufte Konvertierer-Treffer (Regel-ID + SHA-256 der Fundzeile).
- **Prüfbericht**: `reports/konvertierer-treffer.md`, vom Update-Skript erzeugt; alle Treffer aus Konvertierer-Fassungen mit Zeile und Kontext.
- **Veraltete Freigabe**: Eintrag der Freigabeliste, zu dem es keinen Treffer mehr gibt.
- **Treffer-ID**: 8 Zeichen eines SHA-256 aus Familie, Regel und Zeilen-SHA; steht im Prüfbericht und in der Update-Ausgabe, wird von `npm run approve-hit` verwendet.
- **Jinja-Lexer**: `src/jinja/lexer.ts`; zerlegt ein Template in Tokens, ohne etwas auszuwerten (ADR 0015).
- **Token**: Abschnitt des Templates mit Art (`text`, `comment`, `string`, …) und Start/Ende (Offset, Zeile, Spalte).
- **`unknown`-Token**: Rest ab der Stelle, an der sich das Template nicht mehr zerlegen lässt; führt zu gelb „Template could not be fully parsed“.
- **Unterpfad (`base`)**: `/gguf-check/`; Präfix aller Ressourcen-URLs im Produktions-Build (ADR 0016).
- **Zentrales Impressum**: Impressum und Datenschutzhinweis auf `bramblebit.github.io`, verlinkt aus Footer und About-Seite.
- **check-authors**: `npm run check-authors`; prüft, dass alle Commits von `Factory <factory@localhost>` stammen.
