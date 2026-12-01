import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/analysis/sha256';
import { REVIEWED_HITS } from '../src/analysis/reviewed';

describe('sha256Hex', () => {
  it.each([
    '',
    'abc',
    'ä€😀',
    'x'.repeat(55),
    'x'.repeat(56),
    'y'.repeat(1000),
  ])('stimmt mit node:crypto überein (%#)', (s) => {
    expect(sha256Hex(s)).toBe(
      createHash('sha256').update(s, 'utf8').digest('hex'),
    );
  });
});

describe('scripts/reviewed-hits.json', () => {
  it('enthält genau die eine Betreiber-Freigabe (deepseek, inject-phrases)', () => {
    expect(REVIEWED_HITS).toHaveLength(1);
    expect(REVIEWED_HITS[0]).toMatchObject({
      rule: 'inject-phrases',
      family: 'deepseek',
      date: '2026-12-01',
    });
    expect(REVIEWED_HITS[0]?.note).toContain(
      'Reviewed by operator 2026-12-01.',
    );
  });
});
