import { edgeTexts } from './cells.js';
import { area, center, contains, distanceToBox, gaps } from './geometry.js';
import { mermaidEnd } from './shapes.js';

/** An arrow that ends this close to a lifeline is meant to touch it. */
const REACH = 30;
const BARE_REACH = 100;
const JOIN = 100;
/** A text this close to an arrow is meant as its label. */
const NEAR = 30;
/** A text this close to the top of a frame, or to a line that divides it, is meant as its condition. */
const CONDITION = 45;
/** What is this far away from all lifelines is another drawing on the same page. */
const ASIDE = 250;
const ABOVE = 120;
const BELOW = 80;

const KEYWORDS = new Map(Object.entries({
  alt: 'alt', alternative: 'alt', alternatives: 'alt', loop: 'loop', opt: 'opt', option: 'opt', optional: 'opt',
  par: 'par', parallel: 'par', critical: 'critical', break: 'break', ref: 'ref', sd: 'sd',
}));

/**
 * @typedef {import('./cells.js').Cell} Cell
 * @typedef {{cell: Cell, box: Cell['box']}} Lifeline the box includes the bars below it
 * @typedef {{cell: Cell, label: string, isActor: boolean, x: number, head: number, box: Cell['box']}} Participant
 * @typedef {{from: Participant, to: Participant, label: string, dashed: boolean, head: 'arrow' | 'open' | 'cross' | 'none', both: boolean, y: number, order: number}} Message
 * @typedef {{type: 'message', message: Message} | {type: 'note', side: 'over' | 'left of' | 'right of', from: Participant, to: Participant, label: string}
 *   | {type: 'open', keyword: string, label: string} | {type: 'section', keyword: string, label: string} | {type: 'close'}
 *   | {type: 'activate' | 'deactivate', participant: Participant}} Step
 */

const isLifeline = (cell) => cell.shape === 'umlLifeline';
const isFrame = (cell) => cell.shape === 'umlFrame';
const bottom = (box) => box.y + box.height;
const right = (box) => box.x + box.width;
const oneLine = (text) => text.replace(/\n/g, ' ');

/**
 * Finds the sequence diagrams of a page. There may be several, and other
 * drawings next to them.
 *
 * @param {Cell[]} cells
 * @returns {{sequences: {lifelines: Lifeline[], cells: Cell[]}[], rest: Cell[]}}
 */
export function splitSequences(cells) {
  const lifelines = cells.filter((cell) => isLifeline(cell) && !cell.hidden).map((cell) => ({ cell, box: withBars(cell.box, cells) })).sort((a, b) => a.box.y - b.box.y);
  if (lifelines.length < 2) return { sequences: [], rest: cells };

  const byId = new Map(cells.map((cell) => [cell.id, cell]));
  const spans = cells.filter((cell) => !cell.hidden && (cell.edge || isFrame(cell))).map((cell) => spanOf(cell, byId)).filter(Boolean);
  const bands = joinSingles(divideBands(lifelines, spans)).map((band) => ({ lifelines: band, box: outline(band.map(({ box }) => box)), cells: [] }));

  const own = new Map(bands.flatMap((band) => band.lifelines.map(({ cell }) => [cell, band])));
  const around = new Set(lifelines.flatMap(({ cell }) => ancestors(cell)));
  const strangers = connectedElsewhere(cells, byId, own, bands);
  const places = new Map();
  const placeOf = (cell) => {
    if (!places.has(cell)) {
      places.set(cell, undefined); // in a damaged file, a cell can lead back to itself
      places.set(cell, findPlace(cell));
    }
    return places.get(cell);
  };
  function findPlace(cell) {
    if (own.has(cell)) return own.get(cell);
    if (cell.edge) {
      const ends = [byId.get(cell.source), byId.get(cell.target)].filter((end) => end && end !== cell);
      if (ends.some((end) => strangers.has(end))) return undefined;
      for (const end of ends) if (!end.edge && placeOf(end)) return placeOf(end);
      const points = [cell.start, ...cell.points, cell.end].filter(Boolean);
      return ends.length && !points.length ? undefined : nearestBand(points.length ? outline(points) : cell.box);
    }
    // a bar can belong to a lifeline of another diagram, if somebody moved it
    if (own.has(cell.parent)) {
      const gap = gaps(cell.box, own.get(cell.parent).box);
      return gap.x > 0 || gap.y > 0 ? nearestBand(cell.box) : own.get(cell.parent);
    }
    if (cell.parent && (cell.parent.edge || strangers.has(cell.parent))) return placeOf(cell.parent);
    if (strangers.has(cell)) return undefined;
    // what is in a container belongs together, unless the diagram is in it as well
    if (cell.parent?.vertex && !isFrame(cell.parent) && !around.has(cell.parent) && !lifelines.some(({ box }) => contains(cell.parent.box, box, 40))) return placeOf(cell.parent);
    return nearestBand(cell.box);
  }
  function nearestBand(box) {
    const { x, y } = center(box);
    let best;
    for (const band of bands) {
      const aside = gaps(box, band.box).x;
      const off = gaps({ x, y, width: 0, height: 0 }, band.box).y;
      const isAround = box.y < band.box.y && bottom(box) > bottom(band.box);
      const isAbove = y < band.box.y;
      if (aside > ASIDE || (off > 0 && !isAround && (isAbove ? band.box.y - bottom(box) > ABOVE : box.y - bottom(band.box) > BELOW))) continue;
      // a text between two diagrams is more likely the title of the lower one
      const distance = Math.max(aside, 0) + (isAround ? 0 : Math.max(off, 0) * (isAbove ? 1 : 2));
      if (!best || distance < best.distance) best = { band, distance };
    }
    return best?.band;
  }

  const rest = [];
  for (const cell of cells) {
    const band = placeOf(cell);
    if (band) band.cells.push(cell);
    else rest.push(cell);
  }
  return { sequences: bands.map((band) => ({ lifelines: band.lifelines, cells: band.cells })), rest };
}

