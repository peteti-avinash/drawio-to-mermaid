import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { convert } from '../src/index.js';
import { escape } from '../src/mermaid-sequence.js';
import { arrow, lines, model, notes, shape } from './helpers.js';

const line = (id, x, label = id, style = '', [y, height] = [0, 500]) => shape(id, label, [x - 50, y, 100, height], `shape=umlLifeline;size=40;${style}`);
const A = line('A', 50);
const B = line('B', 250);
const C = line('C', 450);
const send = (id, from, to, y, label = id, style = 'endArrow=block;') => arrow(id, [from, y], [to, y], label, style);
const text = (id, label, x, y, width = 80) => shape(id, label, [x, y, width, 20], 'text;html=1;');
const frame = (id, label, box) => shape(id, label, box, 'shape=umlFrame;');
/** Without the participants. */
const steps = (...cells) => lines(...cells).filter((row) => !/^(participant|actor) /.test(row));

test('the example', () => {
  const read = (name) => readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8');
  assert.equal(convert(read('sign-in.drawio'))[0].code, read('sign-in.mmd'));
});

test('participants', () => {
  assert.deepEqual(lines(B, line('x', 50, 'Web page'), line('u', -150, 'User', 'participant=umlActor;'), line('e', 450, 'end'), line('n', 650, 'naïve;')), [
    'actor User', 'participant Web_page as Web page', 'participant B', 'participant p_end as end', 'participant naive as naïve#59;',
  ]);
  const same = lines(line('x', 50, 'Log'), line('y', 250, 'Log'), line('z', 450, '日本'));
  assert.deepEqual(same, ['participant Log', 'participant Log_2 as Log', 'participant p1 as 日本']);
});

test('participants without a name, or drawn in another way', () => {
  const actor = line('u', 50, '', 'participant=umlActor;');
  assert.equal(lines(actor, text('t', 'Guest', 10, -25), B)[0], 'actor Guest');
  assert.deepEqual(notes(actor, B), { unnamed: ['Actor'] });
  // the names again at the bottom
  assert.deepEqual(lines(A, B, line('f', 50, 'A', '', [510, 40]), shape('g', 'B', [200, 510])), ['participant A', 'participant B']);
  // a box with a plain line below it, and an actor with nothing
  const box = [shape('d', 'Data', [400, 0]), arrow('l', [450, 40], [450, 500], '', 'endArrow=none;dashed=1;')];
  assert.deepEqual(steps(A, B, ...box, send('save', 250, 450, 100)), ['B->>Data: save']);
  assert.deepEqual(steps(A, B, shape('p', 'Person', [-150, 0, 30, 60], 'shape=umlActor;'), send('ask', -100, 50, 100)), ['Person->>A: ask']);
});

test('messages are in the order of their height', () => {
  assert.deepEqual(steps(A, B, C, send('third', 450, 250, 300), send('first', 52, 248, 100), send('second', 250, 440, 200)), ['A->>B: first', 'B->>C: second', 'C->>B: third']);
  // attached to the lifeline: the height comes from the other end, or from the style
  assert.deepEqual(steps(A, B, arrow('late', 'A', [250, 300], 'late'), arrow('early', 'B', 'A', 'early', 'exitX=0.5;exitY=0.2;entryX=0.5;entryY=0.2;')), ['B->>A: early', 'A->>B: late']);
});

test('kinds of arrows', () => {
  const kind = (style, from = 50, to = 250) => steps(A, B, send('m', from, to, 100, 'm', style))[0];
  assert.equal(kind('endArrow=classic;'), 'A->>B: m');
  assert.equal(kind(''), 'A->>B: m');
  assert.equal(kind('endArrow=open;dashed=1;'), 'A-->>B: m');
  assert.equal(kind('endArrow=open;'), 'A-)B: m');
  assert.equal(kind('endArrow=cross;'), 'A-xB: m');
  assert.equal(kind('endArrow=none;'), 'A->B: m');
  assert.equal(kind('endArrow=none;startArrow=block;'), 'B->>A: m');
  assert.equal(kind('endArrow=block;startArrow=oval;'), 'A->>B: m');
  assert.equal(kind('endArrow=block;startArrow=block;'), 'A<<->>B: m');
  // Mermaid 11.4 and older cannot read an arrow with nothing after the colon
  assert.equal(steps(A, B, send('m', 50, 250, 100, ''))[0], 'A->>B: #8203;');
  assert.equal(steps(A, B, arrow('m', 'A', 'A', 'self', 'exitX=0.5;exitY=0.3;entryX=0.5;entryY=0.4;'))[0], 'A->>A: self');
});

