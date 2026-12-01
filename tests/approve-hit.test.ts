import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  allHits,
  approve,
  ApproveError,
  listOpen,
} from '../scripts/lib/approve';
import { loadReference } from '../scripts/lib/approve';
import { sha256 } from '../scripts/lib/update';

const VENDOR_T = '{%- for m in messages %}{{ m.content }}{%- endfor %}';
const HIT = "{%- if 'what is' in message.content %}{{ 'x' }}{%- endif %}";
const RED = '{# powershell -c x #}';
const CONV_T = ['a', 'b', HIT, 'c'].join('\n');
const RED_T = ['a', RED, 'b'].join('\n');

let dir: string;
let ref: string;
let rev: string;

function variant(id: string, template: string, type: 'vendor' | 'converter') {
  const file = `templates/demo--${id}.jinja`;
  fs.writeFileSync(path.join(ref, file), template);
  return {
    id,
    label: `Demo – ${id}`,
    file,
    sha256: sha256(template),
    sources: [
      {
        repo: type === 'vendor' ? 'Vendor/Demo' : 'unsloth/Demo-GGUF',
        path: 'x',
        commit: 'abcdef123456',
        date: '2025-01-01T00:00:00Z',
        type,
      },
    ],
  };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approve-'));
  ref = path.join(dir, 'ref');
  fs.mkdirSync(path.join(ref, 'templates'), { recursive: true });
  rev = path.join(dir, 'reviewed.json');
  fs.writeFileSync(rev, '[]\n');
  fs.writeFileSync(
    path.join(ref, 'index.json'),
    JSON.stringify({
      generatedAt: 'x',
      families: [
        {
          id: 'demo',
          name: 'Demo',
          match: { architectures: ['demo'], hints: ['demo'] },
          variants: [
            variant('v1', VENDOR_T, 'vendor'),
            variant('c1', CONV_T, 'converter'),
            variant('r1', RED_T, 'converter'),
          ],
          ollama: null,
        },
      ],
    }),
  );
});

const hitId = async () => {
  const hits = allHits(await loadReference(ref), []);
  return hits.find((h) => h.rule === 'cond-in-content')?.id as string;
};
const opts = (id: string, note: string | null) => ({
  id,
  note,
  refDir: ref,
  reviewedFile: rev,
  today: '2026-12-01',
});
const entries = () => JSON.parse(fs.readFileSync(rev, 'utf8')) as unknown[];

describe('approve-hit', () => {
  it('--list zeigt offene Treffer mit ID', async () => {
    const id = await hitId();
    expect(id).toMatch(/^[0-9a-f]{8}$/);
    const lines = listOpen(allHits(await loadReference(ref), []));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(id);
    expect(lines[0]).toContain('cond-in-content');
    expect(lines[0]).toContain('demo');
  });

  it('gültige ID mit Notiz legt Eintrag an', async () => {
    const r = await approve(opts(await hitId(), '  harmless  '));
    expect(r.status).toBe('added');
    expect(entries()).toEqual([
      {
        rule: 'cond-in-content',
        sha256: sha256(HIT),
        family: 'demo',
        note: 'harmless',
        date: '2026-12-01',
      },
    ]);
    expect(
      listOpen(allHits(await loadReference(ref), entries() as never)),
    ).toEqual([]);
  });

  it('ohne oder mit leerer Notiz Abbruch', async () => {
    const id = await hitId();
    await expect(approve(opts(id, null))).rejects.toThrow(
      'A reason is required',
    );
    await expect(approve(opts(id, '  '))).rejects.toThrow(
      'A reason is required',
    );
    expect(entries()).toEqual([]);
  });

  it('unbekannte ID ergibt Fehler', async () => {
    await expect(approve(opts('deadbeef', 'x'))).rejects.toThrow(
      /Unknown hit ID/,
    );
  });

  it('doppelte Freigabe: Hinweis, kein zweiter Eintrag', async () => {
    const id = await hitId();
    await approve(opts(id, 'one'));
    const r = await approve(opts(id, 'two'));
    expect(r.status).toBe('already');
    expect(entries()).toHaveLength(1);
  });

  it('roter Treffer kann nicht freigegeben werden', async () => {
    const { scanTemplate } = await import('../src/analysis/patterns');
    expect(scanTemplate(RED_T).some((f) => f.level === 'suspicious')).toBe(
      true,
    );
    // ID des roten Funds über die Fehlermeldung ermitteln: alle unbekannten IDs scheitern, rote mit eigener Meldung
    const { hitId: mk } = await import('../scripts/lib/update');
    const { locateHit } = await import('../src/analysis/context');
    const f = scanTemplate(RED_T).find((x) => x.level === 'suspicious')!;
    const id = mk('demo', `${f.ruleId}:${sha256(locateHit(RED_T, f).span)}`);
    await expect(approve(opts(id, 'x'))).rejects.toThrow(/red/);
    await expect(approve(opts(id, 'x'))).rejects.toBeInstanceOf(ApproveError);
    expect(entries()).toEqual([]);
  });
});
