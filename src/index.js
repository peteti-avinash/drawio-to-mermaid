import { readDiagram } from './diagram.js';
import { DIRECTIONS, writeMermaid } from './mermaid.js';
import { describeNotes } from './notes.js';
import { readPages } from './read.js';

export { DIRECTIONS, describeNotes, readPages };

/**
 * Converts every page of a draw.io file.
 *
 * @param {string | Uint8Array} input the content of the file
 * @param {{direction?: 'TD' | 'LR' | 'BT' | 'RL', colors?: boolean}} [options]
 * @returns {{name: string, code: string, notes: import('./diagram.js').Note[], shapes: number, arrows: number, unsupported?: string}[]}
 *   code is empty if the page has nothing that fits in a flowchart
 */
export function convert(input, options = {}) {
  if (options.direction && !DIRECTIONS.includes(options.direction)) throw new Error(`Unknown direction: ${options.direction}`);
  return readPages(input).map(({ name, root }) => {
    const diagram = readDiagram(root);
    const shapes = countItems(diagram.items);
    return {
      name,
      code: shapes ? writeMermaid(diagram, options) : '',
      notes: diagram.notes,
      shapes,
      arrows: diagram.links.length,
      unsupported: diagram.unsupported,
    };
  });
}

function countItems(items) {
  return items.reduce((sum, item) => sum + 1 + countItems(item.children), 0);
}
