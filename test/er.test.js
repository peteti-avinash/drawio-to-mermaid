import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { convert } from '../src/index.js';
import { arrow, box, lines, model, notes, onArrow, shape } from './helpers.js';

const A = box('a', 'A', [['PK', 'id int']]);
const B = box('b', 'B', [['PK', 'id int'], ['FK', 'a_id int']], [0, 300]);
const link = (style, label = '') => arrow('e', 'a', 'b', label, style);
const ONE_TO_MANY = 'startArrow=ERmandOne;endArrow=ERzeroToMany;';
const relation = (style, ...more) => lines(A, B, link(style), ...more).filter((line) => / : "/.test(line)).join('\n');
/** The fields of a table with these rows. */
const fields = (...rows) => {
  const all = lines(box('a', 'A', rows), B, link(ONE_TO_MANY));
  return all.slice(all.indexOf('A {') + 1, all.indexOf('}'));
};

test('converts the example', () => {
  const read = (name) => readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8');
  const [diagram] = convert(read('shop.drawio'));
  assert.equal(diagram.code, read('shop.mmd'));
  assert.deepEqual([diagram.type, diagram.shapes, diagram.arrows, diagram.notes.map(({ kind }) => kind)], ['er', 4, 3, ['keys']]);
});

test('ways to write a field', () => {
  assert.deepEqual(fields(['PK', 'id int NOT NULL'], ['FK1', 'b_id: uuid'], ['UQ', 'mail varchar(20)'], ['PK,FK', 'x bigint']),
    ['int id PK "NOT NULL"', 'uuid b_id FK', 'varchar(20) mail UK', 'bigint x PK, FK']);
  assert.deepEqual(fields(['PK', 'id', 'int'], ['', 'name', 'text']), ['int id PK', 'text name']);
  assert.deepEqual(fields('id INT PRIMARY KEY', 'name - varchar(20)', 'day (date)', 'b_id (FK, int)', 'made_on date'),
    ['INT id PK', 'varchar(20) name', 'date day', 'int b_id FK', 'date made_on']);
  assert.deepEqual(fields('int id', 'varchar(20) name', 'date birth day'), ['int id', 'varchar(20) name', 'date birth_day']);
});

test('types and names that Mermaid does not have', () => {
  assert.deepEqual(fields('price decimal(10, 2)', "state enum('a', 'b')", 'tags List<int>', 'more <x>', 'is it? bool', '2nd int'),
    ['decimal price "(10, 2)"', 'enum state "(\'a\', \'b\')"', 'List~int~ tags', '_ more_x "more #lt;x#gt;"', 'bool is_it "is it?"', 'int _2nd "2nd"']);
});

test('common words are only types where types are used', () => {
  const plain = [box('a', 'A', ['birth date', 'phone number', 'name']), box('b', 'B', ['name', 'other', 'more'], [0, 300]), link(ONE_TO_MANY)];
  assert.deepEqual(lines(...plain).slice(1, 4), ['_ birth_date', '_ phone_number', '_ name']);
  assert.deepEqual(notes(...plain).untyped.length, 6);
  assert.deepEqual(fields('id int', 'birth date', 'size int'), ['int id', 'date birth', 'int size']);
});

test('names of tables', () => {
  assert.deepEqual(lines(box('a', 'Order "item" 5%', [['PK', 'id int']]), box('b', 'one', [['PK', 'id int']], [0, 300]), link(ONE_TO_MANY)),
    ['Order_item_5["Order #quot;item#quot; 5#37;"] {', 'int id PK', '}', 'one_["one"] {', 'int id PK', '}', 'Order_item_5 ||--o{ one_ : ""']);
});

test('ends of a line', () => {
  assert.equal(relation(ONE_TO_MANY), 'A ||--o{ B : ""');
  assert.equal(relation('startArrow=ERoneToMany;endArrow=ERzeroToOne;dashed=1;'), 'B |o..|{ A : ""');
  assert.equal(lines(A, B, link(ONE_TO_MANY, 'has "x"')).pop(), 'A ||--o{ B : "has #quot;x#quot;"');
  assert.equal(notes(A, B, link(ONE_TO_MANY)).assumed, undefined);
});

test('an end that says nothing is assumed to be one, and mentioned', () => {
  assert.equal(relation('startArrow=none;endArrow=ERmany;'), 'A ||--o{ B : ""');
  assert.deepEqual(notes(A, B, link('startArrow=none;endArrow=ERmany;')).assumed, ['A – B']);
});

test('numbers at an end count where the line says nothing', () => {
  const texts = [onArrow('e', '0..1', -0.9), onArrow('e', '1..n', 0.9)];
  assert.equal(relation('startArrow=none;endArrow=ERmany;', ...texts), 'A |o--|{ B : ""');
  assert.equal(relation(ONE_TO_MANY, onArrow('e', '5', 0.9)), 'A ||--o{ B : ""');
  assert.equal(relation(ONE_TO_MANY, onArrow('e', '0..1', 0.9)), 'A ||--o{ B : "0..1"');
});

test('rows that lie on top of a table belong to it', () => {
  const cells = [A, shape('t', 'C', [300, 0, 200, 200], 'shape=table;childLayout=tableLayout;'), shape('t1', '', [0, 26, 200, 26], 'shape=tableRow;', 't'),
    shape('t2', 'id int', [0, 0, 200, 26], 'shape=partialRectangle;', 't1'), shape('x', 'extra text', [300, 60, 200, 26], ''), arrow('e', 'a', 'x', '', ONE_TO_MANY)];
  assert.deepEqual(lines(...cells), ['A {', 'int id PK', '}', 'C {', 'int id', 'text extra', '}', 'A ||--o{ C : ""']);
});

test('a table that is one text', () => {
  const plain = [shape('a', 'User\nPK id\nname, email', [0, 0, 100, 80]), shape('b', 'Order\nid\nFK user_id', [0, 200, 100, 80]), link(ONE_TO_MANY)];
  assert.deepEqual(lines(...plain), ['User {', '_ id PK', '_ name', '_ email', '}', 'Order {', '_ id', '_ user_id FK', '}', 'User ||--o{ Order : ""']);
  const untitled = [shape('a', 'id int\nname text\nmail text', [0, 0, 100, 80]), shape('b', 'id int\nsize int\nuser_id int', [0, 200, 100, 80]), link(ONE_TO_MANY)];
  assert.equal(convert(model(...untitled))[0].type, 'flowchart');
  const part = shape('a1', 'id\nname', [0, 26, 200, 60], 'align=left;part=1;', 'a');
  assert.deepEqual(lines(shape('a', 'A', [0, 0, 200, 86], 'swimlane;childLayout=stackLayout;'), part, B, link(ONE_TO_MANY)).slice(0, 4), ['A {', '_ id', '_ name', '}']);
});

test('no key is not a key', () => {
  assert.deepEqual(fields('id int', 'shop int (no FK)', 'city text sin FK'), ['int id', 'int shop "(no FK)"', 'text city "sin FK"']);
});

test('names that older versions of Mermaid cannot draw are mentioned', () => {
  assert.deepEqual(notes(box('a', 'A', ['id int', 'größe int']), B, link(ONE_TO_MANY)).alphabets, ['A: größe']);
  assert.equal(notes(A, B, link(ONE_TO_MANY)).alphabets, undefined);
});

test("crow's feet between plain boxes", () => {
  assert.deepEqual(lines(shape('a', 'A'), shape('b', 'Big B', [0, 200]), link(ONE_TO_MANY)), ['A', 'Big_B["Big B"]', 'A ||--o{ Big_B : ""']);
});

test("stays a flowchart without crow's feet, or with other shapes between the tables", () => {
  const type = (...cells) => convert(model(...cells))[0].type;
  assert.equal(type(A, B, link(ONE_TO_MANY)), 'er');
  assert.equal(type(A, B, link('')), 'class');
  assert.equal(type(A, B, shape('r', 'has', [0, 200], 'rhombus;'), arrow('e', 'a', 'r', '', 'endArrow=none;'), arrow('f', 'r', 'b', '', 'endArrow=ERmany;')), 'flowchart');
  assert.equal(convert(model(A, B, link(ONE_TO_MANY)), { flowchart: true })[0].type, 'flowchart');
});
