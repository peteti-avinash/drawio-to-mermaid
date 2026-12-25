import { placedTexts } from './cells.js';
import { area, center, contains, distanceToBorder, distanceToBox, distanceToPath, gaps } from './geometry.js';
import { labelText } from './label.js';
import { iconName, mermaidEnd, mermaidShape, webLink } from './shapes.js';

/** An arrow drawn this close to a shape, without being attached to it, is meant to touch it. */
const SNAP = 12;
/** A text this close to an arrow or an icon is meant as its label. */
const NEAR = 14;
const LONGEST_ARROW_TEXT = 60;
/** Loose text is most often a "Yes" or "No", so an arrow out of a decision may be a little further away. */
const DECISION_BONUS = 8;
/** A "1" or "0..*" this close to the end of an arrow says how many there are at that end. */
const NEAR_END = 30;

/**
 * @typedef {object} Item a shape of the drawing
 * @property {import('./cells.js').Cell} cell
 * @property {string} label
 * @property {{x: number, y: number, width: number, height: number}} box
 * @property {Item | undefined} parent the box around it
 * @property {Item[]} children only what ends up in the diagram
 * @property {boolean} isText
 * @property {Item | undefined} mergedInto
 * @property {Row[]} [rows] for a table or a class: what is below its title
 * @property {string} [heading] for a table or a class: its title
 *
 * @typedef {{cells: string[], y?: number, isDivider?: boolean, underlined?: boolean, italic?: boolean}} Row
 * @typedef {{name: string, filled: boolean}} Head the end of an arrow as it is in the drawing
 * @typedef {{text: string, at: number}} PlacedText from the start of the arrow (-1) to its end (1)
 * @typedef {{from: Item, to: Item, labels: string[], startEnd: string, endEnd: string, dashed: boolean, width: number, order: number,
 *   startHead: Head, endHead: Head, texts: PlacedText[], counts: PlacedText[]}} Link counts are loose texts near an end
 */

const rowLike = (cell) => cell.shape === 'text' || cell.style.part === '1' || cell.shape === 'line' || cell.shape === 'partialRectangle' || cell.shape === 'tableRow'
  || (cell.style.strokeColor === 'none' && (cell.style.fillColor ?? 'none') === 'none');
const isTextCell = (cell) => /^(?:text|edgeLabel)$/.test(cell.shape) || (cell.shape === 'line' && cell.label !== '')
  || (cell.shape === '' && cell.style.strokeColor === 'none' && (cell.style.fillColor ?? 'none') === 'none' && !cell.style.image);
const isGroupCell = (cell) => cell.shape === 'group'
  || (cell.shape === '' && cell.style.container === '1' && cell.style.strokeColor === 'none' && (cell.style.fillColor ?? 'none') === 'none');
/** How many: 1, *, n, 0..1, (1,n) */
export const COUNT = /^[([{]?\s*(?:\d+|[*nm])\s*(?:(?:\.{1,3}|…|,|:|-|–)\s*(?:\d+|[*nm∞])\s*)?[)\]}]?$/i;
const oneLine = (text) => text.replace(/\n/g, ' ');

/**
 * Works out what the drawing means: which shapes and arrows there are, what is
 * inside what, and which loose text belongs to which arrow. Everything that is
 * left out or guessed is listed in the notes.
 *
 * @param {import('./cells.js').Cell[]} cells
 * @param {(kind: string, text?: string) => void} note
 */
