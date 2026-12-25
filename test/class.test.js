import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { convert } from '../src/index.js';
import { arrow, box, lines, model, notes, onArrow, shape } from './helpers.js';

const A = box('a', 'A', ['+ x: int', null, '+ f(): int']);
const B = box('b', 'B', ['+ y: int', null], [0, 300]);
const C = box('c', 'C', [null, '+ g()'], [300, 300]);
const first = (...cells) => convert(model(...cells))[0];
/** Only the relations of two classes, A above B. */
const relation = (style, ...more) => lines(A, B, arrow('e', 'b', 'a', '', style), ...more).filter((line) => /^[AB] /.test(line)).join('\n');
/** The lines of a class with these rows. */
const members = (...rows) => {
  const all = lines(box('a', 'A', rows), B);
  return all.slice(all.indexOf('class A {') + 1, all.indexOf('}'));
};

test('converts the example', () => {
  const read = (name) => readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8');
  const [diagram] = convert(read('library.drawio'));
  assert.equal(diagram.code, read('library.mmd'));
  assert.deepEqual([diagram.type, diagram.shapes, diagram.arrows, diagram.notes], ['class', 5, 4, []]);
});

test('fields, methods and how they are written', () => {
  assert.deepEqual(members('+ name: String', '- list: List<Item>', '# id', '~ y', null, '+ get(id: int): Item', '- all() -> Map<K, V>', 'int f();'),
    ['+name: String', '-list: List~Item~', '#id', '~y', '+get(id: int) Item', '-all() Map~K, V~', 'int f()']);
});

test('one text with several rows, and a method over several lines', () => {
  assert.deepEqual(members('+ a: int\n+ b: int', null, '+ f(x: int,\ny: int): int\n+ g()'), ['+a: int', '+b: int', '+f(x: int, y: int) int', '+g()']);
});

test('a bracket in a field does not make it a method', () => {
  assert.deepEqual(members('name varchar(20)', 'id (PK)', null, '+ f()'), ['name varchar(20#41;', 'id (PK#41;', '+f()']);
});

test('static and abstract members', () => {
  const row = (id, text, y, style) => shape(id, text, [0, y, 200, 26], `text;${style}`, 'a');
  const cells = [shape('a', 'A', [0, 0, 200, 110], 'swimlane;childLayout=stackLayout;'), row('r1', '+ n: int', 26, 'fontStyle=4;'), row('r2', '+ f()', 52, 'fontStyle=2;'), row('r3', '+ g()', 78, '')];
  assert.deepEqual(lines(...cells, B).slice(2, 5), ['+n: int$', '+f()*', '+g()']);
});

test('names, annotations and texts that mean something to Mermaid', () => {
  assert.deepEqual(lines(box('a', '<<interface>>\nOrder item', ['+ {x} ~ `y` "z" <b>', '+ __init__(self)', null]), box('b', 'note', ['+ a', null], [0, 300])).slice(1), [
    'class Order_item["Order item"] {', '<<interface>>', '+#123;x#125; ~ #96;y#96; #quot;z#quot; #lt;b#gt;', '+#95;#95;init#95;#95;(self)', '}', 'class note_["note"] {', '+a', '}',
  ]);
  assert.deepEqual(lines(box('a', 'A', ['+ a', null]), box('b', 'A', ['+ a', null], [0, 300]), box('c', 'Клас', ['+ a', null], [0, 600])).filter((line) => /^class/.test(line)),
    ['class A {', 'class A_2["A"] {', 'class Class1["Клас"] {']);
});

test('kinds of relations', () => {
  assert.equal(relation('endArrow=block;endFill=0;'), 'A <|-- B');
  assert.equal(relation('endArrow=block;endFill=0;dashed=1;'), 'A <|.. B');
  assert.equal(relation('endArrow=diamondThin;endFill=1;'), 'A *-- B');
  assert.equal(relation('endArrow=diamond;endFill=0;startArrow=open;'), 'A o--> B');
  assert.equal(relation('endArrow=open;dashed=1;'), 'B ..> A');
  assert.equal(relation('endArrow=none;startArrow=classic;'), 'A --> B');
  assert.equal(relation('endArrow=none;'), 'A -- B');
});

