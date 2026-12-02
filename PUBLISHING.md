# Veröffentlichen unter bramblebit.github.io/gguf-check

Anleitung für den Betreiber. Die Factory lädt nichts hoch (ADR 0016); Zugangsdaten gehören nicht in den Factory-Container.

**Reihenfolge:** Zuerst `bramblebit.github.io` (Projekt `bramblebit-site`) veröffentlichen, damit die Links auf `https://bramblebit.github.io/impressum.html` und `https://bramblebit.github.io/datenschutz.html` von Anfang an funktionieren.

1. `npm run check-authors` ausführen. Es muss bestehen: alle Commits haben Autor und Committer `Factory <factory@localhost>`. Sonst bricht das Skript mit einer Liste (Hash, Autor, E-Mail) ab; dann nicht hochladen.
2. In der Organisation `bramblebit` ein **öffentliches** Repository `gguf-check` anlegen – ohne README, ohne Lizenz (beides ist schon vorhanden).
3. Remote setzen und `main` pushen:
   ```bash
   git remote add origin https://github.com/bramblebit/gguf-check.git
   git push -u origin main
   ```
   Dafür einen Zugangsschlüssel (Fine-grained Personal Access Token) verwenden, der nur auf `bramblebit/gguf-check` zugreifen darf und nur die Rechte `Contents: Read and write` und `Workflows: Read and write` hat. Den Schlüssel nicht im Repository oder in der Shell-Historie ablegen und nach dem Push löschen.
4. Im Repository unter Settings → Pages als Quelle „GitHub Actions“ wählen.
5. Im Tab „Actions“ prüfen, dass der Workflow „Pages“ grün durchläuft, und die Seite unter `https://bramblebit.github.io/gguf-check/` aufrufen.

Der Workflow „Real files“ (`real.yml`) läuft wöchentlich und manuell. Schlägt er fehl, die Referenzsammlung prüfen (`npm run update-templates`); die Veröffentlichung ist davon nicht betroffen.
