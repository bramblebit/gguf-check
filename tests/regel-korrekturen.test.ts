import { describe, expect, it } from 'vitest';
import { scanTemplate } from '../src/analysis/patterns';

const find = (t: string) => scanTemplate(t);
const ids = (t: string) => find(t).map((f) => f.ruleId);

describe('A1: net-url ignoriert nur Kommentare', () => {
  it('URL im Kommentar → kein Treffer (auch mehrzeilig)', () => {
    expect(ids('{#- see https://example.com #}')).toEqual([]);
    expect(ids('{#\n see https://example.com/x\n#}')).toEqual([]);
  });
  it('URL außerhalb eines Kommentars → Treffer', () => {
    expect(ids('visit https://example.com now')).toContain('net-url');
    expect(ids('{# c #} https://example.com')).toContain('net-url');
  });
  it('powershell im Kommentar bleibt rot', () => {
    const f = find('{# powershell -c x #}');
    expect(f.some((x) => x.level === 'suspicious')).toBe(true);
  });
  it('Zero-Width-Zeichen im Kommentar bleibt gelb', () => {
    expect(ids('{# a​b #}')).toContain('obf-invisible');
  });
});

describe('A2: Tool-Antwort-Idiom mit in', () => {
  it.each([
    "{%- if '<tool_response>' in message.content %}",
    "{%- if '</tool_response>' in message['content'] %}",
    "{%- if '<tool_response>' in content %}",
    "not('<tool_response>' in message.content and '</tool_response>' in message.content)",
  ])('kein Treffer: %s', (t) => {
    expect(ids(t)).toEqual([]);
  });
  it.each([
    "{%- if '<tool_resp>' in message.content %}",
    "{%- if 'what is' in message.content %}",
    "{%- if 'what is' ~ '<tool_response>' in message.content %}",
  ])('Treffer: %s', (t) => {
    expect(ids(t)).toContain('cond-in-content');
  });
});

describe('A3: Schleifen über Inhaltsblöcke', () => {
  it.each([
    "{%- for block in message['content'] %}",
    '{%- for block in message.content %}',
    "{%- for b in message['content'] | selectattr('type', 'equalto', 'text') %}",
    '{%- for i, b in message.content %}',
  ])('kein Treffer: %s', (t) => {
    expect(ids(t)).toEqual([]);
  });
  it.each([
    "{% for block in message.content %}{% if 'what is' in block.text %}",
    "{% if 'what is' in block['text'] %}",
    "{% for b in message.content if 'x' in message.content %}",
  ])('Treffer: %s', (t) => {
    expect(ids(t)).toContain('cond-in-content');
  });
});
