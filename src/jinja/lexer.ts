/**
 * Jinja-Lexer ohne Auswertung (ADR 0015).
 *
 * Zerlegt ein Chat-Template nach den Regeln von Jinja2 mit Standard-Delimitern (`{{ }}`, `{% %}`,
 * `{# #}`) in Tokens. Es wird nichts ausgeführt, aufgelöst oder gerendert; der Lauf ist linear zur
 * Template-Länge (jedes Zeichen wird höchstens einmal gelesen, kein Zurücksetzen).
 *
 * Fehlertoleranz: Ist das Template unvollständig oder kaputt (`{{` ohne Ende, offener String,
 * offener Kommentar, `{% raw %}` ohne `{% endraw %}`), wird der Rest ab der Fehlerstelle ein einziges
 * `unknown`-Token. Der Lexer bricht nie ab.
 */
export type TokenKind =
  | 'text'
  | 'raw'
  | 'comment'
  | 'expression'
  | 'statement'
  | 'string'
  | 'name'
  | 'operator'
  | 'number'
  | 'other'
  | 'unknown';

/**
 * `expression` und `statement` stehen für die Begrenzer (`{{ `, ` -}}`, `{%- `, …); der Inhalt dazwischen
 * besteht aus `string`, `name`, `operator`, `number` und `other`. `comment` umfasst den ganzen Kommentar
 * samt Begrenzern. `raw` ist der Inhalt zwischen `{% raw %}` und `{% endraw %}` und gilt als Text.
 */
export interface Token {
  kind: TokenKind;
  /** Zeichen-Offset, [start, end). */
  start: number;
  end: number;
  /** 1-basiert. */
  line: number;
  col: number;
}

export type RawToken = Pick<Token, 'kind' | 'start' | 'end'>;

