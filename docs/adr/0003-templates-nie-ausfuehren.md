# 0003 – Templates werden nie ausgeführt

Kontext: Jinja-Ausführung ist selbst ein Angriffsweg (SSTI).
Entscheidung: Nur textuelle Prüfung und ein einfacher Tokenizer; kein Rendern, keine Sandbox.
Begründung: Für die Prüfungen nicht nötig; verkleinert die Angriffsfläche.
