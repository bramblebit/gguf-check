# 0012 – Bei roten Befunden an der Datei kein Export, sondern Warnung

Kontext: Ein Test mit angehängtem Windows-Programm zeigte weiter „Use a clean template“ samt Modelfile. Ein sauberes Template entfernt weder angehängte Daten noch einen getarnten Schlüssel; wer `ollama create` ausführt, kopiert die Datei sogar in Ollamas Blob-Ordner.

Entscheidung:

- Ist „Data after the last tensor“ oder „Template keys“ rot, ersetzt ein roter Warnkasten („Do not use this file“, mit Symbol und Text) den Export-Abschnitt vollständig; keine Download-Knöpfe. Anleitung zum Entfernen (`ollama rm`, LM Studio) und Link zur Hilfe-Seite.
- Ist nur die Musterprüfung rot, bleibt der Export (genau dafür ist er da), bekommt aber oben einen gelben Hinweis.
- Die Entscheidung trifft `exportPlan()` in `src/analysis/export.ts` (reine Funktion, unit-getestet).

Begründung: Ein Export-Knopf würde suggerieren, die Datei sei damit nutzbar. Bei roten Befunden an der Datei selbst gibt es nur einen Rat: nicht benutzen.