export function readDiagram(cells, note) {
  const items = new Map();
  const edgeCells = [];
  const edgeLabels = new Map();
  for (const cell of cells) {
    if (cell.hidden) {
      if (cell.vertex || cell.edge) note('hidden', cell.label);
    } else if (cell.edge) {
      edgeCells.push(cell);
    } else if (cell.vertex) {
      const edge = closest(cell.parent, (parent) => parent.edge);
      if (edge) {
        if (!edgeLabels.has(edge)) edgeLabels.set(edge, []);
        if (cell.label) edgeLabels.get(edge).push(cell);
      } else {
        items.set(cell, {
          cell, label: cell.label, box: cell.box, isText: isTextCell(cell), isGroup: !cell.label && isGroupCell(cell),
          parent: undefined, children: [], mergedInto: undefined, links: 0,
        });
      }
    }
  }
  for (const item of items.values()) item.parent = items.get(item.cell.parent);
  const all = [...items.values()];

  joinTables(all, note);
  const edges = attachEdges(edgeCells, edgeLabels, items, all, note);
  joinGroups(all, edges);
  takeRowsOnTop(all, edges);
  nestByPosition(all);
  const looseTexts = placeTexts(all, edges, note);
  const links = toLinks(edges, note);
  const roots = selectItems(all, links, note);
  const title = takeTitle(looseTexts, roots);
  for (const text of looseTexts) if (text !== title) note('texts', text.label);
  for (const item of all) {
    if (!item.shown) continue;
    if (item.cell.link && !webLink(item.cell.link)) note('links', item.label);
    if (!item.children.length && !mermaidShape(item.cell).exact) note('shapes', item.label);
  }
  return { items: roots, links, title: title && oneLine(title.label) };
}

function closest(cell, test) {
  for (let current = cell; current; current = current.parent) if (test(current)) return current;
  return undefined;
}

function* ancestors(item) {
  for (let current = item.parent; current; current = current.parent) yield current;
}

/** The item that stands for this one in the diagram. */
function resolve(item) {
  let current = item;
  while (current?.mergedInto) current = current.mergedInto;
  return current;
}

function merge(item, into) {
  item.mergedInto = into;
}

/** Tables and UML classes are many small cells in draw.io. They become one box with a line for each row. */
function joinTables(all, note) {
  for (const item of all) readRuledCell(item);
  const inside = new Map(all.map((item) => [item, []]));
  for (const item of all) for (const ancestor of ancestors(item)) inside.get(ancestor).push(item);
  for (const item of all) {
    if (item.mergedInto) continue;
    const { shape, style } = item.cell;
    const parts = inside.get(item);
    const isList = style.childLayout === 'stackLayout' && parts.some(({ cell }) => rowLike(cell)) && parts.every((part) => !inside.get(part).length);
    const isTable = (shape === 'table' || /^(stack|table)Layout$/.test(style.childLayout)) && parts.length > 0 && parts.every(({ cell }) => rowLike(cell));
    if (!isList && !isTable) continue;
    item.heading = item.cell.label;
    item.rows = readRows(parts.filter((part) => !inside.get(part).length));
    const rows = new Map();
    for (const part of parts) {
      merge(part, item);
      if (!part.label) continue;
      const y = Math.round(center(part.box).y);
      rows.set(y, [...(rows.get(y) ?? []), part]);
    }
    const lines = [...rows].sort(([a], [b]) => a - b).map(([, cells]) => cells.sort((a, b) => a.box.x - b.box.x).map((part) => part.label).join(' '));
    if (!lines.length) continue;
    item.label = [item.label, ...lines].filter(Boolean).join('\n');
    item.isGroup = false;
    item.isText = false;
    note('tables', item.cell.label || lines[0]);
  }
}

/** The rows of a table or class from top to bottom, each with its cells from left to right. */
function readRows(parts) {
  const rows = new Map();
  for (const part of parts) {
    const y = Math.round(center(part.box).y);
    rows.set(y, [...(rows.get(y) ?? []), part]);
  }
  return [...rows].sort(([a], [b]) => a - b).flatMap(([y, row]) => {
    if (row.every((part) => part.cell.shape === 'line' && !part.label)) return [{ cells: [], y, isDivider: true }];
    const cells = row.sort((a, b) => a.box.x - b.box.x);
    const font = cells.reduce((style, { cell }) => style | (parseInt(cell.style.fontStyle, 10) || 0), 0);
    return splitLines(cells.map((part) => part.label)).map((line) => ({ cells: line, y, underlined: Boolean(font & 4), italic: Boolean(font & 2) }));
  });
}

