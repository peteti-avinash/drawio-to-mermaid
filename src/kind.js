import { hasKey, isMethod, isType, readField, readHabits } from './fields.js';
import { iconName, mermaidShape } from './shapes.js';

const ANNOTATION = /^(?:<<|«)\s*([^<>«»{}]+?)\s*(?:>>|»)$/;
const RULE = /^[-_=–—\s]{3,}$/;

export const isCrowsFoot = (head) => /^ER/.test(head.name);
export const isNote = ({ cell }) => /^note\d?$/.test(cell.shape);
const isTable = ({ cell }) => cell.shape === 'table' || cell.style.childLayout === 'tableLayout';
const isPlain = (item) => !item.isText && ['rect', 'round'].includes(mermaidShape(item.cell).shape) && mermaidShape(item.cell).exact && !iconName(item.cell);

/**
 * Sorts out what the shapes of a drawing are if it is a class or an entity diagram.
 *
 * @param {{items: import('./diagram.js').Item[], links: import('./diagram.js').Link[]}} diagram
 * @returns {{type: 'class' | 'er', boxes: Box[], frames: Item[], notes: Item[], extras: Item[]} | undefined} nothing if a flowchart says more
 *
 * @typedef {import('./diagram.js').Item} Item
 *
 * @typedef {object} Box
 * @property {Item} item
 * @property {string[]} heading
 * @property {string[]} annotations
 * @property {import('./diagram.js').Row[][]} sections the rows between the dividers
 * @property {import('./diagram.js').Row[]} rows without dividers
 * @property {boolean} isTable
 * @property {boolean} isRuled with a line between fields and methods, even if there are none
 */
export function readKind({ items, links }) {
  if (links.some(({ from, to }) => from.children.length || to.children.length)) return undefined;
  const linked = new Set(links.flatMap(({ from, to }) => [from, to]));
  const leaves = [];
  const frames = [];
  const walk = (list) => {
    for (const item of list) {
      (item.children.length ? frames : leaves).push(item);
      walk(item.children);
    }
  };
  walk(items);
  const notes = leaves.filter((item) => isNote(item) && item.label);
  const others = leaves.filter((item) => !notes.includes(item));
  const feet = links.filter(({ startHead, endHead }) => isCrowsFoot(startHead) || isCrowsFoot(endHead));
  const hasFeet = feet.length > 0 && feet.length >= links.length / 2;
  const boxes = others.map((item) => readBox(item, hasFeet));
  const full = boxes.filter((box) => box?.rows.length);
  const extras = others.filter((item, i) => !boxes[i] && !linked.has(item));
  if (boxes.filter(Boolean).length < 2 || others.some((item, i) => !boxes[i] && linked.has(item)) || extras.length > full.length / 2) return undefined;

  const found = { boxes: boxes.filter(Boolean), frames, notes, extras };
  const rows = full.flatMap((box) => box.rows);
  const methods = rows.filter(({ cells }) => isMethod(cells.join(' ')));
  // fields in a box of their own, below a title that is a text above it
  const isTorn = found.boxes.some(({ heading, rows }) => !rows.length && heading.length > 1 && isField(heading[0]));
  if (hasFeet && !isTorn && !notes.length && extras.length <= full.length / 3 && methods.length <= rows.length / 10) {
    const habitsOf = readHabits(full);
    const fields = full.flatMap((box) => box.rows.map(({ cells }) => readField(cells, habitsOf(box.rows))));
    if (fields.filter(({ words }) => words > 0 && words < 5).length >= fields.length * 0.7) return { type: 'er', ...found };
  }
  const drawnAsClass = links.some(({ startHead, endHead }) => [startHead, endHead].some(({ name, filled }) => /^diamond/.test(name) || (/^block/.test(name) && !filled)));
  const clear = full.filter((box) => box.isTable || looksLikeClass(box));
  const enough = clear.length >= full.length * 0.6 && full.length >= found.boxes.length / 2;
  return clear.length && (enough || (drawnAsClass && clear.length >= full.length / 3)) ? { type: 'class', ...found } : undefined;
}

