import { COUNT, turn } from './diagram.js';
import { readField, readHabits } from './fields.js';
import { isCrowsFoot } from './kind.js';
import { plain, sortItems, straighten, titleLines } from './mermaid.js';
import { uniqueIds } from './names.js';

/** From zero or one to one or more. An end that does not say whether there can be none is not exact. */
const ENDS = {
  ERone: { count: 'one', exact: false }, ERmandOne: { count: 'one', exact: true }, ERzeroToOne: { count: 'oneOrNone', exact: true },
  ERmany: { count: 'anyNumber', exact: false }, ERoneToMany: { count: 'atLeastOne', exact: true }, ERzeroToMany: { count: 'anyNumber', exact: true },
};
const START = { one: '||', oneOrNone: '|o', anyNumber: '}o', atLeastOne: '}|' };
const END = { one: '||', oneOrNone: 'o|', anyNumber: 'o{', atLeastOne: '|{' };
const isMany = (count) => count === 'anyNumber' || count === 'atLeastOne';

/**
 * @param {{links: import('./diagram.js').Link[], title?: string}} diagram
 * @param {NonNullable<ReturnType<typeof import('./kind.js').readKind>>} kind
 * @param {(kind: string, text?: string) => void} note
 */
export function writeEntities({ links, title }, { boxes, frames, extras }, note) {
  for (const frame of frames) if (frame.label) note('groups', frame.label);
  for (const item of extras) note('extras', item.label);
  const boxOf = new Map(boxes.map((box) => [box.item, box]));
  const sorted = sortItems(boxes.map((box) => box.item), 'TD').map((item) => boxOf.get(item));
  const titles = sorted.map((box) => [...box.annotations.map((text) => `«${text}»`), ...box.heading].join(' '));
  const names = uniqueIds(titles, 'Table');
  const ids = new Map(sorted.map((box, i) => [box.item, names[i]]));
  const habitsOf = readHabits(sorted);

  const lines = [...titleLines(title), 'erDiagram'];
  sorted.forEach((box, i) => {
    if (!titles[i]) note('noTitle', names[i]);
    const head = `  ${names[i]}${titles[i] && titles[i] !== names[i] ? `["${entityName(titles[i])}"]` : ''}`;
    const fields = box.rows.flatMap((row) => writeField(row, habitsOf(box.rows), titles[i] || names[i], note));
    if (fields.length) lines.push(`${head} {`, ...fields.map((line) => `    ${line}`), '  }');
    else lines.push(head);
  });

  const rank = new Map(sorted.map((box, i) => [box.item, i]));
  const relations = links.map((link) => readRelation(link, note));
  relations.sort((a, b) => rank.get(a.link.from) - rank.get(b.link.from) || rank.get(a.link.to) - rank.get(b.link.to) || a.link.order - b.link.order);
  for (const { link, start, end, label } of relations) {
    lines.push(`  ${ids.get(link.from)} ${START[start]}${link.dashed ? '..' : '--'}${END[end]} ${ids.get(link.to)} : "${plain(label)}"`);
  }
  return `${lines.join('\n')}\n`;
}

/** Mermaid has no percent sign in these names. */
const entityName = (text) => plain(text).replace(/%/g, '#37;');

function writeField({ cells }, habits, table, note) {
  const field = readField(cells, habits);
  if (!field.words && !field.type) {
    if (field.marks.length) note('emptyKeys', `${table}: ${field.marks.join(' ')}`);
    return field.comment ? [`_ _ "${plain(field.comment)}"`] : [];
  }
  const label = `${table}: ${field.words ? field.name : field.type}`;
  if (field.marks.some((mark) => !/^(?:PK|FK|UK)$/i.test(mark))) note('keys', `${label} ${field.marks.join(' ')}`);
  if (!field.type) note('untyped', label);
  if (/[^ -~]/.test(`${field.name}${field.type}`)) note('alphabets', label);
  const parts = [field.type || '_', field.words ? field.name : '_'];
  if (field.keys.length) parts.push(field.keys.join(', '));
  if (field.comment) parts.push(`"${plain(field.comment)}"`);
  return [parts.join(' ')];
}

function readCount(text) {
  const parts = text.replace(/[^\d*nm∞]+/gi, ' ').trim().toLowerCase().split(' ');
  const last = parts[parts.length - 1];
  const many = !/^\d+$/.test(last) || Number(last) > 1;
  if (!many) return parts[0] === '0' ? 'oneOrNone' : 'one';
  return parts.length > 1 && parts[0] !== '0' ? 'atLeastOne' : 'anyNumber';
}

function readRelation(original, note) {
  let link = original;
  const read = () => {
    const texts = [...link.texts, ...link.counts].map((text) => ({ ...text }));
    let exact = true;
    const end = (head, test) => {
      const written = texts.find(({ text, at }) => test(at) && COUNT.test(text));
      const drawn = isCrowsFoot(head) ? ENDS[head.name] ?? { count: 'one', exact: false } : undefined;
      const count = written && readCount(written.text);
      // a number that says the same as the line, or says what the line leaves open, needs no text
      if (written && (!drawn || drawn.count === count || (!drawn.exact && isMany(drawn.count) === isMany(count)))) {
        written.isUsed = true;
        return count;
      }
      if (!drawn?.exact) exact = false;
      return drawn?.count ?? 'one';
    };
    const start = end(link.startHead, (at) => at < -0.5);
    const finish = end(link.endHead, (at) => at > 0.5);
    return { link, start, end: finish, exact, label: texts.filter((text) => !text.isUsed).sort((a, b) => a.at - b.at).map(({ text }) => text.replace(/\n/g, ' ')).join(' ') };
  };
  let relation = read();
  // the one side first, so that Mermaid draws it above the many
  const straight = isMany(relation.start) === isMany(relation.end) ? straighten({ ...link, startEnd: 'none', endEnd: 'none' }).from !== link.from : isMany(relation.start);
  if (straight) {
    link = turn(link);
    relation = read();
  }
  if (!relation.exact) note('assumed', [link.from, link.to].map((item) => (item.heading ?? item.label) || '?').join(' – '));
  return relation;
}
