import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { convert } from '../src/index.js';
import { quote } from '../src/mermaid.js';
import { arrow, lines, model, notes, shape } from './helpers.js';

const A = shape('a', 'A', [0, 0]);
const B = shape('b', 'B', [0, 100]);

test('converts the example', () => {
  const read = (name) => readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8');
  assert.equal(convert(read('order.drawio'))[0].code, read('order.mmd'));
});

test('arrows: heads, dashes, thickness and labels', () => {
  const link = (style, label) => lines(A, B, arrow('e', 'a', 'b', label, style)).at(-1);
  assert.equal(link(''), 'a --> b');
  assert.equal(link('endArrow=none;'), 'a --- b');
  assert.equal(link('dashed=1;'), 'a -.-> b');
  assert.equal(link('dashed=1;endArrow=none;'), 'a -.- b');
  assert.equal(link('startArrow=classic;'), 'a <--> b');
  assert.equal(link('startArrow=classic;endArrow=none;'), 'b --> a');
  assert.equal(link('endArrow=oval;'), 'a --o b');
  assert.equal(link('startArrow=oval;endArrow=block;'), 'a --> b');
  assert.equal(link('html=1;', 'yes<br>or no'), 'a -->|"yes<br/>or no"| b');
});

test('a thick arrow is one that is thicker than the others', () => {
  const thick = arrow('e3', 'a', 'b', '3', 'strokeWidth=4;');
  assert.deepEqual(lines(A, B, thick, arrow('e1', 'a', 'b', '1'), arrow('e2', 'a', 'b', '2')).slice(2), ['a ==>|"3"| b', 'a -->|"1"| b', 'a -->|"2"| b']);
  assert.equal(lines(A, B, thick).at(-1), 'a -->|"3"| b');
});

test('labels on an arrow are separate cells in draw.io', () => {
  const label = (id, text, x) => `<mxCell id="${id}" value="${text}" style="edgeLabel;html=1;" vertex="1" connectable="0" parent="e"><mxGeometry x="${x}" relative="1" as="geometry"/></mxCell>`;
  assert.equal(lines(A, B, arrow('e', 'a', 'b'), label('l2', 'n', 0.8), label('l1', '1', -0.8)).at(-1), 'a -->|"1<br/>n"| b');
});

test('shapes', () => {
  const shown = (style, size = [0, 0, 100, 40]) => lines(shape('a', 'A', size, style))[0];
  assert.equal(shown(''), 'a["A"]');
  assert.equal(shown('rounded=1;'), 'a("A")');
  assert.equal(shown('rounded=1;arcSize=50;'), 'a(["A"])');
  assert.equal(shown('ellipse;'), 'a(["A"])');
  assert.equal(shown('ellipse;', [0, 0, 50, 50]), 'a(("A"))');
  assert.equal(shown('rhombus;'), 'a{"A"}');
  assert.equal(shown('shape=mxgraph.flowchart.decision;'), 'a{"A"}');
  assert.equal(shown('shape=cylinder3;'), 'a[("A")]');
  assert.equal(shown('shape=hexagon;'), 'a{{"A"}}');
  assert.equal(shown('shape=process;'), 'a[["A"]]');
  assert.equal(shown('shape=parallelogram;'), 'a[/"A"/]');
  assert.equal(shown('shape=mystery;perimeter=rhombusPerimeter;'), 'a{"A"}');
  assert.deepEqual(notes(shape('a', 'A', [0, 0], 'shape=cloud;')).shapes, ['A']);
});

test('an arrow that only looks attached is joined to the shape', () => {
  const cells = [A, B, arrow('e', 'a', [50, 95])];
  assert.equal(lines(...cells).at(-1), 'a --> b');
  assert.deepEqual(notes(...cells).snapped, ['A → B']);
  const loose = [A, B, arrow('e', 'a', [400, 400], 'where?')];
  assert.deepEqual(lines(...loose), ['a["A"]', 'b["B"]']);
  assert.deepEqual(notes(...loose).looseArrows, ['A → ? (where?)']);
});

test('containers, also ones that are just drawn behind other shapes', () => {
  const inside = [shape('x', 'In', [20, 40]), shape('y', 'Y', [20, 120]), arrow('e', 'x', 'y')];
  const expected = ['subgraph box ["Box"]', 'direction TB', 'in["In"]', 'y["Y"]', 'end', 'in --> y'];
  assert.deepEqual(lines(shape('b', 'Box', [0, 0, 200, 200]), ...inside), expected);
  assert.deepEqual(lines(
    shape('b', 'Box', [500, 500, 200, 200], 'swimlane;'),
    shape('x', 'In', [20, 40], '', 'b'), shape('y', 'Y', [20, 120], '', 'b'), arrow('e', 'x', 'y'),
  ), expected);
});

