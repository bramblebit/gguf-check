# 0004 – Eigener GGUF-Parser

Kontext: Doppelte und getarnte Schlüssel (NUL-Byte, Zero-Width) müssen byte-genau sichtbar sein.
Entscheidung: Eigener Parser auf `Blob.slice()`; Schlüssel als Rohbytes + dekodierter String, Einträge als Liste statt Map.
Begründung: Bibliotheken normalisieren oder überschreiben doppelte Schlüssel.
