import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { analyzeFile } from '../src/analysis/analyze';
import { scanTemplate } from '../src/analysis/patterns';
import {
  baseMeta,
  buildGguf,
  oneTensorPerType,
  str,
} from './helpers/gguf-builder';
import { blobOf, reference } from './helpers/run';

const REQUIRED = [
  'qwen2.5',
  'qwen3',
  'qwen3.5',
  'llama3',
  'gemma3',
  'gemma4',
  'mistral',
  'phi3',
  'phi4',
  'deepseek',
  'deepseek-r1-distill',
  'gpt-oss',
];

describe('Referenzsammlung', () => {
  it('enthält alle geforderten Familien', () => {
    const ids = reference.families.map((f) => f.id);
    for (const id of REQUIRED) expect(ids, id).toContain(id);
  });

  it('Etiketten sind je Familie eindeutig', () => {
    for (const f of reference.families) {
      const labels = f.variants.map((v) => v.label);
      expect(new Set(labels).size, f.id).toBe(labels.length);
    }
  });

  for (const family of reference.families) {
    describe(family.name, () => {
      it('hat Varianten mit Quellen, Commit-Hash und passender SHA-256', () => {
        expect(family.variants.length).toBeGreaterThan(0);
        const seen = new Set<string>();
        for (const v of family.variants) {
          expect(v.sources.length).toBeGreaterThan(0);
          for (const s of v.sources) {
            expect(s.repo).toMatch(/\//);
            expect(s.commit).toMatch(/^[0-9a-f]{40}$/);
            expect(['vendor', 'converter']).toContain(s.type);
          }
          expect(v.template.length).toBeGreaterThan(10);
          const sha = crypto
            .createHash('sha256')
            .update(v.template, 'utf8')
            .digest('hex');
          expect(sha).toBe(v.sha256);
          expect(seen.has(sha), `doppelte Fassung ${v.label}`).toBe(false);
          seen.add(sha);
        }
      });
      it('hat ein Ollama-Template', () => {
        expect(family.ollama?.template.length ?? 0).toBeGreaterThan(5);
      });
      it('Original-Templates erzeugen keinen roten Treffer', () => {
        for (const v of family.variants) {
          const red = scanTemplate(v.template).filter(
            (f) => f.level === 'suspicious',
          );
          expect(red.map((f) => `${v.id}:${f.ruleId}:${f.text}`)).toEqual([]);
        }
      });
      it('jede Fassung, durch die ganze Prüfung geschickt: mit Hersteller-Quelle grau, reine Konvertierer-Fassungen nie rot', async () => {
        for (const v of family.variants) {
          const bytes = buildGguf({
            kv: baseMeta(
              family.match.architectures[0] ?? 'llama',
              family.name,
              [str('tokenizer.chat_template', v.template)],
            ),
            tensors: oneTensorPerType(),
          });
          const r = await analyzeFile('ref.gguf', blobOf(bytes), reference);
          const tag = `${family.id}/${v.label}`;
          const vendor = v.sources.some((s) => s.type === 'vendor');
          expect(r.checks.keys?.level, tag).toBe('none');
          expect(r.checks.reference?.level, tag).toBe('none');
          expect(r.templates[0]?.level, tag).not.toBe('suspicious');
          if (vendor) {
            expect(r.checks.patterns?.level, tag).toBe('none');
            expect(r.checks.reference?.code, tag).toBe('check.reference.match');
            expect(r.templates[0]?.level, tag).toBe('none');
          } else {
            // Reine Konvertierer-Fassung: gelb nur durch nicht freigegebene Treffer, nie rot.
            expect(
              ['check.reference.match', 'check.reference.matchConverter'],
              tag,
            ).toContain(r.checks.reference?.code);
            expect(['none', 'review'], tag).toContain(r.checks.patterns?.level);
          }
        }
      });
    });
  }
});
