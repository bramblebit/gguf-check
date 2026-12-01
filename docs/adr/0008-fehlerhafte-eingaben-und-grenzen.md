# 0008 – Grenzen und Robustheit gegen präparierte Dateien

Kontext: Eine Sicherheitsseite darf sich nicht durch präparierte Dateien lahmlegen oder ihre Warnungen unterdrücken lassen.
Entscheidung: Parser-Obergrenzen (`LIMITS` in `src/gguf/parser.ts`, u. a. Kopf ≤ 128 MiB, 100 000 Metadaten, 200 000 Tensoren), Treffer je Regel ≤ 200, Regeln mit eigenem linearen Suchlauf statt riskanter RegExp (`obf-blob`), jede Regel einzeln abgesichert (`scan-failed` → Stufe „Review“). Nicht prüfbare Dateien bekommen die neutrale Stufe `error` („Could not check“), niemals „No known patterns“.
Begründung: Prüfung B und Schlüsselprüfung bleiben auch bei gigantischen Templates erhalten; kein irreführender „graue“ Eindruck bei ungeprüften Dateien.
