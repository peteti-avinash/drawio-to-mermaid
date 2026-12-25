import { convert } from '../src/index.js';

const attribute = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');

export function shape(id, label, [x, y, width = 100, height = 40] = [0, 0], style = 'html=1;', parent = '1') {
  return `<mxCell id="${id}" value="${attribute(label)}" style="${attribute(style)}" vertex="1" parent="${parent}"><mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/></mxCell>`;
}

/** from and to are the id of a shape, or [x, y] for an end that is attached to nothing. */
export function arrow(id, from, to, label = '', style = 'html=1;') {
  const ends = [['source', from], ['target', to]];
  const attached = ends.filter(([, end]) => typeof end === 'string').map(([name, end]) => ` ${name}="${end}"`).join('');
  const free = ends.filter(([, end]) => Array.isArray(end)).map(([name, [x, y]]) => `<mxPoint x="${x}" y="${y}" as="${name}Point"/>`).join('');
  return `<mxCell id="${id}" value="${attribute(label)}" style="${attribute(style)}" edge="1" parent="1"${attached}><mxGeometry relative="1" as="geometry">${free}</mxGeometry></mxCell>`;
}

export function model(...cells) {
  return `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel>`;
}

/** A table or a class: a title and rows below it. null is a dividing line, and a row of a table is a list of cells. */
export function box(id, title, rows, [x, y] = [0, 0], style = '') {
  const isTable = rows.some(Array.isArray);
  const layout = isTable ? 'shape=table;childLayout=tableLayout;' : 'swimlane;childLayout=stackLayout;';
  let top = 26;
  const parts = rows.map((row, i) => {
    const [name, y] = [`${id}-${i}`, top];
    top += row === null ? 8 : 26;
    if (row === null) return shape(name, '', [0, y, 200, 8], 'line;', id);
    if (!Array.isArray(row)) return shape(name, row, [0, y, 200, 26], 'text;', id);
    const cells = row.map((text, column) => shape(`${name}-${column}`, text, [column * 50, 0, 50, 26], 'shape=partialRectangle;', name));
    return shape(name, '', [0, y, 200, 26], 'shape=tableRow;', id) + cells.join('');
  });
  return shape(id, title, [x, y, 200, top], `${layout}startSize=26;${style}`) + parts.join('');
}

/** A text of its own on an arrow, from its start (-1) to its end (1). */
export const onArrow = (id, text, at) => shape(`${id}${at}`, text, [at, 0, 0, 0], 'edgeLabel;', id).replace('<mxGeometry', '<mxGeometry relative="1"');

/** Converts the cells, without colors, and gives the lines after "flowchart" or "sequenceDiagram". */
export function lines(...cells) {
  return convert(model(...cells), { colors: false })[0].code.trim().split('\n').slice(1).map((line) => line.trim());
}

export function notes(...cells) {
  return Object.fromEntries(convert(model(...cells))[0].notes.map((note) => [note.kind, note.items]));
}
