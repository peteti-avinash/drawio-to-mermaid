import { labelText } from './label.js';

/**
 * @typedef {object} Cell
 * @property {string} id
 * @property {string} label plain text, lines separated by \n
 * @property {Record<string, string>} style
 * @property {string} shape name of the shape, '' for the standard rectangle
 * @property {boolean} vertex
 * @property {boolean} edge
 * @property {boolean} hidden by its own setting or because a layer around it is hidden
 * @property {Cell | undefined} parent
 * @property {string | undefined} source
 * @property {string | undefined} target
 * @property {{x: number, y: number, width: number, height: number}} box in page coordinates
 * @property {{x: number, y: number}[]} points from start to end, the ends only if they are free
 * @property {number} order drawing order: a higher number is drawn on top
 */

/** Reads the cells of one page, in drawing order. */
export function readCells(model) {
  const root = model.children.find((child) => child.name === 'root');
  const cells = new Map();
  if (!root) return cells;

  for (const element of root.children) {
    const wrapped = element.name !== 'mxCell';
    const node = wrapped ? element.children.find((child) => child.name === 'mxCell') : element;
    if (!node) continue;
    const { attributes } = node;
    const id = (wrapped ? element.attributes.id : undefined) ?? attributes.id;
    if (id === undefined || cells.has(id)) continue;
    const style = readStyle(attributes.style);
    cells.set(id, {
      id,
      raw: (wrapped ? element.attributes.label : undefined) ?? attributes.value ?? '',
      data: wrapped ? element.attributes : undefined,
      style,
      shape: shapeName(attributes.style, style),
      vertex: attributes.vertex === '1',
      edge: attributes.edge === '1',
      visible: attributes.visible !== '0',
      parentId: attributes.parent,
      source: attributes.source,
      target: attributes.target,
      link: wrapped ? element.attributes.link : undefined,
      geometry: readGeometry(node.children.find((child) => child.name === 'mxGeometry')),
      order: cells.size,
    });
  }

  for (const cell of cells.values()) {
    const parent = cells.get(cell.parentId);
    cell.parent = parent === cell ? undefined : parent;
  }
  for (const cell of cells.values()) place(cell, new Set());
  for (const cell of cells.values()) {
    cell.label = labelText(fillPlaceholders(cell), cell.style.html === '1');
    if (cell.style.noLabel === '1') cell.label = '';
  }
  return cells;
}

export function readStyle(source = '') {
  const style = Object.create(null);
  for (const part of source.split(';')) {
    const equals = part.indexOf('=');
    if (equals > 0) style[part.slice(0, equals).trim()] = part.slice(equals + 1).trim();
  }
  return style;
}

/** A style is "shape=name;…" or starts with the name of a built-in style: "ellipse;…". */
function shapeName(source = '', style) {
  if (style.shape) return style.shape;
  const first = source.split(';')[0].trim();
  return first.includes('=') ? '' : first;
}

function readGeometry(node) {
  const number = (value) => (Number.isFinite(parseFloat(value)) ? parseFloat(value) : 0);
  const point = (element) => ({ x: number(element.attributes.x), y: number(element.attributes.y) });
  const attributes = node?.attributes ?? {};
  const children = node?.children ?? [];
  const named = (name) => {
    const found = children.find((child) => child.name === 'mxPoint' && child.attributes.as === name);
    return found && point(found);
  };
  return {
    x: number(attributes.x),
    y: number(attributes.y),
    width: number(attributes.width),
    height: number(attributes.height),
    relative: attributes.relative === '1',
    offset: named('offset') ?? { x: 0, y: 0 },
    start: named('sourcePoint'),
    end: named('targetPoint'),
    points: (children.find((child) => child.name === 'Array')?.children ?? []).filter((child) => child.name === 'mxPoint').map(point),
  };
}

/** Works out page coordinates, and whether a cell can be seen, from its parents. */
function place(cell, visiting) {
  if (cell.box) return cell;
  visiting.add(cell);
  if (cell.parent && visiting.has(cell.parent)) cell.parent = undefined; // damaged file: a loop
  const parent = cell.parent && place(cell.parent, visiting);
  const { geometry } = cell;
  const originX = parent?.box.x ?? 0;
  const originY = parent?.box.y ?? 0;
  const inVertex = geometry.relative && parent?.vertex;
  const x = originX + (inVertex ? geometry.x * parent.box.width : geometry.x) + geometry.offset.x;
  const y = originY + (inVertex ? geometry.y * parent.box.height : geometry.y) + geometry.offset.y;
  cell.hidden = !cell.visible || Boolean(parent?.hidden);
  if (cell.edge) {
    const absolute = (point) => point && { x: point.x + originX, y: point.y + originY };
    cell.box = { x: originX, y: originY, width: 0, height: 0 };
    cell.start = absolute(geometry.start);
    cell.end = absolute(geometry.end);
    cell.points = geometry.points.map(absolute);
  } else {
    cell.box = cell.vertex
      ? { x, y, width: geometry.width, height: geometry.height }
      : { x: originX, y: originY, width: 0, height: 0 };
  }
  return cell;
}

/** The texts on an arrow, from its start (at -1) to its end (at 1). Some are cells of their own. */
export function placedTexts(cell, children = []) {
  return [cell, ...children].filter((part) => part.label).sort((a, b) => a.geometry.x - b.geometry.x)
    .map((part) => ({ text: part.label, at: part.geometry.x }));
}

export const edgeTexts = (cell, children) => placedTexts(cell, children).map(({ text }) => text);

function fillPlaceholders(cell) {
  if (cell.data?.placeholders !== '1') return cell.raw;
  return cell.raw.replace(/%([^%<>{}\s][^%<>{}]*)%/g, (match, name) => {
    for (let current = cell; current; current = current.parent) {
      const value = current.data?.[name];
      if (value !== undefined && name !== 'label' && name !== 'placeholders') return value;
    }
    return match;
  });
}
