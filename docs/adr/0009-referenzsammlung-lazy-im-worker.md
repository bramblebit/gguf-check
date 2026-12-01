# 0009 – Referenzsammlung als eigener Chunk, im Worker nachgeladen

Kontext: Mit allen Größen, früheren Fassungen und GGUF-Quellen wächst die Sammlung auf mehrere Hundert Templates. Der erste Seitenaufruf darf höchstens 300 KB gzip laden.

Entscheidung: `src/reference/load.ts` (bindet Templates per `import.meta.glob` ein) wird ausschließlich per dynamischem `import()` im Web Worker geladen, erst bei der ersten Prüfung. Vite legt alles unter `src/reference/` per `manualChunks` in einen eigenen Chunk `reference-*.js`. Der Chunk kommt aus der eigenen Seite (`script-src 'self'`), `connect-src 'none'` bleibt unverändert; es gibt keinen Netzwerkzugriff nach außen. Der Webserver liefert ihn komprimiert aus (GitHub Pages: gzip). `tests/build.test.ts` misst die gzip-Größe aller Dateien außer dem Referenz-Chunk (Grenze 300 KB) und prüft, dass `index.html` den Chunk nicht einbindet.

Begründung: Kein eigenes Kompressionsformat und keine Laufzeit-Entpackung nötig; Templates bleiben als Einzeldateien im Git diff-bar (ADR 0006). Lazy-Load hält den ersten Aufruf klein, die Sammlung wird nur geladen, wenn tatsächlich geprüft wird.