const RAW_OPEN = /\{%[-+]?\s*raw\s*[-+]?%\}/y;
const RAW_CLOSE = /\{%[-+]?\s*endraw\s*[-+]?%\}/g;
const NAME = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NUMBER = /\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const OPERATOR = /\*\*|\/\/|==|!=|>=|<=|[-+/*%~<>=!.,:|()[\]{}]/y;
const SPACE = /\s+/y;
const SINGLE_OPS = '-+%~.,:|()[]{}';
const OTHER = /[^\s\p{L}\p{N}_'"\-+/*%~<>=!.,:|()[\]{}]+/uy;

function sticky(re: RegExp, text: string, pos: number): string | null {
  re.lastIndex = pos;
  const m = re.exec(text);
  return m ? m[0] : null;
}

/** Kern: ruft `emit` für jedes Token in Reihenfolge auf; ohne Zwischenspeicher (Speicher bleibt klein). */
export function lexInto(
  text: string,
  emit: (kind: TokenKind, start: number, end: number) => void,
): void {
  const n = text.length;
  let pos = 0;

  const fail = (from: number): void => {
    emit('unknown', from, n);
    pos = n;
  };

  /** Inhalt eines `{{ }}`- oder `{% %}`-Blocks ab `pos`; liest bis zum Ende-Begrenzer. */
  const code = (close: '}' | '%', from: number): void => {
    let depth = 0;
    while (pos < n) {
      const c = text[pos] as string;
      if (c === ' ' || c === '\n' || c === '\t' || c === '\r') {
        pos++;
        continue;
      }
      if (depth === 0) {
        // Ende-Begrenzer: `}}`, `-}}` (bei Statements auch `+%}`)
        const sign = c === '-' || (close === '%' && c === '+') ? 1 : 0;
        if (text[pos + sign] === close && text[pos + sign + 1] === '}') {
          emit(close === '}' ? 'expression' : 'statement', pos, pos + sign + 2);
          pos += sign + 2;
          return;
        }
      }
      if (c === "'" || c === '"') {
        let i = pos + 1;
        while (i < n && text[i] !== c) i += text[i] === '\\' ? 2 : 1;
        if (i >= n) return fail(from);
        emit('string', pos, i + 1);
        pos = i + 1;
        continue;
      }
      // Häufigster Fall zuerst: Einzelzeichen-Operatoren ohne Regex-Aufruf
      if (
        SINGLE_OPS.includes(c) &&
        c !== '*' &&
        c !== '/' &&
        c !== '=' &&
        c !== '!' &&
        c !== '<' &&
        c !== '>'
      ) {
        if (c === '(' || c === '[' || c === '{') depth++;
        else if ((c === ')' || c === ']' || c === '}') && depth > 0) depth--;
        emit('operator', pos, pos + 1);
        pos++;
        continue;
      }
      const sp = sticky(SPACE, text, pos);
      if (sp) {
        pos += sp.length;
        continue;
      }
      const num = sticky(NUMBER, text, pos);
      if (num) {
        emit('number', pos, pos + num.length);
        pos += num.length;
        continue;
      }
      const name = sticky(NAME, text, pos);
      if (name) {
        emit('name', pos, pos + name.length);
        pos += name.length;
        continue;
      }
      const op = sticky(OPERATOR, text, pos);
      if (op) {
        if ('([{'.includes(op)) depth++;
        else if (')]}'.includes(op) && depth > 0) depth--;
        emit('operator', pos, pos + op.length);
        pos += op.length;
        continue;
      }
      const other = sticky(OTHER, text, pos);
      const len = other ? other.length : 1;
      emit('other', pos, pos + len);
      pos += len;
    }
    fail(from);
  };

  while (pos < n) {
    const open = text.indexOf('{', pos);
    if (open < 0) {
      emit('text', pos, n);
      break;
    }
    const next = text[open + 1];
    if (next !== '{' && next !== '%' && next !== '#') {
      // einzelne `{`: weitersuchen, Text bleibt ein zusammenhängendes Token
      let end = open + 1;
      for (;;) {
        const i = text.indexOf('{', end);
        const k = i < 0 ? undefined : text[i + 1];
        if (i < 0) {
          end = n;
          break;
        }
        if (k === '{' || k === '%' || k === '#') {
          end = i;
          break;
        }
        end = i + 1;
      }
      emit('text', pos, end);
      pos = end;
      continue;
    }
    if (open > pos) emit('text', pos, open);
    pos = open;

    if (next === '#') {
      const close = text.indexOf('#}', open + 2);
      if (close < 0) {
        fail(open);
        break;
      }
      emit('comment', open, close + 2);
      pos = close + 2;
      continue;
    }

    if (next === '{') {
      const mark = text[open + 2] === '-' ? 3 : 2;
      emit('expression', open, open + mark);
      pos = open + mark;
      code('}', open);
      continue;
    }

    // `{%`
    const rawOpen = sticky(RAW_OPEN, text, open);
    if (rawOpen) {
      const bodyStart = open + rawOpen.length;
      emit('statement', open, bodyStart);
      RAW_CLOSE.lastIndex = bodyStart;
      const m = RAW_CLOSE.exec(text);
      if (!m) {
        fail(bodyStart);
        break;
      }
      if (m.index > bodyStart) emit('raw', bodyStart, m.index);
      emit('statement', m.index, m.index + m[0].length);
      pos = m.index + m[0].length;
      continue;
    }
    const sign = text[open + 2] === '-' || text[open + 2] === '+' ? 3 : 2;
    emit('statement', open, open + sign);
    pos = open + sign;
    code('%', open);
  }
}

/** Zerlegt das Template in Tokens mit Offset, Zeile und Spalte. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let line = 1;
  let lineStart = 0;
  let nextNl = text.indexOf('\n');
  lexInto(text, (kind, start, end) => {
    while (nextNl >= 0 && nextNl < start) {
      line++;
      lineStart = nextNl + 1;
      nextNl = text.indexOf('\n', lineStart);
    }
    // `unknown` beginnt am Anfang des kaputten Blocks: schon ausgegebene Tokens daraus entfallen.
    if (kind === 'unknown')
      while (out.length > 0 && (out[out.length - 1] as Token).start >= start)
        out.pop();
    out.push({ kind, start, end, line, col: start - lineStart + 1 });
  });
  return out;
}

/** Für die Musterprüfung: Kommentar-Bereiche und Beginn eines nicht zerlegbaren Rests. */
export function structureOf(text: string): {
  comments: [number, number][];
  unknownAt: number | null;
} {
  const comments: [number, number][] = [];
  let unknownAt: number | null = null;
  lexInto(text, (kind, start, end) => {
    if (kind === 'comment') comments.push([start, end]);
    else if (kind === 'unknown' && unknownAt === null) unknownAt = start;
  });
  return { comments, unknownAt };
}
