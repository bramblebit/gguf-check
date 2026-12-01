# 0010 – Musterfunde im Kontext des Originals bewerten

Kontext: Offizielle Dateien wurden gelb (`cond-in-content`, Diff zu einer anderen Fassung), obwohl sie sauber sind. Gelb, das man ignorieren lernt, ist wertlos.

Entscheidung:

- Stimmt ein Template exakt mit einem Referenzeintrag überein, sind gelbe Mustertreffer nur Info („also present in the official template“, grau).
- Sonst wird gegen den ähnlichsten Eintrag (wenigste geänderte Zeilen über alle Größen, Fassungen und Quellen) diffed. Gelbe Treffer, die nur in unverändert vorkommenden Zeilen liegen, sind Info; Treffer in hinzugefügten/geänderten Zeilen bleiben gelb.
- Rote Treffer (Shell, SSTI, verschleierte Schlüsselwörter) und rote Schlüsselbefunde werden nie herabgestuft. Kommt ein roter Treffer in einem Referenztemplate vor, bricht `npm run update-templates` ab (die Regel ist dann zu prüfen).
- Zusätzlich bleiben enge Literal-Ausnahmen in `src/rules/` (`<tool_response>`, `<think>`-Idiome) für Templates unbekannter Herkunft.

Begründung: Was unverändert im Original steht, ist kein Angriff; das löst Fehlalarme auch für künftige Fassungen, ohne für jedes Idiom eine Ausnahme zu pflegen. Ein Angreifer kann eine Auslösephrase nicht hinter einer unveränderten Zeile verstecken, weil jede geänderte oder hinzugefügte Zeile weiter bewertet wird.
