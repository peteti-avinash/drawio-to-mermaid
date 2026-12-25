// Reads the rows of tables: "id INT NOT NULL", "+ name: varchar(20)", "PK | user_id | uuid"

const TYPES = new Set(['int', 'integer', 'bigint', 'smallint', 'tinyint', 'mediumint', 'int2', 'int4', 'int8', 'int32', 'int64', 'uint', 'serial',
  'bigserial', 'varchar', 'nvarchar', 'varchar2', 'nvarchar2', 'char', 'nchar', 'bpchar', 'tinytext', 'mediumtext', 'longtext', 'ntext', 'clob', 'blob',
  'longblob', 'mediumblob', 'bytea', 'varbinary', 'bool', 'boolean', 'datetime', 'datetime2', 'datetimeoffset', 'smalldatetime', 'timestamp', 'timestamptz',
  'timestampz', 'decimal', 'numeric', 'float', 'float4', 'float8', 'uuid', 'guid', 'uniqueidentifier', 'json', 'jsonb', 'enum', 'string', 'str', 'objectid',
  'localdate', 'localdatetime', 'bigdecimal']);
/** Types that are also common words, as in "birth date" or "phone number". */
const WORDS = new Set(['date', 'time', 'text', 'number', 'year', 'double', 'real', 'money', 'bit', 'binary', 'image', 'long', 'short', 'byte', 'object', 'array',
  'list', 'set', 'map', 'point', 'geography', 'geometry', 'interval', 'character', 'xml', 'inet']);

