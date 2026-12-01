import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { reference } from './helpers/run';
import { scanTemplate } from '../src/analysis/patterns';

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

  for (const family of reference.families) {
    describe(family.name, () => {
      it('hat Varianten mit Quelle, Commit-Hash und passender SHA-256', () => {
        expect(family.variants.length).toBeGreaterThan(0);
        for (const v of family.variants) {
          expect(v.source.repo).toMatch(/\//);
          expect(v.source.commit).toMatch(/^[0-9a-f]{40}$/);
          expect(v.template.length).toBeGreaterThan(10);
          expect(
            crypto
              .createHash('sha256')
              .update(v.template, 'utf8')
              .digest('hex'),
          ).toBe(v.sha256);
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
    });
  }
});