function ancestors(cell) {
  const result = [];
  for (let { parent } = cell; parent; { parent } = parent) result.push(parent);
  return result;
}

/** Some lifelines are only as high as their head, and the bars below them are shapes of their own. */
function withBars(box, cells) {
  const { x } = center(box);
  let end = bottom(box);
  const bars = cells.filter((cell) => cell.vertex && !cell.hidden && !cell.label && isBarShape(cell) && Math.abs(center(cell.box).x - x) < 12).sort((a, b) => a.box.y - b.box.y);
  const next = Math.min(...cells.filter((cell) => isLifeline(cell) && cell.box.y > box.y && Math.abs(center(cell.box).x - x) < 12).map((cell) => cell.box.y));
  for (const bar of bars) if (bar.box.y < end + 250 && bar.box.y < next) end = Math.max(end, bottom(bar.box));
  return { ...box, height: end - box.y };
}

/** A lifeline that begins above or below all others still belongs to them. */
function joinSingles(parts) {
  const bands = parts.filter((part) => part.length > 1);
  const singles = parts.filter((part) => part.length < 2).flat();
  if (!bands.length) return [singles];
  for (const single of singles) {
    const distance = (band) => {
      const { x, y } = gaps(single.box, outline(band.map(({ box }) => box)));
      return x > ASIDE || y > ABOVE ? Infinity : Math.max(x, 0) + Math.max(y, 0);
    };
    const nearest = bands.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    if (distance(nearest) < Infinity) nearest.push(single);
  }
  return bands;
}

/** Diagrams can be below or next to each other. */
function divideBands(lifelines, spans) {
  const rows = [];
  for (const lifeline of [...lifelines].sort((a, b) => a.box.y - b.box.y)) {
    const row = rows.at(-1);
    if (row && (lifeline.box.y < row.bottom - 5 || isRepeated(lifeline, row.lifelines))) {
      row.lifelines.push(lifeline);
      row.bottom = Math.max(row.bottom, bottom(lifeline.box));
    } else {
      rows.push({ lifelines: [lifeline], bottom: bottom(lifeline.box) });
    }
  }
  if (rows.length > 1) return rows.flatMap((row) => divideBands(row.lifelines, spans));

  const sorted = [...lifelines].sort((a, b) => center(a.box).x - center(b.box).x);
  const box = outline(lifelines.map((lifeline) => lifeline.box));
  const inside = spans.filter((span) => span.y < bottom(box) && bottom(span) > box.y);
  for (let i = 2; i <= sorted.length - 2; i++) {
    const [left, x] = [center(sorted[i - 1].box).x, center(sorted[i].box).x];
    if (!hasGap(inside, left, x)) continue;
    const parts = [sorted.slice(0, i), sorted.slice(i)];
    const hasArrows = (part) => inside.some((span) => span.isArrow && span.x < center(part.at(-1).box).x && right(span) > center(part[0].box).x);
    if (parts.every(hasArrows)) return parts.flatMap((part) => divideBands(part, spans));
  }
  return [lifelines];
}

/** Is there a place between two lifelines that nothing goes across? */
function hasGap(spans, from, to) {
  let covered = from;
  for (const span of [...spans].sort((a, b) => a.x - b.x)) {
    if (right(span) <= covered) continue;
    if (Math.min(span.x, to) - covered > 5) return true;
    covered = right(span);
  }
  return to - covered > 5;
}

/** From where to where an arrow or a frame goes. */
function spanOf(cell, byId) {
  if (cell.vertex) return cell.box;
  const ends = [[cell.source, cell.start], [cell.target, cell.end]].map(([id, point]) => {
    const terminal = byId.get(id);
    return terminal && !terminal.edge ? center(terminal.box) : point;
  });
  return ends.every(Boolean) ? { ...outline([...ends, ...cell.points]), isArrow: true } : undefined;
}

/** The smallest box around boxes or points. */
function outline(parts) {
  const x = Math.min(...parts.map((part) => part.x));
  const y = Math.min(...parts.map((part) => part.y));
  return { x, y, width: Math.max(...parts.map((part) => part.x + (part.width ?? 0))) - x, height: Math.max(...parts.map((part) => part.y + (part.height ?? 0))) - y };
}

/** Some people draw the participants again below the lifelines. */
function isRepeated({ cell, box }, above) {
  return box.height < 150 && above.some((other) => Math.abs(center(other.box).x - center(box).x) < 8 && other.cell.label === cell.label);
}

