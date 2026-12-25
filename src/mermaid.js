import { turn } from './diagram.js';
import { center, gaps } from './geometry.js';
import { mermaidShape, webLink } from './shapes.js';

const BRACKETS = {
  rect: ['[', ']'], round: ['(', ')'], stadium: ['([', '])'], subroutine: ['[[', ']]'], cylinder: ['[(', ')]'],
  circle: ['((', '))'], doublecircle: ['(((', ')))'], diamond: ['{', '}'], hexagon: ['{{', '}}'],
  slanted: ['[/', '/]'], trapezoid: ['[/', '\\]'], funnel: ['[\\', '/]'],
};

/** Words that mean something in a Mermaid flowchart, or that break it when used as an id. */
const RESERVED = new Set(['end', 'graph', 'flowchart', 'subgraph', 'style', 'linkstyle', 'classdef', 'class', 'click', 'default', 'interpolate',
  'href', 'call', 'direction', 'tb', 'td', 'bt', 'lr', 'rl', 'constructor', 'prototype', 'tostring', 'valueof', 'hasownproperty', 'root', 'o', 'x', 'v']);

export const DIRECTIONS = ['TD', 'LR', 'BT', 'RL'];

/**
 * @param {{items: import('./diagram.js').Item[], links: import('./diagram.js').Link[], title?: string}} diagram
 * @param {{direction?: string, colors?: boolean, math?: boolean}} options
 */
export function writeMermaid({ items, links, title }, { direction, colors = true, math = false } = {}) {
  const main = direction ?? flowDirection(links) ?? spreadDirection(items);
  const ids = nameItems(sortItems(items, main), main);
  const lines = [...titleLines(title), `flowchart ${main}`];
  const styles = new Map();

  const write = (item, indent) => {
    const id = ids.get(item);
    if (colors) addStyle(styles, item, id);
    if (!item.children.length) {
      const [open, close] = BRACKETS[mermaidShape(item.cell).shape];
      lines.push(`${indent}${id}${open}${quote(item.label, math)}${close}`);
      return;
    }
    lines.push(`${indent}subgraph ${id} [${quote(item.label, math)}]`);
    const own = links.filter((link) => isWithin(link.from, item) && isWithin(link.to, item));
    const inner = flowDirection(own) ?? spreadDirection(item.children);
    // Mermaid turns a box around by itself unless it says which way it goes
    if (item.children.length > 1) lines.push(`${indent}  direction ${inner === 'TD' ? 'TB' : inner}`);
    for (const child of sortItems(item.children, inner)) write(child, `${indent}  `);
    lines.push(`${indent}end`);
  };
  for (const item of sortItems(items, main)) write(item, '  ');

  const rank = new Map([...ids.keys()].map((item, index) => [item, index]));
  const thick = thickWidth(links);
  const written = links.map((link) => straighten(link, main)).sort((a, b) => rank.get(a.from) - rank.get(b.from) || rank.get(a.to) - rank.get(b.to) || a.order - b.order);
  for (const link of written) {
    const text = link.labels.length ? `|${quote(link.labels.join('\n'), math)}|` : '';
    lines.push(`  ${ids.get(link.from)} ${arrow(link, thick)}${text} ${ids.get(link.to)}`);
  }
  for (const [item, id] of ids) {
    const url = webLink(item.cell.link);
    if (url) lines.push(`  click ${id} href "${url}" _blank`);
  }
  let number = 0;
  for (const [style, members] of styles) {
    const name = `c${++number}`;
    lines.push(`  classDef ${name} ${style}`, `  class ${members.join(',')} ${name}`);
  }
  return `${lines.join('\n')}\n`;
}

export const titleLines = (title) => (title ? ['---', `title: ${JSON.stringify(title)}`, '---'] : []);

const isSymmetric = (link) => link.startEnd === link.endEnd;

/**
 * Mermaid arrows point forwards, so one with its head at the start is written
 * the other way round. The first shape of a link is also placed first, so a
 * plain line starts at the shape that comes first in the drawing.
 */
export function straighten(link, direction = 'TD') {
  const { from, to, startEnd, endEnd } = link;
  if (isSymmetric(link)) {
    const sideways = direction === 'LR' || direction === 'RL';
    const sign = direction === 'BT' || direction === 'RL' ? -1 : 1;
    const gap = gaps(from.box, to.box);
    const a = center(from.box);
    const b = center(to.box);
    const down = (b.y - a.y) * (sideways ? 1 : sign);
    const across = (b.x - a.x) * (sideways ? sign : 1);
    const step = (sideways ? gap.x > 0 : gap.y <= 0) ? across : down;
    return step < 0 ? turn(link) : link;
  }
  if (endEnd === 'arrow') return link;
  return startEnd === 'arrow' || endEnd === 'none' ? turn(link) : link;
}

