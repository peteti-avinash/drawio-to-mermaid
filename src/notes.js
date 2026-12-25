/** @typedef {{kind: string, items: string[], count: number}} Note */

/** Counts what is left out or changed, and keeps the texts. */
export function collectNotes() {
  const kinds = new Map();
  const note = (kind, text) => {
    if (!kinds.has(kind)) kinds.set(kind, { kind, items: [], count: 0 });
    const entry = kinds.get(kind);
    entry.count++;
    if (text) entry.items.push(text.replace(/\n/g, ' '));
  };
  /** Takes back a kind of note, or one with this text. */
  const drop = (kind, text) => {
    const entry = kinds.get(kind);
    if (!entry) return;
    const at = text === undefined ? -1 : entry.items.indexOf(text.replace(/\n/g, ' '));
    if (text !== undefined && at < 0) return;
    if (text !== undefined) entry.items.splice(at, 1);
    entry.count = text === undefined ? 0 : entry.count - 1;
    if (!entry.count) kinds.delete(kind);
  };
  return { note, drop, notes: () => [...kinds.values()] };
}

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

const TEXTS = {
  looseArrows: ['lost', (n) => `${plural(n, 'arrow does', 'arrows do')} not reach a shape at both ends`],
  arrowsToArrows: ['lost', (n) => `${plural(n, 'arrow starts or ends', 'arrows start or end')} at another arrow, which Mermaid cannot draw`],
  arrowsToOwnBox: ['lost', (n) => `${plural(n, 'arrow goes', 'arrows go')} between a box and something inside it, which Mermaid cannot draw`],
  texts: ['lost', (n) => `${plural(n, 'text belongs', 'texts belong')} to no shape or arrow`],
  looseLines: ['lost', (n) => `${plural(n, 'line without text touches', 'lines without text touch')} no shape`],
  plainShapes: ['lost', (n) => `${plural(n, 'shape has', 'shapes have')} neither text nor arrows`],
  hidden: ['lost', (n) => `${plural(n, 'object is', 'objects are')} hidden in the drawing`],
  aside: ['lost', (n) => `${plural(n, 'text', 'texts')} next to the sequence diagram`],
  extras: ['lost', (n) => `${plural(n, 'shape is', 'shapes are')} neither a table nor a class`],
  groups: ['lost', (n) => `${plural(n, 'box', 'boxes')} around other shapes`],
  emptyKeys: ['lost', (n) => `${plural(n, 'key', 'keys')} without a field`],
  destroyed: ['lost', (n) => `${plural(n, 'cross', 'crosses')} at the end of a lifeline`],
  bars: ['lost', (n) => `${plural(n, 'bar', 'bars')} on a lifeline that no arrow touches`],
  links: ['lost', (n) => `${plural(n, 'shape has', 'shapes have')} a link that does not lead to the web`],
  snapped: ['changed', (n) => `${plural(n, 'arrow was', 'arrows were')} not attached, and joined to the nearest shape`],
  arrowTexts: ['changed', (n) => `${plural(n, 'loose text', 'loose texts')} used as the label of the nearest arrow`],
  outside: ['changed', (n) => `${plural(n, 'arrow comes', 'arrows come')} from or ${n === 1 ? 'goes' : 'go'} to nowhere, and became a note if there is a text on it`],
  textNotes: ['changed', (n) => `${plural(n, 'text or shape', 'texts or shapes')} drawn as a note`],
  frames: ['changed', (n) => `${plural(n, 'frame', 'frames')} of a kind that Mermaid does not have drawn in another way`],
  unnamed: ['changed', (n) => `${plural(n, 'participant has', 'participants have')} no name, and got one`],
  created: ['changed', (n) => `${plural(n, 'participant that begins', 'participants that begin')} further down drawn at the top`],
  renamed: ['changed', (n) => `${plural(n, 'name', 'names')} of a group written without spaces and signs, as Mermaid wants it`],
  untyped: ['changed', (n) => `${plural(n, 'field has', 'fields have')} no type in the drawing, which Mermaid asks for: there is a _ in its place`],
  alphabets: ['changed', (n) => `${plural(n, 'field has a name', 'fields have names')} with accents or in another alphabet, which only Mermaid 11.6 and newer can draw`],
  keys: ['changed', (n) => `${plural(n, 'key', 'keys')} written as PK, FK or UK, because Mermaid has no others`],
  assumed: ['changed', (n) => `${plural(n, 'line does', 'lines do')} not say exactly how many there can be at both ends: read as “one” or “zero or more”`],
  noTitle: ['changed', (n) => `${plural(n, 'table or class has', 'tables or classes have')} no title, and got a name`],
  tables: ['changed', (n) => `${plural(n, 'table or class', 'tables or classes')} drawn as a box with a line for each row`],
  shapes: ['changed', (n) => `${plural(n, 'icon or special shape', 'icons or special shapes')} drawn as a plain shape`],
  ends: ['changed', (n) => `${plural(n, 'arrow has', 'arrows have')} an end that Mermaid does not have, such as crow's feet`],
};

/**
 * Turns notes into sentences: first what is missing, then what was changed.
 * @param {Note[]} notes
 * @returns {{level: 'lost' | 'changed', text: string, items: string[]}[]}
 */
export function describeNotes(notes) {
  return Object.keys(TEXTS).flatMap((kind) => {
    const note = notes.find((entry) => entry.kind === kind);
    if (!note) return [];
    const [level, text] = TEXTS[kind];
    return [{ level, text: text(note.count), items: note.items }];
  });
}
