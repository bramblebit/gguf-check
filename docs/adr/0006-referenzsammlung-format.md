# 0006 – Referenzsammlung als Ordner mit .jinja-Dateien + index.json

Entscheidung: `src/reference/index.json` (Familie, Match-Hinweise, Varianten mit Quelle, Commit, Abrufdatum, SHA-256), Templates in `templates/*.jinja`, Ollama-Templates in `ollama/*.tmpl`. Erzeugt von `npm run update-templates` aus `scripts/sources.json`; beim Build per `import.meta.glob` eingebunden.
Begründung: Templates bleiben byte-genau und diff-bar im Git; neue Familien ohne Codeänderung.
