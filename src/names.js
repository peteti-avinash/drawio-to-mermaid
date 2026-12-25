/** Not as a whole word, but these exact ones mean something to Mermaid or to JavaScript. */
const RESERVED = new Set(['note', 'style', 'click', 'link', 'callback', 'namespace', 'class', 'href', 'call', 'cssClass', 'classDef', 'classDiagram', 'direction',
  'title', 'end', 'default', 'accTitle', 'accDescr', 'erDiagram', 'subgraph', 'one', 'many', 'only', 'zero', 'to', 'optionally', 'o', 'u', 'x', 'v',
  'TB', 'BT', 'LR', 'RL', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']);

/**
 * Ids for tables and classes: their names, as far as Mermaid allows.
 *
 * @param {string[]} titles
 * @param {string} fallback the start of the id for a title without plain letters
 */
export function uniqueIds(titles, fallback) {
  const used = new Set();
  return titles.map((title) => {
    const words = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[A-Za-z0-9_]+/g) ?? [];
    let base = words.reduce((id, word) => (id && id.length + word.length >= 40 ? id : `${id}${id && '_'}${word}`), '').slice(0, 60);
    if (!/[A-Za-z0-9]/.test(base)) base = '';
    if (base && !/^[A-Za-z]/.test(base)) base = `${fallback}_${base.replace(/^_+/, '')}`;
    if (RESERVED.has(base)) base += '_';
    let id = base || `${fallback}1`;
    for (let i = 2; used.has(id); i++) id = base ? `${base}_${i}` : `${fallback}${i}`;
    used.add(id);
    return id;
  });
}
