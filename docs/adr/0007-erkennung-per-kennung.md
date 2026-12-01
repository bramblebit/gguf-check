# 0007 – Erkennung an der Dateikennung, Englisch zuerst

Entscheidung: GGUF wird an den ersten 4 Bytes erkannt (nicht an der Endung); UTF-8-Text ohne Kennung ist „Template-Datei“. Alle UI-Texte in `src/i18n/en.json`.
Begründung: Ollama-Blobs haben keine Endung; weitere Sprachen sind nur eine weitere Datei.
