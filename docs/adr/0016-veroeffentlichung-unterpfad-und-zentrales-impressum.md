# 0016 – Veröffentlichung unter Unterpfad, zentrales Impressum, kein Upload durch die Factory

Kontext: gguf-check wird als `https://bramblebit.github.io/gguf-check/` veröffentlicht. Impressum und Datenschutz liegen zentral unter `https://bramblebit.github.io/`.

Entscheidungen:

- **Unterpfad:** `base` ist im Build `/gguf-check/`, im Dev-Server `/`. E2E-Tests laufen gegen `vite preview` unter dem Unterpfad; Navigation ist hashbasiert und damit pfadunabhängig.
- **Zentrales Impressum statt eigener Seite:** Pflege an einer Stelle für alle bramblebit-Projekte. gguf-check verlinkt nur (`<a href>`); die CSP bleibt unverändert (`default-src 'none'`, `connect-src 'none'`). Der Build-Test erlaubt Hostnamen `bramblebit.github.io`, `github.com`, `docs.github.com`.
- **`test:real` blockiert die Veröffentlichung nicht:** eigener Workflow `real.yml` (wöchentlich, manuell); externe Dienste (Hugging Face, Ollama) entscheiden nicht über die Verfügbarkeit der Seite. Ein Fehlschlag ist ein Hinweis, die Referenzsammlung zu prüfen.
- **Kein Hochladen durch die Factory:** Zugangsdaten zu GitHub gehören nicht in den Container. `npm run check-authors` stellt vorher sicher, dass die Historie keine persönlichen Daten enthält; Schritte stehen in `PUBLISHING.md`.
- Der frühere kombinierte Workflow `ci.yml` entfällt (ersetzt durch `pages.yml`); Pull-Requests lösen keinen Workflow mehr aus, da die Spezifikation nur Push auf `main` und manuellen Start nennt.
