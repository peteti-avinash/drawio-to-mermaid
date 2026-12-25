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
  return { note, notes: () => [...kinds.values()] };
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
