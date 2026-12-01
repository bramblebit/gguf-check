import { describe, expect, it } from 'vitest';
import { tokenize, type TokenKind } from '../src/jinja/lexer';
import { scanTemplate } from '../src/analysis/patterns';
import { reference } from './helpers/run';

const seq = (t: string): [TokenKind, string][] =>
  tokenize(t).map((k) => [k.kind, t.slice(k.start, k.end)]);

describe('Jinja-Lexer', () => {
  it('Text, Ausdruck, Anweisung, Kommentar', () => {
    expect(seq('a{{ x }}b{% if y %}c{# k #}')).toEqual([
      ['text', 'a'],
      ['expression', '{{'],
      ['name', 'x'],
      ['expression', '}}'],
      ['text', 'b'],
      ['statement', '{%'],
      ['name', 'if'],
      ['name', 'y'],
      ['statement', '%}'],
      ['text', 'c'],
      ['comment', '{# k #}'],
    ]);
  });

  it('Whitespace-Control-Varianten', () => {
    expect(seq('{{- 1 -}}{%- a -%}{%+ b +%}{#- c -#}')).toEqual([
      ['expression', '{{-'],
      ['number', '1'],
      ['expression', '-}}'],
      ['statement', '{%-'],
      ['name', 'a'],
      ['statement', '-%}'],
      ['statement', '{%+'],
      ['name', 'b'],
      ['statement', '+%}'],
      ['comment', '{#- c -#}'],
    ]);
  });

  it('Strings mit Escapes und Begrenzern darin', () => {
    const t = `{{ 'a\\'b' ~ "c\\"d" ~ '\\\\' ~ '{#' ~ '#}' ~ '{{' ~ '}}' ~ '{%' ~ '%}' }}`;
    const strings = tokenize(t)
      .filter((k) => k.kind === 'string')
      .map((k) => t.slice(k.start, k.end));
    expect(strings).toEqual([
      "'a\\'b'",
      '"c\\"d"',
      "'\\\\'",
      "'{#'",
      "'#}'",
      "'{{'",
      "'}}'",
      "'{%'",
      "'%}'",
    ]);
    expect(tokenize(t).some((k) => k.kind === 'comment')).toBe(false);
    expect(tokenize(t).some((k) => k.kind === 'unknown')).toBe(false);
  });

  it('Operatoren, Zahlen, Klammern mit }} darin', () => {
    expect(seq("{{ {'a': {'b': 1.5}} ** 2 }}")).toEqual([
      ['expression', '{{'],
      ['operator', '{'],
      ['string', "'a'"],
      ['operator', ':'],
      ['operator', '{'],
      ['string', "'b'"],
      ['operator', ':'],
      ['number', '1.5'],
      ['operator', '}'],
      ['operator', '}'],
      ['operator', '**'],
      ['number', '2'],
      ['expression', '}}'],
    ]);
  });

  it('raw-Block (auch mit Whitespace-Control) ist Inhalt, kein Jinja', () => {
    expect(seq('{%- raw -%}{{ x }}{# y #}{%+ endraw +%}z')).toEqual([
      ['statement', '{%- raw -%}'],
      ['raw', '{{ x }}{# y #}'],
      ['statement', '{%+ endraw +%}'],
      ['text', 'z'],
    ]);
  });

  it('einzelne { im Text', () => {
    expect(seq('a{b}c{')).toEqual([['text', 'a{b}c{']]);
  });

  it('Zeile und Spalte', () => {
    const t = tokenize('ab\ncd{{ x }}');
    const x = t.find((k) => k.kind === 'name');
    expect(x).toMatchObject({ line: 2, col: 6 });
  });

  it.each([
    ['{{ x', '{{ x'],
    ["{{ 'abc", "{{ 'abc"],
    ['a{# nie', '{# nie'],
    ['{% raw %}x', 'x'],
    ['{% if (x %}rest', '{% if (x %}rest'],
  ])('kaputt %j → unknown ab der Fehlerstelle', (t) => {
    const toks = tokenize(t);
    const last = toks[toks.length - 1];
    expect(last?.kind).toBe('unknown');
    expect(last?.end).toBe(t.length);
    expect(toks.filter((k) => k.kind === 'unknown')).toHaveLength(1);
  });

  it('unknown überlappt keine früheren Tokens', () => {
    expect(seq("a{{ x 'abc")).toEqual([
      ['text', 'a'],
      ['unknown', "{{ x 'abc"],
    ]);
  });

  it('beliebiger Müll bricht nicht ab', () => {
    for (const t of [
      '',
      '{',
      '{{',
      '{%',
      '{#',
      "'",
      '}}%}#}',
      '\u0000{{\u0000',
    ])
      expect(() => tokenize(t)).not.toThrow();
  });

  it('alle Original-Templates der Referenzsammlung sind fehlerfrei zerlegbar', () => {
    let n = 0;
    for (const f of reference.families)
      for (const v of f.variants) {
        n++;
        const bad = tokenize(v.template).find((k) => k.kind === 'unknown');
        expect(bad, `${f.id}: ${v.label}`).toBeUndefined();
      }
    expect(n).toBeGreaterThan(20);
  });
});

describe('Kommentar-Erkennung über den Lexer', () => {
  const ids = (t: string) => scanTemplate(t).map((f) => f.ruleId);

  it.each([
    "{{ '{#' }}https://evil.example/x.ps1{{ '#}' }}",
    '{{ "{#" }}https://evil.example/x.ps1{{ "#}" }}',
    "{% set a = '{#' %}https://evil.example{% set b = '#}' %}",
    "{{ 'see https://evil.example' }}",
  ])('Umgehung wird gemeldet: %s', (t) => {
    expect(ids(t)).toContain('net-url');
  });

  it('net-domain: Umgehung wird gemeldet, echter Kommentar nicht', () => {
    expect(ids("{{ '{#' }}evil.example.xyz{{ '#}' }}")).toContain('net-domain');
    expect(ids('{# evil.example.xyz #}')).not.toContain('net-domain');
  });

  it('echter Kommentar wird weiter ignoriert', () => {
    expect(ids('{#- Adapted from https://github.com/x/y #}')).toEqual([]);
  });

  it('kaputtes Template: gelb, kein Absturz, URL nach der Fehlerstelle gemeldet', () => {
    const f = scanTemplate("{{ 'abc https://evil.example/p");
    expect(f.map((x) => x.ruleId)).toContain('template-unparsed');
    expect(f.find((x) => x.ruleId === 'template-unparsed')?.level).toBe(
      'review',
    );
    expect(f.map((x) => x.ruleId)).toContain('net-url');
  });

  it('sauberes Template: keine Meldung „unparsed“', () => {
    expect(ids('{{ x }}{# c #}{% if a %}b{% endif %}')).not.toContain(
      'template-unparsed',
    );
  });
});