const SIGNED = /^[+\-#~]\s*[\p{L}_$<«/]/u;
const isMember = (line) => SIGNED.test(line) || isMethod(line) || /^[\p{L}_$][\p{L}\p{N}_$ ]*\s*:\s*\S/u.test(line) || line.split(/\s+/).some(isType);

function looksLikeClass({ isRuled, rows }) {
  return isRuled || rows.some(({ cells }) => isMember(cells.join(' ')));
}

const LONGEST_SIGNATURE = 12;
const openBrackets = (text) => (text.match(/\(/g)?.length ?? 0) - (text.match(/\)/g)?.length ?? 0);

/** A long method is often written over several lines, up to its closing bracket. */
function joinSignatures(rows) {
  const result = [];
  for (let i = 0; i < rows.length; i++) {
    let row = rows[i];
    if (row.cells.length === 1 && openBrackets(row.cells[0]) > 0) {
      let text = row.cells[0];
      for (let next = i + 1; next < rows.length && next <= i + LONGEST_SIGNATURE && rows[next].cells.length === 1 && !SIGNED.test(rows[next].cells[0]); next++) {
        text += ` ${rows[next].cells[0]}`;
        if (openBrackets(text) > 0) continue;
        row = { ...row, cells: [text] };
        i = next;
        break;
      }
    }
    result.push(row);
  }
  return result;
}

const LIST = /^[\p{L}_][\p{L}\p{N}_]*(?:\s*,\s*[\p{L}_][\p{L}\p{N}_]*)+$/u;
const isField = (line) => hasKey(line) || line.split(/\s+/).slice(1).some(isType);
/** The title and the fields of a table that is one text. */
function splitTable(lines) {
  const rest = lines.slice(1);
  if (isField(lines[0]) || (rest.length < 2 && !rest.some(hasKey))) return undefined;
  return { heading: lines[0], rows: rest.flatMap((line) => (LIST.test(line) ? line.split(/\s*,\s*/) : [line])).map((line) => ({ cells: [line] })) };
}

function readBox(item, isTableText) {
  let { heading, rows } = item;
  if (!rows) {
    if (!isPlain(item) || !item.label) return undefined;
    // a plain rectangle: only a title, or a whole class in one text
    const lines = item.label.split('\n');
    const start = lines.findIndex((line, i) => i > 0 && !ANNOTATION.test(line) && !(i === 1 && ANNOTATION.test(lines[0])));
    const rest = start > 0 ? lines.slice(start) : [];
    const isClass = rest.length > 0 && !isField(lines[0]) && rest.filter(isMember).length >= rest.length * 0.6;
    heading = isClass ? lines.slice(0, start).join('\n') : item.label;
    rows = isClass ? rest.map((line) => ({ cells: [line] })) : [];
    if (isTableText) ({ heading, rows } = splitTable(lines) ?? { heading, rows });
  }
  const sections = [[]];
  for (const row of joinSignatures(rows)) {
    if (row.isDivider || RULE.test(row.cells.join(' '))) sections.push([]);
    else if (row.cells.some(Boolean)) sections[sections.length - 1].push(row);
  }
  const lines = (heading ?? '').split('\n').filter(Boolean);
  const annotations = [];
  const title = lines.filter((line) => {
    const match = lines.length > 1 && ANNOTATION.exec(line);
    if (match) annotations.push(match[1]);
    return !match;
  });
  if (!annotations.length) {
    const first = sections.flat()[0];
    const match = first && ANNOTATION.exec(first.cells.join(' '));
    if (match) {
      annotations.push(match[1]);
      for (const section of sections) if (section[0] === first) section.shift();
    }
  }
  if (!title.length && !isTable(item)) {
    // the header is empty, and the name in the first row
    const [first, second] = sections.flat();
    if (second && first.cells.length === 1 && !isMember(first.cells[0]) && isMember(second.cells[0])) {
      title.push(first.cells[0]);
      for (const section of sections) if (section[0] === first) section.shift();
    }
  }
  const isRuled = sections.length > 1;
  const used = sections.filter((section, i) => section.length || i === 0);
  return { item, heading: title, annotations, sections: used, rows: used.flat(), isTable: isTable(item), isRuled };
}