test('numbers at the ends, names in the middle, and loose numbers next to an end', () => {
  assert.equal(relation('endArrow=none;', onArrow('e', '0..*', -0.9), onArrow('e', '1', 0.9), onArrow('e', 'has: a; b', 0)), 'A "1" -- "0..*" B : has#58; a#59; b');
  const loose = [shape('n', '1', [110, 90, 10, 10], 'text;'), shape('m', '*', [110, 285, 10, 10], 'text;')];
  assert.equal(relation('endArrow=open;', ...loose), 'B "*" --> "1" A');
  assert.equal(first(A, B, arrow('e', 'b', 'a', '', 'endArrow=open;'), ...loose).notes.some(({ kind }) => kind === 'texts'), false);
});

test('a stereotype is the name of a relation, wherever it is on the line', () => {
  assert.equal(relation('endArrow=open;dashed=1;', onArrow('e', '<<creates>>', 0.9)), 'B ..> A : #lt;#lt;creates#gt;#gt;');
});

test("crow's feet between classes become numbers", () => {
  assert.equal(relation('startArrow=ERzeroToMany;endArrow=ERone;'), 'A "1" -- "0..*" B');
});

test('packages, notes and other texts', () => {
  const cells = [shape('p', 'My package', [-20, -40, 260, 180], 'swimlane;'), A, B, shape('n', 'About B', [300, 320], 'shape=note;'), arrow('e', 'n', 'b', '', 'dashed=1;endArrow=none;'), shape('i', 'Free', [500, 0], 'ellipse;')];
  assert.deepEqual(lines(...cells).slice(1), ['class B {', '+y: int', '}', 'namespace My_package {', 'class A {', '+x: int', '+f() int', '}', '}', 'note for B "About B"', 'note "Free"']);
  assert.deepEqual(notes(...cells), { textNotes: ['Free'], renamed: ['My package'] });
});

test('a class in a single cell', () => {
  const one = shape('a', '<p><b>Shape</b></p><hr size="1"/><p>+ x: int</p><hr size="1"/><p>+ draw()</p>', [0, 0, 160, 90], 'html=1;');
  assert.deepEqual(lines(one, B).slice(1, 5), ['class Shape {', '+x: int', '+draw()', '}']);
  const plain = shape('a', 'Shape\n+ x: int\n+ draw()', [0, 0, 160, 90], 'rounded=0;');
  assert.deepEqual(lines(plain, B).slice(1, 5), ['class Shape {', '+x: int', '+draw()', '}']);
});

test('a name in the first row, below an empty header', () => {
  assert.deepEqual(lines(box('a', '', ['User', '+ id: int', null]), B).slice(1, 4), ['class User {', '+id: int', '}']);
  assert.deepEqual(notes(box('a', '', ['+ id: int', null]), B).noTitle, ['Class1']);
});

test('the direction follows the drawing, or the option', () => {
  assert.equal(lines(B, C, arrow('e', 'b', 'c'))[0], 'direction LR');
  assert.match(convert(model(B, C, arrow('e', 'b', 'c')), { direction: 'BT' })[0].code, /^classDiagram\n {2}direction BT\n/);
});

test('stays a flowchart if that says more, or if asked to', () => {
  const type = (...cells) => first(...cells).type;
  assert.equal(type(A, B, arrow('e', 'a', 'b')), 'class');
  assert.equal(convert(model(A, B, arrow('e', 'a', 'b')), { flowchart: true })[0].type, 'flowchart');
  assert.equal(type(A, B, shape('d', 'ok?', [0, 200], 'rhombus;'), arrow('e', 'a', 'd'), arrow('f', 'd', 'b')), 'flowchart');
  assert.equal(type(A), 'flowchart');
  assert.equal(type(box('a', '1', ['Check the user']), box('b', '2', ['Send a mail'], [0, 300]), arrow('e', 'a', 'b')), 'flowchart');
});