test('an arrow between a box and its content cannot be drawn', () => {
  const cells = [shape('b', 'Box', [0, 0, 200, 200], 'swimlane;'), shape('x', 'In', [20, 40], '', 'b'), arrow('e', 'b', 'x')];
  assert.deepEqual(lines(...cells), ['subgraph box ["Box"]', 'in["In"]', 'end']);
  assert.deepEqual(notes(...cells).arrowsToOwnBox, ['Box → In']);
});

test('text: on a shape, along an arrow, as a title, or listed as left out', () => {
  const text = (id, label, box) => shape(id, label, box, 'text;html=1;');
  assert.deepEqual(lines(shape('a', '', [0, 0]), text('t', 'Inside', [10, 10, 60, 20])), ['inside["Inside"]']);
  assert.equal(lines(A, B, arrow('e', 'a', 'b'), text('t', 'No', [55, 60, 20, 20])).at(-1), 'a -->|"No"| b');
  const [{ code }] = convert(model(A, B, text('t', 'My "plan"', [0, -60, 100, 30])));
  assert.match(code, /^---\ntitle: "My \\"plan\\""\n---\nflowchart LR\n/);
  assert.deepEqual(notes(A, B, text('t', 'far away', [700, 700])).texts, ['far away']);
});

test('an icon with its caption is one shape', () => {
  const icon = shape('i', '', [0, 0, 40, 40], 'shape=mxgraph.aws4.lambda;');
  assert.equal(lines(icon, shape('t', 'Resize', [-10, 42, 60, 20], 'text;'), B, arrow('e', 'i', 'b'))[0], 'resize["Resize"]');
  assert.equal(lines(icon, B, arrow('e', 'i', 'b'))[0], 'lambda["Lambda"]');
  const group = [shape('g', '', [0, 0, 60, 60], 'group'), shape('i', '', [0, 0, 40, 40], 'image;image=x.png;', 'g'), shape('t', 'Store', [0, 42, 40, 18], 'text;', 'g')];
  assert.deepEqual(lines(...group, B, arrow('e', 'g', 'b')), ['store["Store"]', 'b["B"]', 'store --> b']);
});

test('tables and classes become one box, and arrows to a row go to the box', () => {
  const table = [
    shape('t', 'User', [0, 0, 100, 90], 'swimlane;childLayout=stackLayout;'),
    shape('r1', 'id: int', [0, 30, 100, 30], 'text;', 't'), shape('r2', 'name: text', [0, 60, 100, 30], 'text;', 't'),
  ];
  const cells = [...table, shape('b', 'B', [0, 200], 'rhombus;'), arrow('e', 'r2', 'b')];
  assert.deepEqual(lines(...cells), ['user["User<br/>id: int<br/>name: text"]', 'b{"B"}', 'user --> b']);
  assert.deepEqual(notes(...cells).tables, ['User']);
});

test('a table below a flow is its background, but loose numbers next to a table are no part of it', () => {
  const table = [shape('t', 'Lanes', [0, 0, 400, 300], 'shape=table;childLayout=tableLayout;'), shape('r', '', [0, 30, 400, 270], 'shape=tableRow;', 't'), shape('p', 'Sales', [0, 0, 60, 270], 'shape=partialRectangle;', 'r')];
  const [one, two] = [shape('x', 'One', [100, 50]), shape('y', 'Two', [250, 50])];
  assert.deepEqual(lines(...table, one, two, arrow('e', 'x', 'y')), ['subgraph lanes ["Lanes<br/>Sales"]', 'direction LR', 'one["One"]', 'two["Two"]', 'end', 'one --> two']);
  const count = shape('n', '1', [380, 100, 0, 0], 'edgeLabel;');
  assert.deepEqual(lines(...table, shape('z', 'Z', [600, 100], 'rhombus;'), arrow('e', 't', 'z'), count).slice(0, 1), ['lanes["Lanes<br/>Sales"]']);
});

test('data around a shape: labels, placeholders and links', () => {
  const object = '<UserObject id="a" label="%name% v%version%" placeholders="1" name="Shop" version="2" link="https://example.com/a?b=1&amp;c=&quot;x"><mxCell style="" vertex="1" parent="1"><mxGeometry width="80" height="30" as="geometry"/></mxCell></UserObject>';
  assert.deepEqual(lines(object), ['shop_v2["Shop v2"]', 'click shop_v2 href "https://example.com/a?b=1&c=%22x" _blank']);
  assert.deepEqual(notes(object.replace('https://example.com/a', 'javascript:alert(1)//')).links, ['Shop v2']);
});

test('hidden layers are left out and mentioned', () => {
  const layer = '<mxCell id="2" value="Draft" parent="0" visible="0"/>';
  const cells = [A, layer, shape('h', 'Secret', [0, 100], '', '2')];
  assert.deepEqual(lines(...cells), ['a["A"]']);
  assert.deepEqual(notes(...cells).hidden, ['Secret']);
});

