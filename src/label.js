const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '', shy: '',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', bull: '•', middot: '·',
  larr: '←', uarr: '↑', rarr: '→', darr: '↓', harr: '↔', lArr: '⇐', rArr: '⇒', hArr: '⇔', times: '×', divide: '÷', minus: '−', plusmn: '±',
  le: '≤', ge: '≥', ne: '≠', asymp: '≈', equiv: '≡', infin: '∞', sum: '∑', radic: '√', deg: '°', micro: 'µ', sup2: '²', sup3: '³', frac12: '½', frac14: '¼',
  copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', para: '¶', check: '✓', cross: '✗',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', lambda: 'λ', mu: 'μ', pi: 'π', sigma: 'σ', tau: 'τ', phi: 'φ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω',
  auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', aring: 'å', ccedil: 'ç',
  egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë', igrave: 'ì', iacute: 'í', icirc: 'î', ntilde: 'ñ', ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', oslash: 'ø', ugrave: 'ù', uacute: 'ú', ucirc: 'û',
};

const TAG = /<\/?([a-z][a-z0-9]*)(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const NEW_LINE_TAGS = new Set(['br', 'div', 'p', 'li', 'ul', 'ol', 'tr', 'table', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote']);

function decodeHtml(text) {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+[0-9]*));?/gi, (match, hex, decimal, name) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : match;
    const code = hex ? parseInt(hex, 16) : parseInt(decimal, 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

/**
 * The plain text of a label, with \n between lines.
 * @param {string} value
 * @param {boolean} isHtml
 */
export function labelText(value, isHtml) {
  if (!value) return '';
  let text = value;
  if (isHtml) {
    text = text
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
      .replace(TAG, (tag, name) => {
        const lower = name.toLowerCase();
        return NEW_LINE_TAGS.has(lower) ? '\n' : lower === 'td' || lower === 'th' ? ' ' : '';
      });
    text = decodeHtml(text);
  }
  return text
    .replace(/[\u200B\u2060\uFEFF]/g, '')
    .split(/\r\n?|\n/)
    .map((line) => line.replace(/[\s\u0000-\u001F]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}