/** Shapes that are joined by arrows, but not to a lifeline, are another drawing. */
function connectedElsewhere(cells, byId, own, bands) {
  const plain = (cell) => cell?.vertex && !cell.hidden && !isFrame(cell) && cell.shape !== 'note' && !isBarShape(cell);
  const ownerOf = (cell) => {
    for (let current = cell; current; current = current.parent) if (own.has(current)) return current;
    return undefined;
  };
  const neighbours = new Map();
  const join = (a, b) => neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
  for (const cell of cells) {
    if (!cell.edge || cell.hidden) continue;
    const from = byId.get(cell.source);
    const to = byId.get(cell.target);
    if (!from || !to || from === to) continue;
    join(from, to);
    join(to, from);
  }
  const strangers = new Set();
  const seen = new Set();
  for (const start of neighbours.keys()) {
    if (seen.has(start)) continue;
    const group = [];
    const waiting = [start];
    seen.add(start);
    while (waiting.length) {
      const cell = waiting.pop();
      group.push(cell);
      for (const next of neighbours.get(cell) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        waiting.push(next);
      }
    }
    const box = outline(group.map((cell) => cell.box));
    if (group.every((cell) => plain(cell) && !ownerOf(cell)) && !bands.some((band) => contains(band.box, box))) for (const cell of group) strangers.add(cell);
  }
  return strangers;
}

const isBarShape = ({ box, shape, style }) => (shape === '' || shape === 'rect') && box.width <= 40 && (box.height > box.width || style.perimeter === 'orthogonalPerimeter');

/**
 * Works out who sends what to whom, and in which order.
 *
 * @param {{lifelines: Lifeline[], cells: Cell[]}} sequence
 * @param {(kind: string, text?: string) => void} note
 * @returns {{participants: Participant[], steps: Step[], messages: Message[], title?: string}}
 */