/** One cell often holds several rows. A key next to them belongs to the first, unless each row has one. */
function splitLines(cells) {
  const columns = cells.map((text) => text.split('\n'));
  const count = Math.max(...columns.map((lines) => lines.length));
  return Array.from({ length: count }, (_, i) => columns.map((lines) => lines[i] ?? '')).filter((line) => line.some(Boolean));
}

/** A class can also be a single cell, with ruled lines between its title, fields and methods. */
function readRuledCell(item) {
  const { raw, style } = item.cell;
  if (style.html !== '1' || !item.label || !/<hr\b/i.test(raw)) return;
  const [heading, ...sections] = raw.split(/<hr\b[^>]*>/i).map((part) => labelText(part, true));
  item.heading = heading;
  item.rows = sections.flatMap((text, i) => [...(i ? [{ cells: [], isDivider: true }] : []), ...text.split('\n').filter(Boolean).map((line) => ({ cells: [line] }))]);
}

function attachEdges(edgeCells, edgeLabels, items, all, note) {
  const byId = new Map(all.map((item) => [item.cell.id, item]));
  const edgeIds = new Set(edgeCells.map((cell) => cell.id));
  const hasContent = new Set(all.filter((item) => !item.isText && !item.mergedInto).map((item) => item.parent).filter(Boolean));
  const targets = all.filter((item) => !item.isGroup && item.cell.shape !== 'line' && area(item.box) > 0);

  function snap(point) {
    if (!point) return undefined;
    let best;
    for (const item of targets) {
      const isAround = hasContent.has(item) || targetsInside(item);
      const distance = isAround ? distanceToBorder(point, item.box) : distanceToBox(point, item.box);
      if (distance > SNAP) continue;
      // a real shape first, then the nearest, then the smallest
      const rank = [item.isText ? 1 : 0, distance, area(item.box)];
      if (!best || compare(rank, best.rank) < 0) best = { item, rank };
    }
    return best?.item;
  }
  const insideCache = new Map();
  function targetsInside(item) {
    if (!insideCache.has(item)) {
      insideCache.set(item, targets.some((other) => other !== item && !other.isText && !other.mergedInto && other.cell.order > item.cell.order
        && area(other.box) < area(item.box) * 0.8 && contains(item.box, other.box)));
    }
    return insideCache.get(item);
  }

  const edges = [];
  for (const cell of edgeCells) {
    const texts = placedTexts(cell, edgeLabels.get(cell));
    const labels = texts.map(({ text }) => text);
    const label = labels.join(' ');
    let from = resolve(byId.get(cell.source));
    let to = resolve(byId.get(cell.target));
    const wasAttached = Boolean(from && to);
    const toEdge = edgeIds.has(cell.source) || edgeIds.has(cell.target);
    from ??= edgeIds.has(cell.source) ? undefined : resolve(snap(cell.start));
    to ??= edgeIds.has(cell.target) ? undefined : resolve(snap(cell.end));
    const describe = () => [from?.label || '?', to?.label || '?'].join(' → ') + (label ? ` (${label})` : '');
    if (!from || !to || (from === to && !wasAttached)) {
      note(toEdge ? 'arrowsToArrows' : from || to || label ? 'looseArrows' : 'looseLines', from || to || label ? describe() : '');
      continue;
    }
    const start = mermaidEnd(cell.style.startArrow);
    const end = mermaidEnd(cell.style.endArrow ?? 'classic');
    if (!start.exact || !end.exact) note('ends', describe());
    if (!wasAttached) note('snapped', describe());
    edges.push({
      cell, from, to, labels, startEnd: start.end, endEnd: end.end,
      dashed: cell.style.dashed === '1', width: parseFloat(cell.style.strokeWidth) || 1, order: cell.order,
      startHead: readHead(cell.style, 'start', 'none'), endHead: readHead(cell.style, 'end', 'classic'), texts, counts: [],
    });
    from.links++;
    to.links++;
  }
  return edges;
}

const readHead = (style, end, standard) => ({ name: style[`${end}Arrow`] || standard, filled: style[`${end}Fill`] !== '0' });

