# 0013 – Konvertierer-Treffer nur nach menschlicher Freigabe herabstufen

Kontext: ADR 0010 stuft gelbe Treffer in Zeilen herab, die unverändert in der Referenz stehen. Reine Konvertierer-Fassungen (unsloth, lmstudio-community, Hersteller-GGUF ohne passendes Hersteller-Template) enthalten selbst gelbe Treffer, die nie ein Mensch gelesen hat.

Entscheidung (ergänzt ADR 0010):

- Zeile steht unverändert in einer Fassung der Familie **mit Hersteller-Quelle** → Info (grau), wie bisher.
- Zeile steht nur in Fassungen **ohne Hersteller-Quelle** → nur grau, wenn (Regel-ID, SHA-256 der normalisierten Fundzeile) in `scripts/reviewed-hits.json` steht. Sonst bleibt der Treffer gelb („Also present in a converter's template (<Quelle>), not yet reviewed“).
- Exakte Übereinstimmung mit einer reinen Konvertierer-Fassung: Vergleich grau („Matches template from <Quelle>“), Musterprüfung für nicht freigegebene Treffer gelb.
- Rot wird nie herabgestuft.
- Die Freigabeliste startet leer (`[]`); sie füllt der Betreiber nach dem Lesen von `reports/konvertierer-treffer.md`, das `npm run update-templates` bei jedem Lauf (auch `--dry-run`) schreibt. Nicht mehr zutreffende Einträge meldet das Skript als „veraltet“.
- Der SHA-256 wird im Browser synchron berechnet (`src/analysis/sha256.ts`, keine Abhängigkeit); ein Test vergleicht ihn mit `node:crypto`. Mehrzeilige Treffer werden über den Zeilenblock gehasht (Zeilen mit `\n` verbunden).
- Im Bericht stehen nur Treffer, deren Zeile in keiner Hersteller-Fassung der Familie vorkommt – nur diese brauchen eine Freigabe.

Begründung: Konvertierer sind vertrauenswürdige Quellen, ihre Templates weichen aber von den Hersteller-Templates ab. Was kein Mensch gelesen hat, darf nicht automatisch als „offiziell“ gelten. Zeilengenaue Freigabe: Eine spätere Änderung an derselben Stelle fällt wieder auf. Die Factory entscheidet nicht selbst, was harmlos ist.