export function readSequence({ lifelines, cells }, note) {
  const shown = [];
  for (const cell of cells) {
    if (!cell.hidden) shown.push(cell);
    else if (cell.vertex || cell.edge) note('hidden', cell.label);
  }
  const byId = new Map(shown.map((cell) => [cell.id, cell]));
  const frames = shown.filter(isFrame).map((cell) => ({ cell, label: cell.label, box: cell.box, dividers: [], isTitle: false }));
  const frameNames = nameFrames(frames, shown);
  const others = shown.filter((cell) => !isFrame(cell) && !frameNames.has(cell));
  const participants = readParticipants(lifelines, others, note);
  const owner = new Map(participants.flatMap((participant) => participant.cells.map((cell) => [cell, participant])));

  // everything else that has a text, until it finds its place
  const loose = new Set();
  const bars = [];
  const labels = new Map();
  for (const cell of others) {
    if (!cell.vertex || owner.has(cell)) continue;
    if (cell.parent?.edge) {
      if (cell.label) labels.set(cell.parent, [...(labels.get(cell.parent) ?? []), cell]);
      continue;
    }
    const participant = isBarShape(cell) && !cell.label && participantOfBar(cell, participants, owner);
    if (participant) bars.push({ cell, participant, box: cell.box });
    else if (participants.some((other) => other.label === cell.label && Math.abs(other.x - center(cell.box).x) < REACH)) continue; // its name again, at the bottom
    else if (cell.label) loose.add(cell);
    else if (cell.shape === 'umlDestroy') note('destroyed');
    else if (!(cell.shape === 'line' && divide(cell, cell.box, '')) && cell.shape !== 'group') note('plainShapes');
  }
  const barOf = new Map(bars.map((bar) => [bar.cell, bar]));

  /** Lines across a frame separate its parts. */
  function divide(cell, box, label) {
    const covered = (frame) => Math.min(right(box), right(frame.box)) - Math.max(box.x, frame.box.x);
    const y = center(box).y;
    const frame = frames.filter((entry) => y > entry.box.y && y < bottom(entry.box) && covered(entry) > entry.box.width * 0.7 && box.width < entry.box.width * 1.3)
      .sort((a, b) => area(a.box) - area(b.box))[0];
    if (!frame) return false;
    frame.dividers.push({ y, label });
    return true;
  }
  for (const cell of loose) {
    if (cell.shape === 'line' && cell.box.width > cell.box.height && divide(cell, cell.box, cell.label)) loose.delete(cell);
  }

  const messages = [];
  const anchors = new Map();
  for (const cell of others) {
    if (!cell.edge || owner.has(cell)) continue;
    const label = edgeTexts(cell, labels.get(cell)).join('\n');
    let from = findEnd(cell, 'start');
    let to = findEnd(cell, 'end');
    const start = mermaidEnd(cell.style.startArrow);
    const end = mermaidEnd(cell.style.endArrow ?? 'classic');
    const hasHead = [start.end, end.end].some((head) => head !== 'none');
    const describe = () => `${from.participant?.label || '?'} → ${to.participant?.label || '?'}${label ? ` (${label})` : ''}`;
    if (!hasHead && from.point && to.point && Math.abs(from.point.y - to.point.y) < 6 && (!label || /^\s*(\[|else)/i.test(label))
      && divide(cell, outline([from.point, to.point]), label)) continue;
    const noteEnd = [from.cell, to.cell].find((other) => other && loose.has(other) && other.shape !== 'text');
    const other = from.participant ?? to.participant;
    if (noteEnd && other && !label && !(from.participant && to.participant)) {
      anchors.set(noteEnd, other); // the line from a note to what it is about
      continue;
    }
    const isVertical = !cell.points.length && Math.abs(from.point.x - to.point.x) < 10 && Math.abs(from.point.y - to.point.y) > 20;
    if (isVertical && !label && from.participant === to.participant) {
      note('looseLines'); // a lifeline that is drawn as a line
      continue;
    }
    if (!from.participant && !to.participant) {
      note(hasHead || label ? 'looseArrows' : 'looseLines', hasHead || label ? describe() : '');
      continue;
    }
    joinNext(from, to, cell.style.startArrow);
    joinNext(to, from, cell.style.endArrow);
    // an arrow points at its receiver, wherever the line was started
    const headAtStart = isPointer(start.end) && !isPointer(end.end);
    if (headAtStart) [from, to] = [to, from];
    const head = headAtStart ? cell.style.startArrow : cell.style.endArrow ?? 'classic';
    const y = from.point.y;
    if (!from.participant || !to.participant || (from.participant === to.participant && !from.isExact !== !to.isExact && !cell.points.length)) {
      outside(cell, from, to, label);
      continue;
    }
    if (from.isGuess || to.isGuess) note('snapped', describe());
    if (!start.exact || !end.exact) note('ends', describe());
    messages.push({
      cell, from: from.participant, to: to.participant, fromBar: from.bar, toBar: to.bar, y, endY: to.point.y, label, order: cell.order,
      dashed: cell.style.dashed === '1' || cell.style.dashed === 'true', head: headStyle(head),
      both: isPointer(start.end) && isPointer(end.end), left: Math.min(from.point.x, to.point.x), right: Math.max(from.point.x, to.point.x),
      reach: Math.max(from.point.x, to.point.x, ...cell.points.map((point) => point.x)),
    });
  }

  /** An arrow that stops just before the next lifeline is meant to go there. */
  function joinNext(end, other, headName) {
    if (end.participant || !other.participant || mermaidEnd(headName).end === 'circle') return;
    const { x } = other.participant;
    const direction = Math.sign(end.point.x - x);
    const next = participants.filter((participant) => (participant.x - end.point.x) * direction > 0).sort((a, b) => (a.x - b.x) * direction)[0];
    const missing = next && Math.abs(next.x - end.point.x);
    if (missing > JOIN || !(missing <= Math.abs(end.point.x - x)) || end.point.y < next.box.y || end.point.y > bottom(next.box) + 60) return;
    Object.assign(end, { participant: next, bar: barAt(next, end.point), isGuess: true });
  }

  /** Mermaid has no arrows from or to nowhere. A note keeps the text at its place in time. */
  function outside(cell, from, to, label) {
    const isKnown = from.participant && (!to.participant || from.isExact) ? from : to;
    const unknown = isKnown === from ? to : from;
    messages.push({
      cell, outside: isKnown.participant, isIncoming: isKnown === to, isLeft: unknown.point.x < isKnown.participant.x, y: isKnown.point.y, endY: isKnown.point.y, label, order: cell.order,
      from: isKnown.participant, to: isKnown.participant, fromBar: isKnown.bar, toBar: isKnown.bar,
      left: Math.min(from.point.x, to.point.x), right: Math.max(from.point.x, to.point.x), reach: Math.max(from.point.x, to.point.x),
    });
  }

  function findEnd(cell, side) {
    const terminal = byId.get(side === 'start' ? cell.source : cell.target);
    const point = pointOf(cell, side);
    if (terminal && !terminal.edge) {
      const bar = barOf.get(terminal);
      const participant = bar?.participant ?? ownerAround(terminal);
      if (participant) return { participant, bar: bar ?? barAt(participant, point), point: { x: participant.x, y: point.y }, isExact: true, cell: terminal };
      if (!isFrame(terminal)) return { point, cell: terminal };
    }
    let best;
    for (const bar of bars) {
      const distance = distanceToBox(point, bar.box);
      if (distance <= 12 && (!best || distance < best.distance)) best = { participant: bar.participant, bar, distance };
    }
    for (const participant of participants) {
      const { box, head } = participant;
      const atHead = distanceToBox(point, { ...box, height: head });
      const distance = atHead <= 12 ? Math.min(atHead, Math.abs(participant.x - point.x)) : Math.abs(participant.x - point.x);
      if (distance > (participant.isBare ? BARE_REACH : REACH) || point.y < participant.box.y - 20 || point.y > bottom(participant.box) + 60) continue;
      if (!best || distance < best.distance - 6) best = { participant, bar: barAt(participant, point), distance };
    }
    if (!best) return { point };
    return { participant: best.participant, bar: best.bar, point, isExact: best.distance <= 12, isGuess: best.distance > 12 };
  }
  function ownerAround(cell) {
    for (let current = cell; current; current = current.parent) if (owner.has(current)) return owner.get(current);
    return undefined;
  }
  function barAt(participant, { y }) {
    // the innermost one is drawn last
    return bars.findLast((bar) => bar.participant === participant && y >= bar.box.y - 3 && y <= bottom(bar.box) + 3);
  }
  function pointOf(cell, side) {
    const isStart = side === 'start';
    const fixed = (terminal, prefix) => (terminal && !terminal.edge && cell.style[`${prefix}Y`] !== undefined ? {
      x: terminal.box.x + terminal.box.width * (parseFloat(cell.style[`${prefix}X`]) || 0) + (parseFloat(cell.style[`${prefix}Dx`]) || 0),
      y: terminal.box.y + terminal.box.height * (parseFloat(cell.style[`${prefix}Y`]) || 0) + (parseFloat(cell.style[`${prefix}Dy`]) || 0),
    } : undefined);
    const source = byId.get(cell.source);
    const target = byId.get(cell.target);
    const known = (which) => (which === 'start' ? fixed(source, 'exit') ?? (source && !source.edge ? undefined : cell.start) : fixed(target, 'entry') ?? (target && !target.edge ? undefined : cell.end));
    const own = known(side);
    if (own) return own;
    // attached somewhere along the line: at the height of the next point
    const terminal = isStart ? source : target;
    const next = (isStart ? cell.points[0] : cell.points.at(-1)) ?? known(isStart ? 'end' : 'start');
    if (!terminal || terminal.edge) return next ?? center(terminal?.box ?? cell.box);
    const within = (end, y) => Math.min(bottom(end.box), Math.max(end.box.y + (isLifeline(end) ? headOf(end) : 0), y));
    // draw.io goes from the middle of the source to the nearest place on the target
    const y = next ? next.y : source && target ? within(target, center(source.box).y) : center(terminal.box).y;
    return { x: center(terminal.box).x, y: within(terminal, y) };
  }

  messages.sort((a, b) => a.y - b.y || a.endY - b.endY || a.order - b.order);
  const title = readTitle(loose, frames, participants, note);
  readConditions(frames, loose, (text) => /^\s*(\[|else\b)/i.test(text.label));
  labelMessages(messages, loose, note);
  readConditions(frames, loose, (text, frame) => textBox(text).x < frame.box.x + frame.box.width * 0.4);

  const events = [];
  for (const message of messages) {
    if (!message.outside) {
      events.push({ y: message.y, message, box: { x: Math.min(message.from.x, message.to.x), width: Math.abs(message.from.x - message.to.x) }, order: message.order });
      continue;
    }
    const { outside: participant, isIncoming, isLeft, label } = message;
    note('outside', `${isIncoming ? '→ ' : ''}${participant.label}${isIncoming ? '' : ' →'}${label ? ` (${label})` : ''}`);
    if (!label) continue;
    const text = isIncoming === isLeft ? `→ ${label}` : `← ${label}`;
    events.push({
      y: message.y, box: { x: participant.x, width: 0 }, order: message.order,
      note: { side: isLeft ? 'left of' : 'right of', from: participant, to: participant, label: text },
    });
  }
  for (const cell of loose) {
    const place = noteFor(cell, participants, anchors.get(cell));
    if (cell.shape !== 'note') note('textNotes', cell.label);
    events.push({ y: cell.shape === 'text' ? center(cell.box).y : cell.box.y, box: { x: place.from.x, width: place.to.x - place.from.x }, order: cell.order, note: { ...place, label: wrap(cell.label) } });
  }

  const steps = toSteps(frames.filter((frame) => !frame.isTitle), events, participants, note);
  addActivations(steps, bars, note);
  return { participants, steps: steps.map(({ step }) => step), messages: messages.filter((message) => !message.outside), title };
}

const isPointer = (head) => head === 'arrow' || head === 'cross';
const headOf = (cell) => Math.min(parseFloat(cell.style.size) || 40, cell.box.height);

function headStyle(name = 'none') {
  if (mermaidEnd(name).end === 'cross') return 'cross';
  if (mermaidEnd(name).end !== 'arrow') return 'none';
  return /^open/.test(name) ? 'open' : 'arrow';
}

/** The name of a frame can also be a text of its own in the corner. */
function nameFrames(frames, shown) {
  const names = new Set();
  for (const frame of frames) {
    if (frame.label) continue;
    const { style } = frame.cell;
    const corner = { ...frame.box, width: parseFloat(style.width) || 60, height: parseFloat(style.height) || 30 };
    const text = shown.find((cell) => cell.shape === 'text' && cell.label && !cell.parent?.edge && !names.has(cell) && contains(corner, { ...center(textBox(cell)), width: 0, height: 0 }));
    if (!text) continue;
    frame.label = text.label;
    names.add(text);
  }
  return names;
}

const isUpright = (points) => Math.max(...points.map(({ x }) => x)) - Math.min(...points.map(({ x }) => x)) < 10 && Math.abs(points[0].y - points.at(-1).y) > 100;

/** Any shape with a long line below it is a participant as well. */
function lifelinesFromLines(shown, participants) {
  const found = [];
  for (const cell of shown) {
    const isHeadless = cell.edge && [cell.style.startArrow, cell.style.endArrow ?? 'classic'].every((name) => mermaidEnd(name).end === 'none');
    let points;
    if (isHeadless && cell.start && cell.end) points = [cell.start, ...cell.points, cell.end];
    else if (cell.shape === 'line' && cell.box.height > 100 && cell.box.width < 20) points = [{ x: center(cell.box).x, y: cell.box.y }, { x: center(cell.box).x, y: bottom(cell.box) }];
    if (!points || cell.label || !isUpright(points)) continue;
    const { x } = points[0];
    const ys = points.map((point) => point.y);
    const [from, to] = [Math.min(...ys), Math.max(...ys)];
    if ([...participants, ...found].some((other) => Math.abs(other.x - x) < 20)) continue;
    const head = shown.filter((other) => other.vertex && other.label && !other.parent?.edge && other.shape !== 'note' && !isLifeline(other)
      && Math.abs(center(other.box).x - x) < 20 && other.box.y < from + 5 && Math.abs(bottom(other.box) - from) < 40 && other.box.height < 150)
      .sort((a, b) => Math.abs(bottom(a.box) - from) - Math.abs(bottom(b.box) - from))[0];
    if (!head) continue;
    found.push({ cell: head, cells: [head, cell], label: head.label, isActor: /actor/i.test(head.shape), x, head: head.box.height, box: { ...head.box, height: to - head.box.y } });
  }
  return found;
}

function readParticipants(lifelines, shown, note) {
  const participants = [];
  for (const { cell, box } of [...lifelines].sort((a, b) => a.box.y - b.box.y || a.cell.order - b.cell.order)) {
    const { x } = center(box);
    const same = participants.find((other) => Math.abs(other.x - x) < 8 && (other.label === cell.label || !cell.label));
    if (same) {
      same.cells.push(cell);
      same.box = { ...same.box, height: Math.max(bottom(same.box), bottom(box)) - same.box.y };
      continue;
    }
    participants.push({ cell, cells: [cell], label: cell.label, isActor: /actor/i.test(cell.style.participant ?? ''), x, head: headOf(cell), box });
  }

  const used = new Set();
  findNames(participants, shown, used);
  participants.push(...lifelinesFromLines(shown.filter((cell) => !used.has(cell)), participants));
  // an actor without a lifeline, next to the others
  for (const cell of shown) {
    if (!/^(umlActor|actor)$/.test(cell.shape) || used.has(cell) || cell.parent?.edge || participants.some(({ x }) => Math.abs(x - center(cell.box).x) < REACH)) continue;
    const height = Math.max(...participants.map(({ box }) => bottom(box))) - cell.box.y;
    participants.push({ cell, cells: [cell], label: cell.label, isActor: true, isBare: true, x: center(cell.box).x, head: cell.box.height, box: { ...cell.box, height } });
  }

  findNames(participants, shown, used);

  participants.sort((a, b) => a.x - b.x || a.cell.order - b.cell.order);
  const top = Math.min(...participants.map(({ box }) => box.y));
  participants.forEach((participant, index) => {
    if (!participant.label) {
      participant.label = participant.isActor ? 'Actor' : `Participant ${index + 1}`;
      note('unnamed', participant.label);
    }
    if (participant.box.y > top + 60 && !participant.isBare) note('created', participant.label);
    if (/^uml(Boundary|Entity|Control)$/.test(participant.cell.style.participant)) note('shapes', participant.label);
  });
  return participants;
}

/** An actor often has its name in a text above, below or next to it. */
function findNames(participants, shown, used) {
  const pairs = [];
  for (const participant of participants) {
    if (participant.label) continue;
    const width = Math.min(participant.box.width, 60);
    const head = { x: participant.x - width / 2, y: participant.box.y, width, height: participant.head };
    for (const cell of shown) {
      if (!cell.vertex || !cell.label || used.has(cell) || isLifeline(cell) || cell.parent?.edge || cell.shape === 'note' || /^\s*\[/.test(cell.label) || cell.label.length > 80) continue;
      const box = textBox(cell);
      const gap = gaps(box, head);
      if (gap.x > 40 || gap.y > 30 || (gap.x > 0 && gap.y > 0)) continue;
      pairs.push({ participant, cell, distance: Math.max(gap.x, 0) * 2 + Math.max(gap.y, 0) + Math.abs(center(box).x - participant.x) / 4 });
    }
  }
  for (const { participant, cell } of pairs.sort((a, b) => a.distance - b.distance)) {
    if (participant.label || used.has(cell)) continue;
    used.add(cell);
    participant.label = cell.label;
    participant.cells.push(cell);
    if (/actor/i.test(cell.shape)) participant.isActor = true;
  }
}

function participantOfBar(cell, participants, owner) {
  const isOn = ({ x, box }) => x > cell.box.x - 15 && x < right(cell.box) + 15 && cell.box.y < bottom(box) && bottom(cell.box) > box.y;
  const parent = owner.get(cell.parent);
  if (parent && isOn(parent)) return parent;
  return participants.filter(isOn).sort((a, b) => Math.abs(a.x - center(cell.box).x) - Math.abs(b.x - center(cell.box).x))[0];
}

/** Where the text of a cell is. The cell itself is often larger. */
function textBox(cell) {
  const { box, style, label } = cell;
  const size = parseFloat(style.fontSize) || 12;
  const widthOf = (line) => [...line].reduce((sum, char) => sum + (char > '\u2e80' ? 1 : 0.52), 0) * size;
  const rows = label.split('\n').map(widthOf);
  const room = style.whiteSpace === 'wrap' && box.width > size ? box.width : Infinity;
  const width = Math.min(room, Math.max(...rows));
  const height = rows.reduce((sum, row) => sum + Math.max(1, Math.ceil(row / room - 0.15)), 0) * size * 1.2;
  const isText = cell.shape === 'text';
  const align = style.align ?? (isText ? 'left' : 'center');
  const valign = style.verticalAlign ?? (isText ? 'top' : 'middle');
  return {
    x: align === 'left' ? box.x : align === 'right' ? right(box) - width : box.x + (box.width - width) / 2,
    y: valign === 'top' ? box.y : valign === 'bottom' ? bottom(box) - height : box.y + (box.height - height) / 2,
    width,
    height,
  };
}

/** The name of a frame or container around everything, or a text above the participants. */
function readTitle(loose, frames, participants, note) {
  const top = Math.min(...participants.map(({ box }) => box.y));
  const isAroundAll = (outer) => participants.every(({ x, box }) => x > outer.x && x < right(outer) && box.y >= outer.y - 10 && box.y < bottom(outer));
  const titles = [...loose].filter((cell) => cell.shape !== 'note' && (bottom(textBox(cell)) <= top + 5 || (cell.shape !== 'text' && isAroundAll(cell.box)))).sort((a, b) => a.box.y - b.box.y);
  let title;
  for (const cell of titles) {
    loose.delete(cell);
    if (title === undefined && cell.label.length <= 100) title = cell.label;
    else note('texts', cell.label);
  }
  for (const frame of frames) {
    const { word, rest } = readKeyword(frame.label);
    if (word !== 'sd' && !(isAroundAll(frame.box) && !KEYWORDS.get(word) && !frame.dividers.length)) continue;
    frame.isTitle = true;
    const name = word === 'sd' ? rest : frame.label;
    if (title === undefined) title = name || undefined;
    else if (name) note('texts', name);
  }
  return title && oneLine(title);
}

function readKeyword(label) {
  const [, first = '', rest = ''] = /^\s*[[<{(]*([\p{L}]+)[\]>})]*[\s:.\-–]*([^]*)$/u.exec(label) ?? [];
  return { word: first.toLowerCase(), rest: rest.trim() };
}

function readConditions(frames, loose, test) {
  for (const frame of frames) {
    frame.dividers.sort((a, b) => a.y - b.y);
    frame.conditions ??= [undefined, ...frame.dividers.map(({ label }) => label || undefined)];
  }
  const pairs = [];
  for (const cell of loose) {
    if (cell.shape === 'note') continue;
    const box = textBox(cell);
    for (const frame of frames) {
      if (!test(cell, frame) || frame.isTitle || KEYWORDS.get(readKeyword(frame.label).word) === 'ref') continue;
      const { x } = center(box);
      if (x < frame.box.x - 10 || x > right(frame.box) + 10) continue;
      [frame.box.y, ...frame.dividers.map(({ y }) => y)].forEach((y, index) => {
        const distance = box.y - y;
        if (distance > -14 && distance < CONDITION && bottom(box) < bottom(frame.box) + 10) pairs.push({ cell, frame, index, distance: Math.max(0, distance) + Math.max(0, box.x - frame.box.x) / 20 });
      });
    }
  }
  for (const { cell, frame, index } of pairs.sort((a, b) => a.distance - b.distance)) {
    if (!loose.has(cell) || frame.conditions[index] !== undefined) continue;
    frame.conditions[index] = cell.label;
    loose.delete(cell);
  }
}

/** Many people put a text above the arrow instead of writing on the arrow itself. Some put it below. */
function labelMessages(messages, loose, note) {
  const open = messages.filter((message) => !message.label);
  const texts = [...loose].filter((cell) => cell.shape === 'text' || (cell.style.strokeColor === 'none' && (cell.style.fillColor ?? 'none') === 'none'));
  const match = (isBelow) => {
    const pairs = [];
    for (const cell of texts) {
      const box = textBox(cell);
      for (const message of open) {
        const isSelf = message.from === message.to && !message.outside;
        const [from, to] = [Math.min(message.y, message.endY), Math.max(message.y, message.endY)];
        const across = Math.max(box.x, message.left) - Math.min(right(box), message.right);
        let distance;
        if (isSelf) {
          const beside = Math.max(box.x - Math.max(message.reach, message.right), message.left - right(box), 0);
          const off = Math.max(from - bottom(box), box.y - to, 0);
          if (beside > 25 || off > 12) continue;
          distance = beside / 3 + off;
        } else {
          if (across > 0) continue;
          const off = isBelow ? box.y - to : from - bottom(box);
          if (off < -box.height * 0.75 || off > NEAR) continue;
          distance = Math.abs(off) + Math.abs(center(box).x - (message.left + message.right) / 2) / 20;
        }
        pairs.push({ cell, message, distance });
      }
    }
    const result = new Map();
    const taken = new Set();
    let total = 0;
    for (const { cell, message, distance } of pairs.sort((a, b) => a.distance - b.distance)) {
      if (result.has(message) || taken.has(cell)) continue;
      result.set(message, cell);
      taken.add(cell);
      total += distance;
    }
    return { result, total };
  };
  const above = match(false);
  const below = match(true);
  const { result } = below.result.size > above.result.size || (below.result.size === above.result.size && below.total < above.total * 0.5) ? below : above;
  for (const [message, cell] of result) {
    message.label = cell.label;
    loose.delete(cell);
    note('arrowTexts', cell.label);
  }
}

/** Mermaid does not wrap the text of a note. */
function wrap(text, width = 50) {
  return text.split('\n').map((line) => {
    const rows = [''];
    for (const word of line.split(' ')) {
      if (rows.at(-1) && rows.at(-1).length + word.length >= width) rows.push(word);
      else rows.push([rows.pop(), word].filter(Boolean).join(' '));
    }
    return rows.join('\n');
  }).join('\n');
}

function noteFor(cell, participants, anchor) {
  const { box } = cell;
  if (anchor) return { side: 'over', from: anchor, to: anchor };
  const below = participants.filter(({ x }) => x >= box.x - 2 && x <= right(box) + 2);
  if (below.length) return { side: 'over', from: below[0], to: below.at(-1) };
  const { x } = center(box);
  const before = participants.findLast((participant) => participant.x < x);
  const after = participants.find((participant) => participant.x > x);
  const isNearer = after && (!before || after.x - right(box) < box.x - before.x);
  const participant = isNearer ? after : before;
  return { side: isNearer ? 'left of' : 'right of', from: participant, to: participant };
}

/** Puts the frames around the messages that are in them, and everything in order. */
function toSteps(frames, events, participants, note) {
  const nodes = frames.map((frame) => ({ frame, box: frame.box, sections: [frame.box.y, ...frame.dividers.map(({ y }) => y)].map((y) => ({ y, items: [] })) }))
    .sort((a, b) => area(b.box) - area(a.box) || a.frame.cell.order - b.frame.cell.order);
  const root = { sections: [{ y: -Infinity, items: [] }] };
  const put = (node, item) => (node.sections.findLast(({ y }) => y <= item.y) ?? node.sections[0]).items.push(item);
  nodes.forEach((node, index) => {
    // the smallest of the larger frames around its top
    const parent = nodes.slice(0, index).findLast((outer) => {
      const middle = center(node.box).x;
      return middle > outer.box.x && middle < right(outer.box) && node.box.y >= outer.box.y - 5 && node.box.y < bottom(outer.box) - 5;
    });
    put(parent ?? root, { y: node.box.y, order: node.frame.cell.order, node });
  });
  for (const event of events) {
    const { x, width } = event.box;
    const node = nodes.findLast(({ box }) => event.y >= box.y - 2 && event.y <= bottom(box) + 2 && x + width >= box.x - 5 && x <= right(box) + 5
      && (width === 0 || Math.min(x + width, right(box)) - Math.max(x, box.x) > 0));
    put(node ?? root, event);
  }

  const steps = [];
  const visit = (section) => {
    for (const item of section.items.sort((a, b) => a.y - b.y || a.order - b.order)) {
      if (item.node) visitFrame(item.node);
      else if (item.message) steps.push({ step: { type: 'message', message: item.message } });
      else steps.push({ step: { type: 'note', ...item.note } });
    }
  };
  const visitFrame = ({ frame, box, sections }) => {
    const { word, rest } = readKeyword(frame.label);
    let keyword = KEYWORDS.get(word);
    const known = Boolean(keyword);
    const name = known ? rest : frame.label;
    const conditions = frame.conditions.map((text) => plainCondition(text ?? ''));
    const inside = participants.filter(({ x }) => x >= box.x && x <= right(box));
    const hasContent = (section) => section.items.some((item) => (item.node ? item.node.sections.some(hasContent) : item.message));
    if (keyword === 'ref' || !sections.some(hasContent)) {
      // a box that stands for another diagram, or that has no arrows: its text is a note
      const texts = sections.flatMap(({ items }) => items.filter((item) => item.note));
      const label = [known ? frame.label.trim() : name, ...conditions, ...texts.map((item) => item.note.label)].filter(Boolean).join('\n');
      const others = sections.flatMap(({ items }) => items.filter((item) => !item.note));
      if (label) {
        note('frames', label);
        steps.push({ step: { type: 'note', side: 'over', from: inside[0] ?? participants[0], to: inside.at(-1) ?? inside[0] ?? participants.at(-1), label } });
      } else {
        note('plainShapes');
      }
      visit({ items: others });
      return;
    }
    if (sections.length > 1 && !['alt', 'par', 'critical'].includes(keyword)) {
      if (known || name) note('frames', frame.label);
      conditions[0] = [frame.label, conditions[0]].filter(Boolean).join(': ');
      keyword = 'alt';
    } else if (!keyword) {
      note('frames', frame.label);
      keyword = 'rect';
      const label = [name, conditions[0]].filter(Boolean).join('\n');
      steps.push({ frame, step: { type: 'open', keyword, label: '' } });
      if (label) steps.push({ step: { type: 'note', side: 'over', from: inside[0] ?? participants[0], to: inside.at(-1) ?? participants.at(-1), label } });
      sections.forEach(visit);
      steps.push({ frame, step: { type: 'close' } });
      return;
    } else {
      conditions[0] = [plainCondition(name), conditions[0]].filter(Boolean).join(' ');
    }
    sections.forEach((section, index) => {
      const type = index ? 'section' : 'open';
      steps.push({ frame, step: { type, keyword: index ? { alt: 'else', par: 'and', critical: 'option' }[keyword] : keyword, label: conditions[index] } });
      visit(section);
    });
    steps.push({ frame, step: { type: 'close' } });
  };
  root.sections.forEach(visit);
  return steps;
}

/** Mermaid puts brackets around a condition by itself. */
function plainCondition(text) {
  let inner = oneLine(text).trim();
  if (/^\[[^[\]]*\]$/.test(inner)) inner = inner.slice(1, -1).trim();
  inner = inner.replace(/^else\b[\s:]*/i, '');
  return /^\[[^[\]]*\]$/.test(inner) ? inner.slice(1, -1).trim() : inner;
}

/** The bars on a lifeline, from the first arrow that touches them to the last. */
function addActivations(steps, bars, note) {
  const before = new Map();
  const after = new Map();
  const add = (map, key, step) => map.set(key, [...(map.get(key) ?? []), step]);
  const list = [...steps];
  for (const bar of [...bars].sort((a, b) => a.box.y - b.box.y || b.box.height - a.box.height)) {
    const { participant } = bar;
    const touching = list.filter(({ step }) => step.type === 'message' && (step.message.fromBar === bar || step.message.toBar === bar));
    if (!touching.length) {
      note('bars', participant.label);
      continue;
    }
    const first = touching[0];
    const start = first.step.message.fromBar === bar ? -1 : 0;
    let end = list.indexOf(touching.at(-1));
    // a bar that goes on below a frame ends after it
    let depth = 0;
    for (let i = end + 1; i < list.length; i++) {
      const { frame, step } = list[i];
      if (step.type === 'open') {
        if (bottom(frame.box) > bottom(bar.box) + 5) break;
        depth++;
      } else if (step.type === 'close') {
        if (depth) {
          depth--;
          continue;
        }
        if (bottom(frame.box) > bottom(bar.box) + 5 || frame.box.y < bar.box.y - 5) break;
        end = i;
      }
    }
    add(start ? before : after, first, { step: { type: 'activate', participant } });
    add(after, list[end], { step: { type: 'deactivate', participant } });
  }
  steps.length = 0;
  for (const entry of list) {
    const closing = (after.get(entry) ?? []);
    steps.push(...(before.get(entry) ?? []), entry, ...closing.filter(({ step }) => step.type === 'activate'), ...closing.filter(({ step }) => step.type === 'deactivate'));
  }
}