const KEY = /^(?:PK|FK|UK|PFK|CPK|CFK)\d*$/i;
/** Only in a column of its own, because these can be a name as well. */
const KEY_COLUMN = /^(?:PK|FK|UK|PFK|CPK|CFK|U|UQ|UN|UNI|UNIQUE|AK)\d*$/i;
const KEY_IN_TEXT = /[([{<«]+\s*((?:PK|FK|UK)\d*(?:\s*[,/&+\s]\s*(?:PK|FK|UK)\d*)*)\s*[)\]}>»]+|(?<![\p{L}\p{N}_-]|\b(?:no|not|non|sin|sem|sans|ohne|senza|without)\s+)((?:PK|FK|UK)\d*|(?:primary|foreign)\s+key)(?![\p{L}\p{N}_-])/giu;
const REST = /\s(?=(?:not\s+null|null|nullable|default|unique|auto_?increment|autoincrement|identity|references|check|index|unsigned|nn|ai)(?![\p{L}\p{N}_]))|\s*(?=[([{="“”'|]|->|→|--|\/\/|\s[-–—]\s)/iu;
/** What is left around a key or between a name and its type. */
const SEPARATORS = /^[\s,;:/|&]+|[\s,;:/|&]+$|\s[-–—]+$|^[-–—]+\s/g;
const SIGN = /^[+\-–#~•·*]\s*(?=[^\s\d])/;

const baseOf = (token) => token.replace(/[(<[?:,;].*$/s, '').toLowerCase();
export const isType = (token) => TYPES.has(baseOf(token));
const isWord = (token) => WORDS.has(baseOf(token));
/** Words, where "ENUM('a', 'b')" counts as one. */
const tokensOf = (text) => text.match(/[^\s(]+\([^)]*\)[^\s]*|\S+/g) ?? [];

export const hasKey = (text) => text.search(KEY_IN_TEXT) >= 0;

export const isMethod = (line) => {
  const match = /^[^(]*?([\p{L}\p{N}_$~>]+)\((.*)\)/su.exec(line);
  return Boolean(match) && !isType(match[1]) && !isWord(match[1]) && !match[2].split(/[\s,/]+/).some((part) => KEY.test(part));
};

/** How the fields of a drawing are written, worked out from the clear ones. */
export function readHabits(boxes) {
  let typed = 0;
  let count = 0;
  const habits = new Map();
  for (const { rows } of boxes) {
    let first = 0;
    const columns = [];
    for (const { cells } of rows) {
      if (!cells.length) continue;
      count++;
      const texts = cells.map((text) => (cells.length > 1 && isKeyCell(text) ? '' : text.replace(KEY_IN_TEXT, ' ').replace(SEPARATORS, '').replace(SIGN, '')));
      const [start, ...others] = tokensOf(texts.filter(Boolean).join(' '));
      if (start && others.length && isType(start) && !others.some(isType)) first++;
      else if (others.some(isType)) first--;
      if (isType(start ?? '') || others.some(isType)) typed++;
      texts.forEach((text, i) => { if (isType(text)) columns[i] = (columns[i] ?? 0) + 1; });
    }
    habits.set(rows, { typeFirst: first > 0, typeColumn: columns.length ? columns.reduce((best, n, i) => (n > (columns[best] ?? 0) ? i : best), 0) : undefined });
  }
  const usesTypes = typed > count / 4;
  return (rows) => ({ ...habits.get(rows), usesTypes });
}

function isKeyCell(text) {
  const parts = text.split(/[\s,;/&+|()]+/).filter(Boolean);
  return parts.length > 0 && parts.every((part) => KEY_COLUMN.test(part));
}

const KEY_NAMES = { P: ['PK'], F: ['FK'], U: ['UK'], A: ['UK'] };

/**
 * @param {string[]} cells
 * @param {{typeFirst: boolean, typeColumn?: number, usesTypes: boolean}} habits
 * @returns {{name: string, type: string, keys: string[], marks: string[], comment: string, words: number}}
 */
export function readField(cells, habits) {
  const marks = [];
  const takeKeys = (text) => text.replace(KEY_IN_TEXT, (match, inBrackets, bare) => {
    marks.push(...(inBrackets ?? bare).replace(/\s+key/i, '_KEY').split(/[\s,/&+]+/).filter(Boolean));
    return ' ';
  });
  const texts = cells.map((text, column) => {
    if (cells.length > 1 && isKeyCell(text)) {
      marks.push(...text.split(/[\s,;/&+|()]+/).filter(Boolean));
      return { text: '', column };
    }
    return { text: takeKeys(text).replace(/\s+/g, ' ').replace(SEPARATORS, '').trim(), column };
  }).filter(({ text }) => text);
  const keys = [...new Set(marks.flatMap((mark) => (/^PFK/i.test(mark) ? ['PK', 'FK'] : KEY_NAMES[mark.replace(/^C(?=[PF]K)/i, '')[0].toUpperCase()])))];
  const field = { name: '', type: '', keys, marks, comment: '', words: 0 };
  if (texts.length > 1) {
    const typeCell = texts.find(({ text, column }) => column === habits.typeColumn && (isType(text) || isWord(text) || !texts.some((other) => isType(other.text))));
    const [nameCell, ...others] = texts.filter((cell) => cell !== typeCell);
    return finish(field, nameCell.text, typeCell?.text ?? '', others.map(({ text }) => text).join(' '));
  }
  return readText(field, texts[0]?.text ?? '', habits);
}

function readText(field, source, { typeFirst, usesTypes }) {
  const text = source.replace(SIGN, '').replace(/[;,]$/, '').trim();
  if (/^[<«([]*(?:not\s+null|null|unique|auto_?increment)[>»)\]]*$/i.test(text)) return finish(field, '', '', text);
  const isTypeHere = (token) => isType(token) || (usesTypes && isWord(token));
  const colon = /^([^:()]+?)\s*:(?!:)\s*(.+)$/s.exec(text);
  if (colon) return typeFirst && isTypeHere(colon[1]) && !isType(colon[2]) ? finish(field, colon[2], colon[1], '') : finish(field, colon[1], colon[2], '');
  const inBrackets = /^([^()[\]]+?)\s*[([][\s,;]*([\p{L}_]\w*(?:\([^()]*\))?)\s*[)\]]\s*(.*)$/su.exec(text);
  if (inBrackets && (isType(inBrackets[2]) || isWord(inBrackets[2]))) return finish(field, inBrackets[1], inBrackets[2], inBrackets[3]);
  const tokens = tokensOf(text);
  if (tokens.length === 1 && isType(text)) return finish(field, '', text, '');
  if (typeFirst && tokens.length > 1 && isTypeHere(tokens[0])) {
    const [name, comment] = cutRest(tokens.slice(1).join(' '));
    return finish(field, name, tokens[0], comment);
  }
  const isCodeName = /_|\p{Ll}\p{Lu}/u.test(tokens[0] ?? '');
  let at = tokens.findIndex((token, i) => i > 0 && (isTypeHere(token) || (i === 1 && isCodeName && isWord(token))));
  if (at > 0 && at <= 4) {
    while (tokens[at + 1] && isTypeHere(tokens[at + 1]) && !/\(/.test(tokens[at])) at++;
    const [name, comment] = cutRest(tokens.slice(0, at).join(' '));
    if (!comment) return finish(field, name, tokens.slice(at).join(' '), '');
  }
  const [name, comment] = cutRest(text);
  return finish(field, name, '', comment);
}

/** Splits "price not null" into the name and what is said about it. */
function cutRest(text) {
  const at = text.slice(1).search(REST) + 1;
  return at > 0 ? [text.slice(0, at).trim(), text.slice(at).trim()] : [text, ''];
}

const NAME = /^[\p{L}_][\p{L}\p{M}\p{N}_-]*$/u;

function finish(field, name, typeText, rest) {
  const comments = [];
  const after = tokensOf(typeText.replace(SEPARATORS, ''));
  const [typeToken = ''] = after.splice(Math.max(0, after.findIndex(isType)), 1);
  let type = typeToken.replace(/[;,]$/, '');
  if (/^[^<>~]*<[^<>~\s]+>$/.test(type)) type = type.replace(/[<>]/g, '~');
  if (type && !/^[\p{L}_][\p{L}\p{M}\p{N}_-]*(?:~[\p{L}\p{N}_]+~)?(?:\([\p{L}\p{N}_-]*\))?(?:\[\p{N}*\])*$/u.test(type)) {
    // Mermaid has no comma or quote in a type, so DECIMAL(10,2) becomes DECIMAL "(10,2)"
    const base = /^[\p{L}_][\p{L}\p{M}\p{N}_-]*(?=[(<[?]|$)/u.exec(type)?.[0] ?? '';
    comments.push(type.slice(base.length));
    type = base;
  }
  comments.push(after.join(' '), rest);
  let plain = name.replace(SEPARATORS, '').replace(SIGN, '').trim();
  if (!/[\p{L}\p{N}]/u.test(plain)) {
    comments.unshift(plain);
    plain = '';
  }
  let id = plain.replace(/\s+/g, '_');
  if (!NAME.test(id)) {
    id = plain.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_').replace(/^_+(?=[\p{L}\p{N}])|(?<=[\p{L}\p{N}])_+$/gu, '');
    if (!/^[\p{L}_]/u.test(id)) id = `_${id}`;
    comments.unshift(plain);
  }
  return { ...field, name: plain && id, type, comment: comments.filter(Boolean).join(' '), words: plain ? plain.split(/\s+/).length : 0 };
}