function compare(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** Groups are invisible in draw.io. One with an icon and its text is a single shape. */
function joinGroups(all) {
  const contents = new Map();
  for (const item of all) {
    if (item.mergedInto || !item.parent) continue;
    if (!contents.has(item.parent)) contents.set(item.parent, []);
    contents.get(item.parent).push(item);
  }
  // inner groups first
  for (const group of all.filter((item) => item.isGroup).reverse()) {
    const parts = (contents.get(group) ?? []).filter((item) => !item.mergedInto);
    const shapes = parts.filter((item) => !item.isText && !item.isGroup && item.cell.shape !== 'line');
    const groups = parts.filter((item) => item.isGroup);
    const texts = parts.filter((item) => item.isText && item.label && !item.links);
    if (!groups.length && shapes.length === 1) {
      const [main] = shapes;
      if (!main.label && texts.length) {
        main.label = joinTexts(texts);
        for (const text of texts) merge(text, main);
      }
      moveLinks(group, main);
    } else if (group.links && !groups.length && parts.every((item) => !item.links)) {
      // the arrows are attached to the group itself, so it is the shape
      const main = shapes.sort((a, b) => area(b.box) - area(a.box))[0];
      if (!main) continue;
      main.label = joinTexts(parts.filter((item) => item.label)) || main.label;
      for (const part of parts) if (part !== main) merge(part, main);
      moveLinks(group, main);
    }
  }
}

function moveLinks(from, to) {
  to.links += from.links;
  from.links = 0;
  merge(from, to);
}

const joinTexts = (items) => [...items].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x).map((item) => item.label).join('\n');

/** Some people add rows to a table by putting shapes on top of it. */
function takeRowsOnTop(all, edges) {
  const open = all.filter((item) => !item.mergedInto && !item.isGroup);
  for (const table of open.filter((item) => item.rows?.length && item.cell.shape !== '')) {
    const onTop = open.filter((item) => item.label && !COUNT.test(item.label) && !item.rows && !item.mergedInto && item.cell.order > table.cell.order
      && item.box.height < table.box.height / 2 && contains(table.box, item.box));
    if (!onTop.length) continue;
    const isBackground = edges.some(({ from, to }) => from !== to && [from, to].every((end) => onTop.includes(resolve(end))));
    if (isBackground) {
      table.rows = undefined;
      continue;
    }
    for (const part of onTop) {
      table.links += part.links;
      merge(part, table);
    }
    const added = readRows(onTop);
    table.rows = [...table.rows, ...added].sort((a, b) => a.y - b.y);
    table.label = [table.label, ...added.map(({ cells }) => cells.join(' '))].join('\n');
  }
}

/** Many people draw a big box behind other shapes instead of using a container. */
function nestByPosition(all) {
  const open = all.filter((item) => !item.mergedInto && !item.isGroup);
  // a table is no box around what lies on top of it
  const outers = open.filter((item) => !item.isText && !item.rows && item.cell.shape !== 'line' && area(item.box) > 0);
  for (const item of all) {
    // an invisible group does not count as a box around something
    let { parent } = item;
    while (parent && (parent.isGroup || parent.mergedInto)) parent = parent.mergedInto && !parent.isGroup ? parent.mergedInto : parent.parent;
    item.parent = parent;
  }
  for (const item of open) {
    let best = item.parent;
    for (const outer of outers) {
      if (outer === item || outer.cell.order > item.cell.order || area(outer.box) <= area(item.box) * 1.2) continue;
      if (best && area(outer.box) >= area(best.box)) continue;
      if (!contains(outer.box, item.box) || isInside(outer, item)) continue;
      best = outer;
    }
    item.parent = best;
  }
}

function isInside(item, possibleAncestor) {
  for (const ancestor of ancestors(item)) if (ancestor === possibleAncestor) return true;
  return false;
}

