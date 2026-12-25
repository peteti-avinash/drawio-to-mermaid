import { turn } from './diagram.js';
import { isMethod } from './fields.js';
import { isCrowsFoot, isNote } from './kind.js';
import { flowDirection, NO_WIDTH, plain, sortItems, spreadDirection, straighten, titleLines } from './mermaid.js';
import { uniqueIds } from './names.js';

const CROWS_FEET = { ERone: '1', ERmandOne: '1', ERmany: '*', ERoneToMany: '1..*', ERzeroToMany: '0..*', ERzeroToOne: '0..1' };
const START = { triangle: '<|', composition: '*', aggregation: 'o', arrow: '<', none: '' };
const END = { triangle: '|>', composition: '*', aggregation: 'o', arrow: '>', none: '' };
/** The parent or the whole comes first, so that Mermaid draws it above the others. */
const FIRST = { triangle: 3, composition: 2, aggregation: 2, none: 1, arrow: 0 };

/**
 * @param {{links: import('./diagram.js').Link[], title?: string}} diagram
 * @param {NonNullable<ReturnType<typeof import('./kind.js').readKind>>} kind
 * @param {{direction?: string}} options
 * @param {(kind: string, text?: string) => void} note
 */
export function writeClasses({ links, title }, { boxes, frames, notes, extras }, options, note) {
  const relations = links.filter(({ from, to }) => !isNote(from) && !isNote(to)).map((link) => readRelation(link, note));
  const items = boxes.map((box) => box.item);
  const written = relations.map(({ link }) => ({ ...link, startEnd: 'none', endEnd: 'arrow' }));
  const direction = options.direction ?? flowDirection(written) ?? spreadDirection(items);
  const boxOf = new Map(boxes.map((box) => [box.item, box]));
  const sorted = sortItems(items, direction).map((item) => boxOf.get(item));
  const titles = sorted.map((box) => box.heading.join(' '));
  const names = uniqueIds(titles, 'Class');
  const ids = new Map(sorted.map((box, i) => [box.item, names[i]]));

  const lines = [...titleLines(title), 'classDiagram'];
  if (direction !== 'TD') lines.push(`  direction ${direction}`);
  const write = (box, indent) => {
    const id = ids.get(box.item);
    const heading = box.heading.map(plain).join('<br>');
    if (!heading) note('noTitle', id);
    const members = [...box.annotations.map((text, i) => (i ? `#lt;#lt;${plain(text)}#gt;#gt;` : `<<${text}>>`)), ...writeMembers(box)];
    const head = `${indent}class ${id}${heading && heading !== id ? `["${heading}"]` : ''}`;
    if (!members.length) lines.push(head);
    else lines.push(`${head} {`, ...members.map((line) => `${indent}  ${line}`), `${indent}}`);
  };

  const groups = new Map();
  for (const box of sorted) {
    const frame = box.item.shownParent;
    groups.set(frame, [...(groups.get(frame) ?? []), box]);
  }
  for (const box of groups.get(undefined) ?? []) write(box, '  ');
  // Mermaid has no groups inside groups here
  const around = frames.filter((frame) => groups.has(frame));
  const groupNames = uniqueIds([...names, ...around.map((frame) => frame.label)], 'Group').slice(names.length);
  around.forEach((frame, i) => {
    lines.push(`  namespace ${groupNames[i]} {`);
    for (const box of groups.get(frame)) write(box, '    ');
    lines.push('  }');
    if (frame.label && frame.label !== groupNames[i]) note('renamed', frame.label);
  });
  for (const frame of frames) if (frame.label && !groups.has(frame)) note('groups', frame.label);

  const rank = new Map(sorted.map((box, i) => [box.item, i]));
  relations.sort((a, b) => rank.get(a.link.from) - rank.get(b.link.from) || rank.get(a.link.to) - rank.get(b.link.to) || a.link.order - b.link.order);
  for (const { link, arrow, start, end, label } of relations) {
    const count = (texts) => (texts.length ? `"${relationText(texts.join(' ')).replace(`*${NO_WIDTH}`, '*')}" ` : '');
    lines.push(`  ${ids.get(link.from)} ${count(start)}${arrow} ${count(end)}${ids.get(link.to)}${label.length ? ` : ${relationText(label.join('\n'))}` : ''}`);
  }
  for (const item of notes) {
    const at = [...new Set(links.filter(({ from, to }) => from === item || to === item).map(({ from, to }) => ids.get(from === item ? to : from)).filter(Boolean))];
    const text = `"${item.label.split('\n').map(plain).join('<br>')}"`;
    if (at.length) for (const id of at) lines.push(`  note for ${id} ${text}`);
    else lines.push(`  note ${text}`);
  }
  for (const item of extras) {
    lines.push(`  note "${item.label.split('\n').map(plain).join('<br>')}"`);
    note('textNotes', item.label);
  }
  return `${lines.join('\n')}\n`;
}

