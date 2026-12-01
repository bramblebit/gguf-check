# 0011 – Referenzquellen: Commit-Historie und GGUF-Köpfe (ergänzt 0006)

Kontext: Dateien sind mit älteren Template-Fassungen oder von Konvertierern (ggml-org, lmstudio-community, unsloth, Hersteller-GGUF) erzeugt; die Referenz kannte nur den aktuellen Stand je Hersteller-Repo.

Entscheidung: `index.json` führt je Fassung (dedupliziert über den SHA-256 des Template-Texts) mehrere Quellen (`repo`, `path`, `commit`, `date`, `type` = `vendor`/`converter`) und ein automatisch erzeugtes Etikett (Familie + „original release“/„revision“ + Datum). `npm run update-templates` (`scripts/update-templates.ts`, TypeScript über `tsx`, damit der Parser aus `src/gguf/` wiederverwendet wird) holt die Commit-Historie je Hersteller-Repo über die Hugging-Face-API, liest GGUF-Köpfe nur per Range-Request (`src/gguf/remote.ts`, schrittweise wachsende Bereiche) und bricht bei rotem Treffer ab. Die Quellenliste steht in `scripts/sources.json`; GGUF-Repos werden aus den Hersteller-Repos abgeleitet (`<owner>/<Name>-GGUF`) plus explizite Zusätze. Pro GGUF-Repo werden die kleinste und die größte Datei gelesen (Quantisierungen können abweichen).

Begründung: Ein Hersteller-Repo kennt nur die letzte Fassung; die Dateien im Umlauf stammen aus verschiedenen Zeitpunkten. Deduplizierung hält die Sammlung klein. Das Skript braucht Netz, die gebaute Seite nie.
