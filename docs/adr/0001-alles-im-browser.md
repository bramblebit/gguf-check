# 0001 – Alles läuft im Browser, kein Upload

Kontext: Modelldateien sind mehrere GB groß; ein Sicherheitstool, das Dateien einsammelt, wäre selbst ein Vertrauensproblem.
Entscheidung: Verarbeitung nur lokal (Web Worker, `Blob.slice()`), CSP `connect-src 'none'`, kein Speichern (kein localStorage/Cookies).
Begründung: Das Versprechen „Datei verlässt den Rechner nicht“ ist technisch überprüfbar.