/** Loose text: the label of the shape it is in, of an icon next to it, of an arrow, or the title of a box. */
function placeTexts(all, edges, note) {
  const live = all.filter((item) => !item.mergedInto && !item.isGroup);
  const filled = new Set(live.filter((item) => !item.isText && (item.label || item.links)).map((item) => item.parent).filter(Boolean));
  for (const item of live) if (item.isText && item.links && item.parent) filled.add(item.parent);
  const texts = live.filter((item) => item.isText && item.label && !item.links);
  const waiting = [];

  const inShape = new Map();
  for (const text of texts) {
    if (text.parent && !filled.has(text.parent)) {
      if (!inShape.has(text.parent)) inShape.set(text.parent, []);
      inShape.get(text.parent).push(text);
    } else {
      waiting.push(text);
    }
  }
  for (const [shape, parts] of inShape) {
    shape.label = [shape.label, joinTexts(parts)].filter(Boolean).join('\n');
    shape.rows?.push(...joinTexts(parts).split('\n').map((line) => ({ cells: [line] })));
    for (const part of parts) merge(part, shape);
  }

  const bare = live.filter((item) => !item.isText && !item.label && !filled.has(item) && area(item.box) > 0 && item.cell.shape !== 'line');
  const paths = edges.filter((edge) => !edge.labels.length).map((edge) => ({ edge, points: pathOf(edge) }));
  for (const text of waiting) {
    const nextTo = nearest(bare.filter((item) => !item.label && isBeside(text.box, item.box)), (item) => {
      const gap = gaps(text.box, item.box);
      return Math.max(gap.x, gap.y, 0);
    });
    const along = text.label.length <= LONGEST_ARROW_TEXT
      ? nearest(paths.filter(({ edge }) => !edge.labels.length), ({ edge, points }) => distanceToPath(points, text.box) - (isDecision(edge.from) ? DECISION_BONUS : 0)) : undefined;
    const isCaption = nextTo && nextTo.distance <= NEAR && (isIcon(nextTo.item)
      ? isCentered(text.box, nextTo.item.box) || !(along?.distance < nextTo.distance)
      : nextTo.item.links > 0 && !(along?.distance < nextTo.distance));
    if (isCaption) {
      nextTo.item.label = text.label;
      merge(text, nextTo.item);
    } else if (along && along.distance <= NEAR) {
      along.item.edge.labels = [text.label];
      along.item.edge.texts = [{ text: text.label, at: positionOn(along.item.points, center(text.box)) }];
      text.isArrowText = true;
      note('arrowTexts', text.label);
    }
  }

  placeCounts(waiting.filter((text) => !text.mergedInto && !text.isArrowText && COUNT.test(text.label)), edges);
  // what is left inside a box without a title, at its top or bottom, is the title
  for (const text of waiting) {
    const outer = text.parent;
    if (text.mergedInto || text.isArrowText || text.isCount || !outer || outer.label) continue;
    const { y } = center(text.box);
    const share = (y - outer.box.y) / (outer.box.height || 1);
    if (share > 0.25 && share < 0.85) continue;
    outer.label = text.label;
    merge(text, outer);
  }
  return waiting.filter((text) => !text.mergedInto && !text.isArrowText);
}

/** Only class and entity diagrams can show these, so the texts also stay loose. */
function placeCounts(texts, edges) {
  const ends = edges.flatMap((edge) => {
    const points = pathOf(edge);
    return [{ edge, point: points[0], at: -1 }, { edge, point: points[points.length - 1], at: 1 }];
  });
  for (const text of texts) {
    const free = ends.filter(({ edge, at }) => ![...edge.texts, ...edge.counts].some((other) => other.at * at > 0.5));
    const end = nearest(free, ({ point }) => distanceToBox(point, text.box));
    if (!end || end.distance > NEAR_END) continue;
    end.item.edge.counts.push({ text: text.label, at: end.item.at });
    text.isCount = true;
  }
}

/** Where on a path the nearest place to a point is, from -1 to 1. */
function positionOn(points, point) {
  let length = 0;
  let best;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const step = Math.hypot(b.x - a.x, b.y - a.y);
    const share = step ? Math.min(1, Math.max(0, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / step ** 2)) : 0;
    const distance = Math.hypot(a.x + (b.x - a.x) * share - point.x, a.y + (b.y - a.y) * share - point.y);
    if (!best || distance < best.distance) best = { distance, at: length + step * share };
    length += step;
  }
  return length ? (best.at / length) * 2 - 1 : 0;
}