test('arrows that end near a lifeline, before the next one, or nowhere', () => {
  assert.deepEqual(steps(A, B, send('m', 50, 230, 100)), ['A->>B: m']);
  assert.deepEqual(notes(A, B, send('m', 50, 230, 100)), { snapped: ['A → B (m)'] });
  assert.deepEqual(steps(A, B, send('m', 50, 180, 100)), ['A->>B: m']);
  const outside = [A, B, send('start', -60, 50, 100, 'start', 'startArrow=oval;'), send('go', 50, 250, 150), send('stop', 250, 400, 200)];
  assert.deepEqual(steps(...outside), ['Note left of A: → start', 'A->>B: go', 'Note right of B: → stop']);
  assert.deepEqual(notes(...outside), { outside: ['→ A (start)', 'B → (stop)'] });
  assert.deepEqual(notes(A, B, send('m', 120, 130, 700)), { looseArrows: ['? → ? (m)'] });
});

test('loose texts become the label of an arrow, or a note', () => {
  const unnamed = send('m', 50, 250, 100, '');
  assert.deepEqual(steps(A, B, unnamed, text('t', 'hello', 110, 78)), ['A->>B: hello']);
  assert.deepEqual(notes(A, B, unnamed, text('t', 'hello', 110, 78)), { arrowTexts: ['hello'] });
  // all texts are below their arrows
  assert.deepEqual(steps(A, B, unnamed, send('n', 250, 50, 130, ''), text('t', 'one', 110, 102), text('u', 'two', 110, 132)), ['A->>B: one', 'B->>A: two']);
  const remark = shape('r', 'Kept for a year', [400, 200, 100, 40], 'shape=note;');
  assert.deepEqual(steps(A, B, C, remark), ['Note over C: Kept for a year']);
  assert.deepEqual(steps(A, B, remark), ['Note right of B: Kept for a year']);
  assert.deepEqual(steps(A, B, remark, arrow('l', 'r', [50, 220], '', 'endArrow=none;')), ['Note over A: Kept for a year']);
  assert.deepEqual(convert(model(text('t', 'My title', 0, -40), A, B))[0].code.split('\n').slice(0, 4), ['---', 'title: "My title"', '---', 'sequenceDiagram']);
});

test('frames', () => {
  const alt = [frame('f', 'alt', [0, 80, 300, 200]), text('c', '[paid]', 60, 85), arrow('d', [0, 180], [300, 180], '', 'endArrow=none;dashed=1;'), text('e', '[else]', 60, 185)];
  assert.deepEqual(steps(A, B, ...alt, send('ship', 50, 250, 150), send('remind', 50, 250, 250), send('end', 250, 50, 320)), [
    'alt paid', 'A->>B: ship', 'else', 'A->>B: remind', 'end', 'B->>A: end',
  ]);
  const loop = [frame('l', 'Loop [each day]', [-20, 60, 340, 300]), frame('o', 'opt', [10, 120, 280, 100]), text('t', 'if new', 60, 122)];
  assert.deepEqual(steps(A, B, ...loop, send('a', 50, 250, 100), send('b', 50, 250, 180), send('c', 50, 250, 300)), ['loop each day', 'A->>B: a', 'opt if new', 'A->>B: b', 'end', 'A->>B: c', 'end']);
  const parts = [frame('p', 'par', [0, 80, 300, 200]), shape('d', '', [0, 180, 300, 8], 'line;')];
  assert.deepEqual(steps(A, B, ...parts, send('a', 50, 250, 150), send('b', 50, 250, 250)), ['par', 'A->>B: a', 'and', 'A->>B: b', 'end']);
});

test('frames that Mermaid does not have', () => {
  assert.deepEqual(steps(A, B, frame('r', 'ref', [0, 80, 300, 60]), text('t', 'Sign in', 100, 100)), ['Note over A,B: ref<br/>Sign in']);
  const named = [A, B, frame('n', 'Retries', [0, 80, 300, 100]), send('again', 50, 250, 150)];
  assert.deepEqual(steps(...named), ['rect rgba(128, 128, 128, 0.15)', 'Note over A,B: Retries', 'A->>B: again', 'end']);
  assert.deepEqual(notes(...named), { frames: ['Retries'] });
  assert.match(convert(model(A, B, frame('s', 'sd Buy', [-50, -40, 500, 600]), send('m', 50, 250, 100)))[0].code, /^---\ntitle: "Buy"\n---\nsequenceDiagram\n[^]*B\n {2}A->>B: m\n$/);
});

test('bars show who is busy', () => {
  const bar = (id, x, y, height) => shape(id, '', [x - 5, y, 10, height], 'perimeter=orthogonalPerimeter;');
  assert.deepEqual(steps(A, B, bar('b', 250, 100, 100), send('ask', 50, 245, 100), send('answer', 245, 50, 200, 'answer', 'endArrow=open;dashed=1;')), ['A->>+B: ask', 'B-->>-A: answer']);
  assert.deepEqual(steps(A, B, bar('a', 50, 100, 200), send('ask', 55, 250, 120), send('tell', 55, 250, 280)), ['activate A', 'A->>B: ask', 'A->>-B: tell']);
  assert.deepEqual(notes(A, B, bar('b', 250, 100, 100)), { bars: ['B'] });
  // a bar that goes on below a frame
  assert.deepEqual(steps(A, B, bar('a', 50, 100, 200), frame('f', 'opt', [0, 150, 300, 80]), send('m', 55, 250, 200)), ['opt', 'activate A', 'A->>B: m', 'end', 'deactivate A']);
});