function arrow({ startEnd, endEnd, dashed, width }, thick) {
  const heads = { none: ['', '-'], arrow: ['<', '>'], circle: ['o', 'o'], cross: ['x', 'x'] };
  const both = startEnd === endEnd && endEnd !== 'none';
  const start = both ? heads[endEnd][0] : '';
  const end = heads[endEnd][1];
  if (dashed) return `${start}-.-${end === '-' ? '' : end}`;
  if (width >= thick) return `${start}==${end === '-' ? '=' : end}`;
  return `${start}--${end}`;
}

/** Thick means thicker than the other arrows: some drawings use wide lines everywhere. */
function thickWidth(links) {
  const widths = links.map((link) => link.width).sort((a, b) => a - b);
  return Math.max(3, (widths[Math.floor(widths.length / 2)] ?? 1) * 2);
}

function isWithin(item, outer) {
  for (let current = item.shownParent; current; current = current.shownParent) if (current === outer) return true;
  return false;
}

/** Which way most arrows go. */
export function flowDirection(links) {
  const votes = { TD: 0, BT: 0, LR: 0, RL: 0 };
  for (const link of links) {
    if (link.from === link.to) continue;
    const { from, to } = straighten(link);
    const gap = gaps(from.box, to.box);
    const a = center(from.box);
    const b = center(to.box);
    // a line without a head says whether things are below or beside each other, but not which way
    if (gap.x > gap.y) votes[isSymmetric(link) || b.x >= a.x ? 'LR' : 'RL']++;
    else votes[isSymmetric(link) || b.y >= a.y ? 'TD' : 'BT']++;
  }
  const down = votes.TD + votes.BT;
  const across = votes.LR + votes.RL;
  if (!down && !across) return undefined;
  // the main flow goes one way, while side branches go both ways and count for less
  const lead = Math.abs(votes.LR - votes.RL) - Math.abs(votes.TD - votes.BT) || across - down;
  if (lead > 0) return votes.RL > votes.LR ? 'RL' : 'LR';
  return votes.BT > votes.TD ? 'BT' : 'TD';
}

/** Without arrows, Mermaid puts shapes side by side in TD and below each other in LR. */
export function spreadDirection(items) {
  const xs = items.map((item) => center(item.box).x);
  const ys = items.map((item) => center(item.box).y);
  const spread = (values) => values.reduce((max, value) => Math.max(max, value), -Infinity) - values.reduce((min, value) => Math.min(min, value), Infinity);
  return spread(ys) > spread(xs) ? 'LR' : 'TD';
}

export function sortItems(items, direction) {
  const sideways = direction === 'LR' || direction === 'RL';
  const sign = direction === 'BT' || direction === 'RL' ? -1 : 1;
  const key = (item) => {
    const { x, y } = center(item.box);
    return sideways ? [x * sign, y] : [y * sign, x];
  };
  return [...items].sort((a, b) => {
    const [a1, a2] = key(a);
    const [b1, b2] = key(b);
    return a1 - b1 || a2 - b2 || a.cell.order - b.cell.order;
  });
}

/** Ids come from the labels, so that changing one shape does not rename the others. */
function nameItems(items, direction) {
  const ids = new Map();
  const used = new Set();
  const visit = (item) => {
    const words = (item.cell.label || item.label).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) ?? [];
    let base = '';
    for (const word of words) {
      if (base && base.length + word.length >= 24) break;
      base += (base ? '_' : '') + word.slice(0, 24);
    }
    if (!/^[a-z]/.test(base) || RESERVED.has(base)) base = base ? `n_${base}` : 'n';
    let id = base === 'n' ? 'n1' : base;
    for (let i = 2; used.has(id); i++) id = base === 'n' ? `n${i}` : `${base}_${i}`;
    used.add(id);
    ids.set(item, id);
    for (const child of sortItems(item.children, direction)) visit(child);
  };
  items.forEach(visit);
  return ids;
}

export const NO_WIDTH = '#8203;';
/** Also has no width, but Markdown takes it for a space. */
const NO_WIDTH_SPACE = '#65279;';

/**
 * Writes a label so that it is shown as it is. Newer Mermaid versions read
 * labels as Markdown and replace the whole label by "Unsupported markdown" for
 * a list, a heading or a link. Mermaid may decode an entity such as #42; before
 * it reads the Markdown, so entities alone do not help: characters without
 * width keep the text from being Markdown at all.
 *
 * @param {string} text
 * @param {boolean} [math] keep $$formulas$$
 */