/** The first text above everything else is the title of the drawing, unless there are several side by side. */
function takeTitle(texts, roots) {
  if (!roots.length) return undefined;
  const top = roots.reduce((min, item) => Math.min(min, item.box.y), Infinity);
  const [first, second] = texts.filter((text) => text.box.y + text.box.height <= top + 4).sort((a, b) => a.box.y - b.box.y);
  if (!first || first.label.length > 100 || (second && gaps(first.box, second.box).y < 0)) return undefined;
  return first;
}

const isIcon = ({ cell }) => Boolean(cell.style.image) || /^(mxgraph|image)/.test(cell.shape);
/** An arrow may well run through the caption below an icon. */
const isCentered = (text, box) => Math.abs(center(text).x - center(box).x) < Math.max(6, box.width / 5);
const isDecision = (item) => mermaidShape(item.cell).shape === 'diamond';

function isBeside(text, box) {
  const gap = gaps(text, box);
  return (gap.y >= -4 && gap.x < -Math.min(text.width, box.width) * 0.5) || (gap.x >= -4 && gap.y < -Math.min(text.height, box.height) * 0.5);
}

function nearest(list, distanceOf) {
  let best;
  for (const item of list) {
    const distance = distanceOf(item);
    if (!best || distance < best.distance) best = { item, distance };
  }
  return best;
}

/** Roughly where draw.io draws the arrow. */
function pathOf({ cell, from, to }) {
  const { style, points } = cell;
  const a = center(from.box);
  const b = center(to.box);
  const fixed = (prefix, box) => (style[`${prefix}X`] !== undefined && style[`${prefix}Y`] !== undefined
    ? { x: box.x + box.width * parseFloat(style[`${prefix}X`]), y: box.y + box.height * parseFloat(style[`${prefix}Y`]) } : undefined);
  const leave = (box, towards) => {
    const middle = center(box);
    const dx = towards.x - middle.x;
    const dy = towards.y - middle.y;
    const scale = Math.min(box.width / 2 / (Math.abs(dx) || 1e-9), box.height / 2 / (Math.abs(dy) || 1e-9), 1);
    return { x: middle.x + dx * scale, y: middle.y + dy * scale };
  };
  const square = /orthogonal|elbow|segment|entityRelation/.test(style.edgeStyle ?? '');
  const side = (box, other) => {
    const middle = center(box);
    const gap = gaps(box, other);
    if (gap.x >= gap.y) return { x: center(other).x > middle.x ? box.x + box.width : box.x, y: middle.y };
    return { x: middle.x, y: center(other).y > middle.y ? box.y + box.height : box.y };
  };
  const start = (cell.source ? fixed('exit', from.box) : cell.start) ?? (points.length ? leave(from.box, points[0]) : square ? side(from.box, to.box) : leave(from.box, b));
  const end = (cell.target ? fixed('entry', to.box) : cell.end) ?? (points.length ? leave(to.box, points[points.length - 1]) : square ? side(to.box, from.box) : leave(to.box, a));
  if (points.length || !square) return [start, ...points, end];
  const gap = gaps(from.box, to.box);
  if (gap.x >= gap.y) {
    const x = (start.x + end.x) / 2;
    return [start, { x, y: start.y }, { x, y: end.y }, end];
  }
  const y = (start.y + end.y) / 2;
  return [start, { x: start.x, y }, { x: end.x, y }, end];
}

function toLinks(edges, note) {
  const links = [];
  for (const edge of edges) {
    const from = resolve(edge.from);
    const to = resolve(edge.to);
    if (from !== to && (isInside(from, to) || isInside(to, from))) {
      // Mermaid cannot draw an arrow between a box and something in it
      from.links--;
      to.links--;
      note('arrowsToOwnBox', `${from.label || '?'} → ${to.label || '?'}${edge.labels.length ? ` (${edge.labels.join(' ')})` : ''}`);
      continue;
    }
    links.push({ ...edge, from, to });
  }
  return joinWaypoints(links);
}

