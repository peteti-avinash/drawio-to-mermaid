/** Words that start a line in a Mermaid sequence diagram, or that mean something in one. */
const RESERVED = new Set(['participant', 'actor', 'as', 'create', 'destroy', 'note', 'over', 'left', 'right', 'of', 'loop', 'alt', 'else', 'opt', 'par', 'par_over', 'and',
  'critical', 'option', 'break', 'rect', 'box', 'end', 'activate', 'deactivate', 'autonumber', 'off', 'title', 'link', 'links', 'properties', 'details',
  'wrap', 'nowrap', 'sequencediagram', 'acctitle', 'accdescr', 'constructor', 'prototype', 'tostring', 'valueof', 'hasownproperty']);

/** An invisible character. Before Mermaid 11.5, an arrow had to have a text. */
const NO_WIDTH = '#8203;';

/** @param {{participants: import('./sequence.js').Participant[], steps: import('./sequence.js').Step[], title?: string}} sequence */
export function writeSequence({ participants, steps, title }) {
  const ids = nameParticipants(participants);
  const lines = title ? ['---', `title: ${JSON.stringify(title)}`, '---'] : [];
  lines.push('sequenceDiagram');
  for (const participant of participants) {
    const id = ids.get(participant);
    lines.push(`  ${participant.isActor ? 'actor' : 'participant'} ${id}${id === participant.label ? '' : ` as ${escape(participant.label)}`}`);
  }

  let indent = '  ';
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const label = step.label ? ` ${escape(step.label)}` : '';
    if (step.type === 'message') {
      const { message } = step;
      const next = steps[i + 1];
      // "->>+" is short for a line with "activate" after the message, "-->>-" for one with "deactivate"
      const sign = next?.type === 'activate' && next.participant === message.to ? '+'
        : next?.type === 'deactivate' && next.participant === message.from ? '-' : '';
      if (sign) i++;
      lines.push(`${indent}${ids.get(message.from)}${arrow(message)}${sign}${ids.get(message.to)}: ${escape(message.label) || NO_WIDTH}`);
    } else if (step.type === 'note') {
      const place = step.from === step.to ? ids.get(step.from) : `${ids.get(step.from)},${ids.get(step.to)}`;
      lines.push(`${indent}Note ${step.side} ${place}:${label}`);
    } else if (step.type === 'open') {
      lines.push(`${indent}${step.keyword}${step.keyword === 'rect' ? ' rgba(128, 128, 128, 0.15)' : label}`);
      indent += '  ';
    } else if (step.type === 'section') {
      lines.push(`${indent.slice(2)}${step.keyword}${label}`);
    } else if (step.type === 'close') {
      indent = indent.slice(2);
      lines.push(`${indent}end`);
    } else {
      lines.push(`${indent}${step.type} ${ids.get(step.participant)}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function arrow({ dashed, head, both }) {
  const line = dashed ? '--' : '-';
  if (both) return `<<${line}>>`;
  if (head === 'none') return `${line}>`;
  if (head === 'cross') return `${line}x`;
  // an open head means "does not wait" on a solid line, but it is the usual head for the answer on a dashed one
  return head === 'open' && !dashed ? '-)' : `${line}>>`;
}

/** A name of one word is its own id. */
function nameParticipants(participants) {
  const ids = new Map();
  const used = new Set();
  for (const participant of participants) {
    const words = participant.label.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[A-Za-z0-9]+/g) ?? [];
    let base = '';
    for (const word of words) {
      if (base && base.length + word.length >= 24) break;
      base += (base ? '_' : '') + word.slice(0, 24);
    }
    if (/^\w{1,24}$/.test(participant.label)) base = participant.label;
    if (!/^[A-Za-z]/.test(base) || RESERVED.has(base.toLowerCase())) base = base ? `p_${base}` : 'p';
    let id = base === 'p' ? 'p1' : base;
    for (let i = 2; used.has(id.toLowerCase()); i++) id = base === 'p' ? `p${i}` : `${base}_${i}`;
    used.add(id.toLowerCase());
    ids.set(participant, id);
  }
  return ids;
}

/** Writes a text so that it is shown as it is. A # or ; would end the text. */
export function escape(text) {
  return text.split('\n').map((line) => line
    .replace(/[&<>#;]/g, (char) => ({ '&': '#amp;', '<': '#lt;', '>': '#gt;', '#': '#35;', ';': '#59;' })[char])
    .replace(/%(?=[%{])/g, '#37;')
    .replace(/\$(?=\$)/g, `$${NO_WIDTH}`))
    .join('<br/>')
    .replace(/^(?=:?(?:no)?wrap:)/, NO_WIDTH);
}
