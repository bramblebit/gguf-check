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