/** A waypoint is a dot that joins two lines. With one line in and one out it is just a bend. */
function joinWaypoints(links) {
  const at = new Map();
  for (const link of links) {
    for (const item of new Set([link.from, link.to])) {
      if (item.cell.shape !== 'waypoint' || item.label) continue;
      if (!at.has(item)) at.set(item, []);
      at.get(item).push(link);
    }
  }
  let result = links;
  for (const dot of at.keys()) {
    const touching = result.filter((link) => link.from === dot || link.to === dot);
    if (touching.length !== 2 || touching.some((link) => link.from === link.to)) continue;
    // turn both so that the first ends at the dot and the second starts there
    let [first, second] = touching;
    if (first.from === dot && second.to === dot) [first, second] = [second, first];
    if (first.from === dot) first = turn(first);
    if (second.to === dot) second = turn(second);
    const joined = {
      ...first, to: second.to, endEnd: second.endEnd, endHead: second.endHead, dashed: first.dashed && second.dashed,
      labels: [...first.labels, ...second.labels], ...joinPlaced(first, second),
    };
    dot.isBend = true;
    dot.links = 0;
    result = result.filter((link) => !touching.includes(link)).concat(joined);
  }
  return result.sort((a, b) => a.order - b.order);
}

/** Two halves of a line: a text at the bend is in the middle of the whole line. */
function joinPlaced(first, second) {
  const half = (texts, shift) => texts.map(({ text, at }) => ({ text, at: (at + shift) / 2 }));
  const joined = (key) => [...half(first[key], -1), ...half(second[key], 1)];
  return { texts: joined('texts'), counts: joined('counts') };
}

export function turn(link) {
  const mirror = (texts) => texts.map(({ text, at }) => ({ text, at: -at })).reverse();
  return {
    ...link, from: link.to, to: link.from, startEnd: link.endEnd, endEnd: link.startEnd, startHead: link.endHead, endHead: link.startHead,
    labels: [...link.labels].reverse(), texts: mirror(link.texts), counts: mirror(link.counts),
  };
}

/** Keeps what has a text, an arrow or something in it, and builds the tree of boxes. */
function selectItems(all, links, note) {
  const linked = new Set(links.flatMap((link) => [link.from, link.to]));
  const candidates = all.filter((item) => !item.mergedInto && !item.isArrowText && !item.isBend);
  for (const item of candidates) {
    if (linked.has(item)) {
      item.shown = true;
      if (!item.label) item.label = iconName(item.cell);
    } else {
      item.shown = !item.isText && !item.isGroup && item.cell.shape !== 'line' && Boolean(item.label);
    }
  }
  const visibleParent = (item) => {
    for (const ancestor of ancestors(item)) if (candidates.includes(ancestor) && !ancestor.isText && !ancestor.isGroup) return ancestor;
    return undefined;
  };
  const candidateSet = candidates.filter((item) => item.shown);
  const counts = new Map();
  for (const item of candidateSet) {
    for (const ancestor of ancestors(item)) counts.set(ancestor, (counts.get(ancestor) ?? 0) + 1);
  }
  // a box without a title is worth drawing if it separates some shapes from others
  for (const item of candidates) {
    if (item.shown || item.isText || item.isGroup) continue;
    const inside = counts.get(item) ?? 0;
    if (inside > 1 && inside < candidateSet.length) item.shown = true;
  }
  const roots = [];
  for (const item of candidates) {
    if (!item.shown) {
      if (!item.isText && !item.isGroup) note('plainShapes', '');
      continue;
    }
    let parent = visibleParent(item);
    while (parent && !parent.shown) parent = visibleParent(parent);
    (parent ? parent.children : roots).push(item);
  }
  const isFrame = (item) => !item.label && !linked.has(item) && item.children.length > 0;
  /** Takes out boxes without a title that separate nothing: around a single shape, or alone in another box. */
  const simplify = (list, parent) => {
    let result = list.flatMap((item) => {
      item.children = simplify(item.children, item);
      return isFrame(item) && item.children.length === 1 ? item.children : [item];
    });
    while (result.length === 1 && isFrame(result[0])) result = result[0].children;
    for (const item of result) item.shownParent = parent;
    return result;
  };
  return simplify(roots, undefined);
}