export function quote(text, math = false) {
  const pairs = /[*_~][^]*[*_~]/.test(text); // one of these alone means nothing in Markdown
  const lines = text.split('\n').map((line) => (math ? line.split(/(\$\$[^$"#<>&]+\$\$)/) : [line])
    .map((part, index) => (index % 2 ? part : escape(part, index === 0, pairs))).join(''));
  return `"${lines.join('<br/>') || ' '}"`;
}

const entities = (text) => text.replace(/./g, (char) => `#${char.charCodeAt(0)};${NO_WIDTH_SPACE}`);

/** Keeps formulas, icons, web addresses and links from being more than text. */
const withoutLinks = (text) => text
  .replace(/\$(?=\$)/g, `$${NO_WIDTH}`)
  .replace(/\b(fa[a-z]?):(?=fa-)/g, `$1:${NO_WIDTH}`)
  .replace(/\b(https?|ftp):(?=\/\/)/gi, `$1:${NO_WIDTH}`)
  .replace(/\bwww(?=\.)/gi, `$&${NO_WIDTH}`)
  .replace(/[\w.+-](?=@[\w-]+\.)/g, `$&${NO_WIDTH}`)
  .replace(/\](?=[([])/g, `]${NO_WIDTH}`);

/**
 * The same for class and entity diagrams, where Mermaid reads the Markdown
 * before it decodes entities, so that these are enough.
 */
export function plain(line) {
  const entity = (match) => match.replace(/./gu, (char) => `#${char.codePointAt(0)};`);
  const text = line
    .replace(/#(?=\w+;)/g, '#35;')
    .replace(/&/g, '#amp;').replace(/</g, '#lt;').replace(/>/g, '#gt;').replace(/"/g, '#quot;')
    .replace(/[{}\\`]|%(?=[%{])|(?<=%)%/g, entity)
    .replace(/\*+(?=\S)|(?<=\S)\*+|~+(?=\S)|(?<=\S)~+/g, /[*~][^]*[*~]/.test(line) ? entity : '$&')
    .replace(/(?<![\p{L}\p{N}_])_+(?=[^\s_])|(?<!_)__+(?![\p{L}\p{N}_])/gu, /_[^]*_/.test(line) ? entity : '$&');
  return withoutLinks(text)
    .replace(/\b(direction)\s+(?=(?:TB|TD|BT|LR|RL)\b)/g, '$1#32;') // changes the diagram, wherever it is
    .replace(/^(?:\d{1,9}[.)]|[-+*]|#{1,6})(?=\s|$)/, `$&${NO_WIDTH}`);
}

function escape(line, atStart, pairs) {
  let text = line
    .replace(/[&<>"#]/g, (char) => ({ '&': '#amp;', '<': '#lt;', '>': '#gt;', '"': '#quot;', '#': '#35;' })[char])
    .replace(/`/g, 'ˋ') // Markdown has no other way to say that this is not code
    .replace(/%(?=[%{])/g, '#37;');
  text = withoutLinks(text)
    // these need both: the entity where Mermaid decodes after Markdown, no width where it decodes before
    .replace(/\\(?=[n!-/:-@[-`{-~]|$)/g, `#92;${NO_WIDTH}`)
    .replace(/\*+(?=\S)|(?<=\S)\*+|~+(?=\S)|(?<=\S)~+/g, pairs ? entities : '$&')
    .replace(/(?<![\p{L}\p{N}_])_+(?=[^\s_])|(?<!_)__+(?![\p{L}\p{N}_])/gu, pairs ? entities : '$&');
  if (atStart) {
    text = text
      .replace(/^(?:\d{1,9}[.)]|[-+*]|(?:#35;){1,6})(?=\s|$)/, `$&${NO_WIDTH}`)
      .replace(/^[-=*_:|](?=[-=*_:|\s]+$)/, `$&${NO_WIDTH}`);
  }
  return text;
}

function hexColor(value) {
  return /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(value ?? '')?.[0].toLowerCase();
}

function brightness(color) {
  const digits = color.length === 4 ? color.replace(/[0-9a-f]/g, '$&$&') : color;
  const [red, green, blue] = [1, 3, 5].map((start) => parseInt(digits.slice(start, start + 2), 16) / 255);
  return 0.3 * red + 0.59 * green + 0.11 * blue;
}

function addStyle(styles, item, id) {
  const { style } = item.cell;
  const parts = [];
  const fill = hexColor(style.fillColor);
  const stroke = hexColor(style.strokeColor);
  const font = hexColor(style.fontColor);
  const white = (color) => color === '#ffffff' || color === '#fff';
  const black = (color) => color === '#000000' || color === '#000';
  if (item.isText) parts.push('fill:none', 'stroke:none');
  else if (fill && !white(fill)) parts.push(`fill:${fill}`);
  if (!item.isText && stroke && !black(stroke)) parts.push(`stroke:${stroke}`);
  if (item.isText || !fill || white(fill)) {
    if (font && !black(font)) parts.push(`color:${font}`);
  } else {
    // the text must not follow the light or dark theme of the page, and icons have theirs below them in draw.io
    const isInside = (style.verticalLabelPosition ?? 'middle') === 'middle' && (style.labelPosition ?? 'center') === 'center' && !item.children.length;
    parts.push(`color:${isInside && font ? font : brightness(fill) > 0.45 ? '#000' : '#fff'}`);
  }
  if (!parts.length) return;
  const text = parts.join(',');
  styles.set(text, [...(styles.get(text) ?? []), id]);
}
