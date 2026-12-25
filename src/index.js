import { edgeTexts, readCells } from './cells.js';
import { readDiagram } from './diagram.js';
import { isNote, readKind } from './kind.js';
import { writeClasses } from './mermaid-class.js';
import { writeEntities } from './mermaid-er.js';
import { DIRECTIONS, writeMermaid } from './mermaid.js';
import { writeSequence } from './mermaid-sequence.js';
import { collectNotes, describeNotes } from './notes.js';
import { readPages } from './read.js';
import { readSequence, splitSequences } from './sequence.js';

export { DIRECTIONS, describeNotes, readPages };

/**
 * @typedef {object} Diagram
 * @property {string} name the name of the page, with a number if there are several diagrams on it
 * @property {string} pageName the name of the page
 * @property {number} page the number of the page, from 1
 * @property {'flowchart' | 'sequence' | 'class' | 'er'} type
 * @property {string} code the Mermaid text, empty if the page has nothing to convert
 * @property {import('./notes.js').Note[]} notes what was left out or changed
 * @property {number} shapes
 * @property {number} arrows
 */

/**
 * Converts every page of a draw.io file. A page with several sequence diagrams,
 * or with something else next to one, gives several diagrams.
 *
 * @param {string | Uint8Array} input the content of the file
 * @param {{direction?: 'TD' | 'LR' | 'BT' | 'RL', colors?: boolean, flowchart?: boolean}} [options] direction is for flowcharts
 *   and class diagrams, colors for flowcharts; flowchart draws tables and classes as the boxes of a flowchart
 * @returns {Diagram[]}
 */
export function convert(input, options = {}) {
  if (options.direction && !DIRECTIONS.includes(options.direction)) throw new Error(`Unknown direction: ${options.direction}`);
  return readPages(input).flatMap(({ name, root }, index) => {
    const { sequences, rest } = splitSequences([...readCells(root).values()]);
    const flowchart = convertShapes(rest, { ...options, math: root.attributes.math === '1' });
    // one or two shapes next to a sequence diagram are not a diagram of their own
    const isDiagram = !sequences.length || flowchart.arrows > 1;
    const diagrams = sequences.map((sequence, i) => convertSequence(sequence, isDiagram || i < sequences.length - 1 ? [] : rest));
    if (isDiagram) diagrams.push(flowchart);
    return diagrams.map((diagram, number) => ({ name: diagrams.length > 1 ? `${name} (${number + 1})` : name, pageName: name, page: index + 1, ...diagram }));
  });
}

function convertSequence(sequence, aside) {
  const { notes, note } = collectNotes();
  const result = readSequence(sequence, note);
  listCells(aside, note);
  return { type: 'sequence', code: writeSequence(result), notes: notes(), shapes: result.participants.length, arrows: result.messages.length };
}

function convertShapes(cells, options) {
  const { notes, note, drop } = collectNotes();
  const diagram = readDiagram(cells, note);
  const kind = options.flowchart ? undefined : readKind(diagram);
  if (kind) {
    for (const old of ['tables', 'ends', 'shapes']) drop(old);
    for (const { text } of diagram.links.flatMap((link) => link.counts)) drop('texts', text);
    const code = kind.type === 'er' ? writeEntities(diagram, kind, note) : writeClasses(diagram, kind, options, note);
    const arrows = diagram.links.filter(({ from, to }) => !isNote(from) && !isNote(to)).length;
    return { type: kind.type, code, notes: notes(), shapes: kind.boxes.length, arrows };
  }
  const shapes = countItems(diagram.items);
  return { type: 'flowchart', code: shapes ? writeMermaid(diagram, options) : '', notes: notes(), shapes, arrows: diagram.links.length };
}

/** What is next to a sequence diagram, but is not a diagram of its own. */
function listCells(cells, note) {
  const byId = new Map(cells.map((cell) => [cell.id, cell]));
  for (const cell of cells) {
    if (cell.hidden) {
      if (cell.vertex || cell.edge) note('hidden', cell.label);
    } else if (cell.edge) {
      const text = edgeTexts(cell, cells.filter((child) => child.vertex && child.parent === cell && !child.hidden)).join(' ');
      const [from, to] = [cell.source, cell.target].map((id) => byId.get(id)?.label || '?');
      note('looseArrows', `${from} → ${to}${text ? ` (${text})` : ''}`);
    } else if (cell.vertex && !cell.parent?.edge && cell.shape !== 'group') {
      note(cell.label ? 'aside' : 'plainShapes', cell.label);
    }
  }
}

function countItems(items) {
  return items.reduce((sum, item) => sum + 1 + countItems(item.children), 0);
}
