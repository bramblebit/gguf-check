# Notizen zur Referenzsammlung

Erzeugt mit `node scripts/update-templates.mjs` (Quellen: `scripts/sources.json`, Ausgabe: `src/reference/`).
Optional: `--dry-run`/`--check` (nichts schreiben), `--only=<familie>`, `HF_TOKEN` für gesperrte Repos.

## Gefunden

Qwen 3.5 (`Qwen/Qwen3.5-*`, `chat_template.jinja`) und Gemma 4 (`google/gemma-4-*`, `chat_template.jinja`) existieren auf Hugging Face; Ollama führt `qwen3.5` und `gemma4`.

## Fallback-Quellen (unverändertes Template aus Spiegel)

- Llama 3.1/3.2/3.3: `meta-llama/*` liefert 401 -> `unsloth/Llama-3.x-*`.
- Gemma 3: `google/gemma-3-*` liefert 401 -> `unsloth/gemma-3-*-it` (`chat_template.jinja`).
- Mistral Small 3.2: `mistralai/Mistral-Small-3.2-24B-Instruct-2506` hat kein `chat_template` (nur mistral-common) -> `unsloth/Mistral-Small-3.2-24B-Instruct-2506`.

## Bewusst weggelassen

- Mistral-7B-Instruct v0.1/v0.2 und Mixtral-8x7B-Instruct: offizielle `tokenizer_config.json` enthält kein `chat_template`. Community-Templates wären keine Originale.

## Hinweise

- `hints` überlappen teils (z.B. "qwen3" passt auch auf Qwen 3.5, "deepseek-r1" auf R1-Distill; Architektur `llama` gilt für Llama 3, Mistral, Nemo, Small, R1-Distill-Llama). Die Zuordnung sollte spezifischste Hints bevorzugen und bei Mehrdeutigkeit alle Familien prüfen.
- Phi-4 nutzt GGUF-Architektur `phi3`, daher eigene Familie mit eigenen Hints.
- Deduplizierung: byte-identische Templates einer Familie werden zusammengelegt (Label "A = B", Hinweis in `source.note`).
- Ollama: je Familie ein offizielles Modell/Tag (z.B. llama3 -> `llama3.1:8b`, deepseek-r1-distill -> `deepseek-r1:7b`).