test('several diagrams on a page', () => {
  const second = [line('C', 50, 'C', '', [700, 300]), line('D', 250, 'D', '', [700, 300]), send('two', 50, 250, 800)];
  const beside = [line('E', 1050), line('F', 1250), send('three', 1050, 1250, 100)];
  const chart = [shape('s', 'Start', [2000, 0]), shape('t', 'Stop', [2000, 100]), arrow('e', 's', 't'), arrow('g', 't', 's')];
  const page = model(A, B, send('one', 50, 250, 100), ...second, ...beside, ...chart);
  const result = convert(`<mxfile><diagram name="P">${page}</diagram><diagram name="Q">${model(shape('a', 'A'))}</diagram></mxfile>`);
  assert.deepEqual(result.map(({ name, pageName, page: number, type }) => [name, pageName, number, type]), [
    ['P (1)', 'P', 1, 'sequence'], ['P (2)', 'P', 1, 'sequence'], ['P (3)', 'P', 1, 'sequence'], ['P (4)', 'P', 1, 'flowchart'], ['Q', 'Q', 2, 'flowchart'],
  ]);
  assert.deepEqual(result.slice(0, 3).map(({ code }) => code.trim().split('\n').at(-1).trim()).sort(), ['A->>B: one', 'C->>D: two', 'E->>F: three']);
  assert.match(result[3].code, /start --> stop/);
});

test('a few shapes next to a sequence diagram are not a diagram of their own', () => {
  const page = model(A, B, send('one', 50, 250, 100), shape('s', 'Start', [2000, 0]), shape('t', 'Stop', [2000, 100]), arrow('e', 's', 't', 'go'), shape('u', '', [2000, 200]));
  const result = convert(page);
  assert.deepEqual(result.map(({ name, type }) => [name, type]), [['Page-1', 'sequence']]);
  assert.deepEqual(Object.fromEntries(result[0].notes.map(({ kind, items }) => [kind, items])), { aside: ['Start', 'Stop'], looseArrows: ['Start → Stop (go)'], plainShapes: [] });
});

test('a lifeline that is only as high as its head has its bars below', () => {
  const bar = (id, x, y, height) => shape(id, '', [x - 5, y, 10, height], 'perimeter=orthogonalPerimeter;');
  const low = [line('A', 50, 'A', '', [0, 60]), line('B', 250, 'B', '', [0, 60]), bar('a', 50, 80, 400), bar('b', 250, 80, 400)];
  assert.deepEqual(steps(...low, send('go', 55, 245, 300)).filter((step) => step.includes('>>')).length, 1);
});

test('a lifeline that begins below the others belongs to them', () => {
  const late = [line('A', 50, 'A', '', [0, 400]), line('B', 250, 'B', '', [0, 400]), line('C', 450, 'C', '', [405, 200])];
  const result = convert(model(...late, send('one', 50, 250, 100), send('two', 250, 450, 420)));
  assert.equal(result.length, 1);
  assert.match(result[0].code, /participant C\n {2}A->>B: one\n {2}B->>C: two\n$/);
});

test('shapes in a container that also has the diagram belong to it', () => {
  const group = shape('g', '', [0, 0, 0, 0], 'group');
  const inside = [shape('n', 'Remark', [20, 300, 60, 30], '', 'g')];
  assert.deepEqual(steps(group, line('A', 50, 'A', '', [0, 500], 'g'), line('B', 250, 'B', '', [0, 500], 'g'), ...inside, send('m', 50, 250, 100)), ['A->>B: m', 'Note over A: Remark']);
});

test('frames that only look like a keyword keep their name', () => {
  for (const name of ['Constructor', 'toString', 'Region EU', 'for each item', 'while busy']) {
    assert.deepEqual(steps(A, B, frame('n', name, [0, 80, 300, 100]), send('m', 50, 250, 150)), ['rect rgba(128, 128, 128, 0.15)', `Note over A,B: ${name}`, 'A->>B: m', 'end']);
  }
});

test('damaged files: an arrow that starts at its own label', () => {
  assert.deepEqual(steps(A, B, shape('t', 'x', [0, 0], '', 'e'), arrow('e', 't', 't'), send('m', 50, 250, 100)).at(-1), 'A->>B: m');
});

test('one lifeline is not a sequence diagram', () => {
  assert.deepEqual(convert(model(A)).map(({ type, code }) => [type, code.split('\n')[1]]), [['flowchart', '  a["A"]']]);
});

test('texts cannot end early or become commands', () => {
  assert.equal(escape('a; b #1 <T> & "c"'), 'a#59; b #35;1 #lt;T#gt; #amp; "c"');
  assert.equal(escape('one\ntwo'), 'one<br/>two');
  assert.equal(escape('100 %% %{x}'), '100 #37;% #37;{x}');
  assert.equal(escape('wrap: x'), '#8203;wrap: x');
  assert.equal(escape(''), '');
});