const relationText = (text) => text.split('\n').map((line) => plain(line).replace(/:/g, '#58;').replace(/(#\w+;)|;/g, (match, entity) => entity ?? '#59;')).join('<br>');

function endOf({ name, filled }) {
  if (/^diamond/.test(name)) return filled ? 'composition' : 'aggregation';
  if (/^block/.test(name)) return filled ? 'arrow' : 'triangle';
  return /^(?:classic|open|async)/i.test(name) ? 'arrow' : 'none';
}

const isKnownEnd = (head) => ['none', 'dash', 'baseDash'].includes(head.name) || isCrowsFoot(head) || endOf(head) !== 'none';

function readRelation(original, note) {
  let link = original;
  if (!isKnownEnd(link.startHead) || !isKnownEnd(link.endHead)) note('ends', `${link.from.heading ?? link.from.label} → ${link.to.heading ?? link.to.label}`);
  const difference = FIRST[endOf(link.startHead)] - FIRST[endOf(link.endHead)];
  if (difference < 0) link = turn(link);
  else if (!difference && link === original) link = straightLine(link);
  const [startEnd, endEnd] = [endOf(link.startHead), endOf(link.endHead)];
  const texts = [...link.texts, ...link.counts];
  const isLabel = ({ at, text }) => Math.abs(at) <= 0.5 || /^(?:<<|«).*(?:>>|»)$/.test(text);
  const at = (test, head) => {
    const own = texts.filter((text) => test(text.at) && !isLabel(text)).map(({ text }) => text);
    return own.length ? own : isCrowsFoot(head) ? [CROWS_FEET[head.name] ?? '1'] : [];
  };
  return {
    link,
    arrow: `${START[startEnd]}${link.dashed ? '..' : '--'}${END[endEnd]}`,
    start: at((x) => x < -0.5, link.startHead),
    end: at((x) => x > 0.5, link.endHead),
    label: texts.filter(isLabel).map(({ text }) => text),
  };
}

/** A line that looks the same from both ends starts at what comes first in the drawing. */
function straightLine(link) {
  const turned = straighten({ ...link, startEnd: 'none', endEnd: 'none' });
  return turned.from === link.from ? link : turn(link);
}

function writeMembers(box) {
  const { sections, rows } = box;
  const drawnAll = (key) => rows.length > 1 && rows.every((row) => row[key]);
  const marks = { underlined: !box.isTable && !drawnAll('underlined'), italic: !drawnAll('italic') };
  return sections.flatMap((section, i) => section.map((row) => {
    const text = row.cells.filter(Boolean).join(' ').replace(/^([+\-#~])\s+/, '$1');
    const mark = marks.underlined && row.underlined ? '$' : marks.italic && row.italic ? '*' : '';
    return (isMethod(text) || (i > 0 && !box.isTable && /^[^()]*[\p{L}\p{N}_$>][^()]*\(.*\)/u.test(text)) ? writeMethod(text) : writeField(text)) + mark;
  }));
}

/** Mermaid puts every line with a closing bracket among the methods. */
const writeField = (text) => closeText(generics(text)).replace(/\)/g, '#41;');

/** Mermaid adds the colon before the type by itself. */
function writeMethod(text) {
  const at = text.lastIndexOf(')') + 1;
  const type = text.slice(at).replace(/^\s*(?::(?!:)|->|=>|→)\s*/, '').replace(/\s*[;,]$/, '').trim();
  return closeText(generics(text.slice(0, at))) + (type && ` ${closeText(generics(type))}`);
}

/** At the end, * and $ mean abstract and static. */
const closeText = (text) => text.replace(/[*$]$/, (char) => (char === '*' ? '#42;' : '#36;'));

/** List<int> is List~int~ in Mermaid, as long as there is only one. */
function generics(text) {
  if (/^[^<>~]*[\p{L}\p{N}_]<[^<>~]+>[^<>~]*$/u.test(text)) {
    const [before, inside, after] = text.split(/[<>]/);
    return `${plain(before)}~${plain(inside)}~${after && plain(`.${after}`).slice(1)}`;
  }
  return plain(text);
}