test('waypoints that only bend a line disappear', () => {
  const dot = shape('w', '', [45, 60, 10, 10], 'shape=waypoint;');
  assert.deepEqual(lines(A, B, dot, arrow('e1', 'a', 'w', '', 'endArrow=none;'), arrow('e2', 'w', 'b')), ['a["A"]', 'b["B"]', 'a --> b']);
});

test('direction follows the drawing', () => {
  const first = (code) => code.split('\n')[0];
  const right = shape('b', 'B', [300, 0]);
  assert.equal(first(convert(model(A, B, arrow('e', 'a', 'b')))[0].code), 'flowchart TD');
  assert.equal(first(convert(model(A, B, arrow('e', 'b', 'a')))[0].code), 'flowchart BT');
  assert.equal(first(convert(model(A, right, arrow('e', 'a', 'b')))[0].code), 'flowchart LR');
  assert.equal(first(convert(model(A, right, arrow('e', 'a', 'b')), { direction: 'TD' })[0].code), 'flowchart TD');
  assert.throws(() => convert(model(A), { direction: 'up' }), /Unknown direction/);
});

test('ids: readable, unique and never a Mermaid keyword', () => {
  const ids = (...labels) => lines(...labels.map((label, i) => shape(`s${i}`, label, [0, i * 60]))).map((line) => line.split('[')[0]);
  assert.deepEqual(ids('End', 'Sign in', 'sign-in', 'Größe', '日本', '1st', 'constructor'), ['n_end', 'sign_in', 'sign_in_2', 'große'.normalize('NFKD').replace('ß', '_'), 'n1', 'n_1st', 'n_constructor']);
});

test('labels cannot break out of their quotes or turn into Markdown', () => {
  assert.equal(quote('say "hi" & <b>'), '"say #quot;hi#quot; #amp; #lt;b#gt;"');
  assert.equal(quote('1. one\n- two'), '"1.#8203; one<br/>-#8203; two"');
  assert.equal(quote('https://example.com'), '"https:#8203;//example.com"');
  assert.equal(quote('user_name * 2'), '"user_name * 2"');
  assert.equal(quote('$$x_1$$', true), '"$$x_1$$"');
  assert.equal(quote(''), '" "');
});

test('colors keep the text readable', () => {
  const [{ code }] = convert(model(shape('a', 'A', [0, 0], 'fillColor=#1b1b1b;strokeColor=#FF0000;'), shape('b', 'B', [0, 100], 'fillColor=light-dark(#dae8fc,#123456);')));
  assert.match(code, /classDef c1 fill:#1b1b1b,stroke:#ff0000,color:#fff\n {2}class a c1\n {2}classDef c2 fill:#dae8fc,color:#000\n {2}class b c2/);
});

test('pages without content', () => {
  assert.equal(convert(model())[0].code, '');
  assert.equal(convert('<mxfile><diagram name="x"/></mxfile>')[0].code, '');
});

test('damaged files: loops and missing parents', () => {
  const loop = [shape('a', 'A', [0, 0], '', 'b'), shape('b', 'B', [0, 0, 300, 300], '', 'a')];
  assert.equal(convert(model(...loop))[0].shapes, 2);
  assert.equal(convert(model(shape('a', 'A', [0, 0], '', 'gone'), arrow('e', 'a', 'nobody')))[0].shapes, 1);
});

test('no text disappears in a group without a shape or a list without a frame', () => {
  const group = [shape('g', '', [0, 300, 200, 40], 'group'), shape('l', '', [0, 30, 200, 10], 'line;', 'g'), shape('t', 'Underlined heading', [0, 0, 200, 30], 'text;', 'g')];
  assert.deepEqual(notes(A, B, ...group).texts, ['Underlined heading']);
  const list = [shape('s', '', [300, 0, 100, 60], 'group;childLayout=stackLayout;'), shape('r1', 'one', [0, 0, 100, 30], 'text;', 's'), shape('r2', 'two', [0, 30, 100, 30], 'text;', 's')];
  assert.ok(lines(A, ...list).includes('one_two["one<br/>two"]'));
});

test('texts at the two ends of a line stay at their ends', () => {
  const end = (id, text, x) => `<mxCell id="${id}" value="${text}" style="edgeLabel;" vertex="1" parent="e"><mxGeometry x="${x}" relative="1" as="geometry"/></mxCell>`;
  const ends = [end('l1', '1', -0.8), end('l2', 'n', 0.8)];
  assert.equal(lines(A, B, arrow('e', 'a', 'b', 'has', 'endArrow=none;'), ...ends).at(-1), 'a ---|"1<br/>has<br/>n"| b');
  assert.equal(lines(A, B, arrow('e', 'b', 'a', 'has', 'endArrow=none;'), ...ends).at(-1), 'a ---|"n<br/>has<br/>1"| b');
});
