const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

const TEXTS = {
  looseArrows: ['lost', (n) => `${plural(n, 'arrow does', 'arrows do')} not reach a shape at both ends`],
  arrowsToArrows: ['lost', (n) => `${plural(n, 'arrow starts or ends', 'arrows start or end')} at another arrow, which Mermaid cannot draw`],
  arrowsToOwnBox: ['lost', (n) => `${plural(n, 'arrow goes', 'arrows go')} between a box and something inside it, which Mermaid cannot draw`],
  texts: ['lost', (n) => `${plural(n, 'text belongs', 'texts belong')} to no shape or arrow`],
  looseLines: ['lost', (n) => `${plural(n, 'line without text touches', 'lines without text touch')} no shape`],
  plainShapes: ['lost', (n) => `${plural(n, 'shape has', 'shapes have')} neither text nor arrows`],
  hidden: ['lost', (n) => `${plural(n, 'object is', 'objects are')} hidden in the drawing`],
  links: ['lost', (n) => `${plural(n, 'shape has', 'shapes have')} a link that does not lead to the web`],
  snapped: ['changed', (n) => `${plural(n, 'arrow was', 'arrows were')} not attached, and joined to the nearest shape`],
  arrowTexts: ['changed', (n) => `${plural(n, 'loose text', 'loose texts')} used as the label of the nearest arrow`],
  tables: ['changed', (n) => `${plural(n, 'table or class', 'tables or classes')} drawn as a box with a line for each row`],
  shapes: ['changed', (n) => `${plural(n, 'icon or special shape', 'icons or special shapes')} drawn as a plain shape`],
  ends: ['changed', (n) => `${plural(n, 'arrow has', 'arrows have')} an end that a flowchart does not have, such as crow's feet`],
};

/**
 * Turns notes into sentences: first what is missing, then what was changed.
 * @param {import('./diagram.js').Note[]} notes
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
