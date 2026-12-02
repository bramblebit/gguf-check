# gguf-check

**Live page: <https://bramblebit.github.io/gguf-check/>**

Check GGUF model files for hidden payloads and tampered chat templates – **locally in your browser**. Your files never leave your computer.

Local AI models (Ollama, LM Studio, llama.cpp) are distributed as GGUF files. Besides the weights, a GGUF file contains a Jinja chat template that runs on every message and decides what the model gets to read. In November 2026 models were found on Hugging Face that abused this: a Windows program appended after the last tensor, and templates that injected hidden instructions for agents. The usual scanners found neither. `gguf-check` is a simple web page that looks for exactly these things.

> **This is an aid for looking closer, not a safety certificate.** It never says "safe". It cannot reliably detect politely worded instructions without suspicious keywords, manipulated weights, or attacks through other channels. That is why it always shows you the full template to read yourself.

## What it checks

Drop one or more files on the page (or choose them). Files are recognised by their first four bytes (`GGUF`), not by their name, so extension-less Ollama blobs work. GGUF versions 2 and 3 (little-endian) are supported. Split models are checked part by part. Plain UTF-8 text files (for example an Ollama template blob) are treated as "template files" and only get the pattern check.

| Check                                 | What it does                                                                                                                                                                                                                                                                 |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Data after the last tensor**        | Computes the size of every tensor from the ggml type table, finds the end of the payload and reports extra bytes (and whether they start like a Windows/Linux/macOS executable). Padding below the alignment that consists only of zero bytes is fine.                       |
| **Template keys**                     | Reads all metadata keys byte-exactly. Duplicate keys, keys with NUL bytes, control/invisible/bidi characters, and keys that merely _look like_ `tokenizer.chat_template` are flagged. All templates, including named ones (`tokenizer.chat_template.<name>`), are collected. |
| **Template patterns**                 | Text-only rules in [`src/rules/index.ts`](src/rules/index.ts): Jinja SSTI, shell/download commands, network addresses, conditions on the user's message text, injected instructions, obfuscation. Templates are **never executed or rendered**.                              |
| **Comparison with official template** | Detects the model family and compares the template with the reference collection of official templates ([`src/reference`](src/reference)). Differences are shown as a line diff.                                                                                             |

Levels: **Suspicious** (red), **Review** (yellow), **No known patterns** (grey). There is intentionally no green.

If the file itself is red (data after the last tensor, disguised template key), no export is offered – the card says "Do not use this file" instead. For other recognised files you can download a clean `Modelfile` (Ollama) or the original `.jinja` template (llama.cpp, `--jinja --chat-template-file <file>`; the file is named like `qwen3-original-release-2025-04.jinja`).

Files are never loaded completely: only the header (and a few bytes at the end) are read via `Blob.slice()` inside a Web Worker. A 30 GB file is checked in seconds. The page ships a Content-Security-Policy with `connect-src 'none'`, so it cannot make network requests.

## Develop

```sh
npm install
npm run dev            # dev server
npm test               # unit tests (Vitest)
npm run lint           # ESLint + Prettier check
npm run build          # type check + static build into dist/
npm run fixtures       # writes small synthetic GGUF files to tests/fixtures/
npx playwright install chromium
npm run build && npm run test:e2e   # end-to-end test
```

Requires Node.js 22 or newer.

## Updating the reference collection

```sh
npm run update-templates              # fetch templates from the sources in scripts/sources.json
npm run update-templates -- --dry-run # only show what would change
npm run approve-hit -- --list         # open converter hits with their IDs (no internet needed)
npm run approve-hit -- <id> --note "<reason>"
```

For every vendor repo the script walks the **commit history** of `tokenizer_config.json` / `chat_template.jinja` and keeps every distinct template version (old releases and later revisions, all model sizes). It also reads the **head** of GGUF files from official GGUF sources (`ggml-org`, the vendor's own `*-GGUF`, `lmstudio-community`, `unsloth`) with HTTP range requests – never the whole file. Entries are de-duplicated by SHA-256 and carry all their sources (repo, path, commit, date, `vendor`/`converter`) plus a generated label such as "Qwen 3 – original release (2025-04)". Ollama templates come from `registry.ollama.ai`. The script aborts if a reference template triggers a red rule. Yellow pattern hits that only appear in converter versions are written to `reports/konvertierer-treffer.md` (with line and context) and only count as "known" once a human has approved them in `scripts/reviewed-hits.json` (ADR 0013). Sources are listed in `scripts/sources.json` – no code change needed to add a family. The collection is shipped as a separate chunk that the worker loads on first use (ADR 0009).

**Approving a converter hit:** (1) `npm run update-templates -- --dry-run`, (2) read `reports/konvertierer-treffer.md` (each open hit has a short ID, line and context), (3) `npm run approve-hit -- <id> --note "<reason>"` writes the entry (rule, line SHA-256, family, note, today's date) to `scripts/reviewed-hits.json` using the reference collection in the repository, (4) commit the change to `reviewed-hits.json`. A reason is required, red hits cannot be approved, an already approved ID only prints a notice. Rule bugs should be fixed in `src/rules/`, not approved.

Tests that need the internet (real files from official sources, header only):

```bash
npm run test:real
```

Findings that also appear unchanged in the official template are shown as grey information instead of "Review"; red findings are never downgraded (ADR 0010).

## Adding rules or languages

- **Rules:** add an entry to `RULES` in `src/rules/index.ts` (id, level, short explanation, example, pattern). All official templates in the reference collection must stay free of red matches (`tests/reference.test.ts`).
- **Languages:** all visible texts live in `src/i18n/en.json`. A new language is another file with the same keys; `setMessages()` in `src/i18n/index.ts` switches the messages. A language switcher is not shown in version 1.

## Publishing

The page is published at <https://bramblebit.github.io/gguf-check/> by `.github/workflows/pages.yml` (tests, lint, build, E2E, then deploy to GitHub Pages) on every push to `main`. `.github/workflows/real.yml` runs `npm run test:real` weekly; it does not block publishing. The build uses the sub-path `/gguf-check/` (`npm run dev` serves at `/`). Steps for the maintainer are in [PUBLISHING.md](PUBLISHING.md) (German). `npm run check-authors` verifies that the commit history contains no personal data.

## License

MIT, see [LICENSE](LICENSE). Not in scope for version 1: checking by URL, other formats (Safetensors, Pickle, ONNX, MLX), analysis of the weights, a hash blacklist.

## Legal notice & privacy

- Legal notice (Impressum): <https://bramblebit.github.io/impressum.html>
- Privacy notice: <https://bramblebit.github.io/datenschutz.html>
