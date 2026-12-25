import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { updateMarkdown } from '../src/markdown.js';
import { box, model, shape } from './helpers.js';

const folder = mkdtempSync(join(tmpdir(), 'drawio-to-mermaid-'));
after(() => rmSync(folder, { recursive: true }));
const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
const run = (args, input) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], { cwd: folder, input, encoding: 'utf8' });
  return { status, stdout, stderr };
};
const file = (name, text) => writeFileSync(join(folder, name), text);
file('one.drawio', `<mxfile><diagram name="Only">${model(shape('a', 'A'))}</diagram></mxfile>`);
file('two.drawio', `<mxfile><diagram name="First">${model(shape('a', 'A'))}</diagram><diagram name="Second">${model(shape('b', 'B'))}</diagram><diagram name="Third"/></mxfile>`);
const one = 'flowchart TD\n  a["A"]\n';

test('converts a file, standard input, and writes to a file', () => {
  assert.deepEqual(run(['one.drawio']), { status: 0, stdout: one, stderr: '' });
  assert.equal(run(['-'], model(shape('a', 'A'))).stdout, one);
  assert.equal(run(['one.drawio', '-o', 'out.mmd', '-d', 'lr']).status, 0);
  assert.equal(readFileSync(join(folder, 'out.mmd'), 'utf8'), one.replace('TD', 'LR'));
});

test('classes, or a flowchart if asked to', () => {
  const classes = model(box('a', 'A', ['+ x: int', null]), box('b', 'B', ['+ y: int', null], [0, 200]));
  assert.match(run(['-'], classes).stdout, /^classDiagram\n/);
  assert.match(run(['-', '--flowchart'], classes).stdout, /^flowchart /);
});

test('several pages', () => {
  const all = run(['two.drawio']);
  assert.equal(all.status, 1);
  assert.match(all.stderr, /several pages[\s\S]*1 {2}First\n {2}2 {2}Second\n {2}3 {2}Third \(nothing to convert\)/);
  for (const page of ['2', 'Second']) assert.equal(run(['two.drawio', '-p', page]).stdout, 'flowchart TD\n  b["B"]\n');
  assert.equal(run(['two.drawio', '-m', '-q']).stdout, '## First\n\n```mermaid\nflowchart TD\n  a["A"]\n```\n\n## Second\n\n```mermaid\nflowchart TD\n  b["B"]\n```\n');
  assert.match(run(['two.drawio', '-p', '9']).stderr, /no page "9"/);
  assert.match(run(['two.drawio', '-p', 'Third']).stderr, /no shapes with text or arrows/);
});

test('several diagrams on a page', () => {
  const line = (id, x, y) => shape(id, id, [x, y, 100, 300], 'shape=umlLifeline;');
  file('seq.drawio', `<mxfile><diagram name="Calls">${model(line('A', 0, 0), line('B', 200, 0), line('C', 0, 500), line('D', 200, 500))}</diagram><diagram name="Other">${model(shape('a', 'A'))}</diagram></mxfile>`);
  const second = 'sequenceDiagram\n  participant C\n  participant D\n';
  assert.match(run(['seq.drawio']).stderr, /several pages[^]*\n {2}1 {2}Calls \(1\)\n {2}1 {2}Calls \(2\)\n {2}2 {2}Other\n$/);
  for (const page of ['1', 'Calls']) assert.match(run(['seq.drawio', '-p', page]).stderr, /Page "Calls" has several diagrams[^]*\n {2}1 {2}Calls \(1\)\n {2}1 {2}Calls \(2\)\n$/);
  assert.equal(run(['seq.drawio', '-p', 'Calls (2)']).stdout, second);
  assert.equal(run(['seq.drawio', '-p', '2']).stdout, one);
  assert.equal(run(['seq.drawio', '-p', '1', '-m']).stdout.match(/^## .*$/gm).join(), '## Calls (1),## Calls (2)');
  file('seq.md', '<!-- drawio: seq.drawio#Calls (2) -->\n');
  assert.equal(run(['--update', 'seq.md']).status, 0);
  assert.equal(readFileSync(join(folder, 'seq.md'), 'utf8'), `<!-- drawio: seq.drawio#Calls (2) -->\n\`\`\`mermaid\n${second}\`\`\`\n`);
});

test('mistakes give a message and a failure', () => {
  for (const [args, message] of [[[], /Which file/], [['missing.drawio'], /ENOENT/], [['one.drawio', '--nope'], /--nope/], [['one.drawio', '-d', 'up'], /Unknown direction "up"/], [['one.drawio', '--check'], /--update/]]) {
    const { status, stderr } = run(args);
    assert.equal(status, 1);
    assert.match(stderr, message);
    assert.doesNotMatch(stderr, /\n\s+at /);
  }
});

test('keeps the diagrams of a README up to date', () => {
  file('README.md', '# Title\n\n<!-- drawio: one.drawio -->\n\nText\n\n<!-- drawio: two.drawio#Second -->\n```mermaid\nold\n```\nEnd\n');
  assert.equal(run(['--update', '--check', 'README.md']).status, 1);
  assert.equal(run(['--update', 'README.md']).status, 0);
  const expected = '# Title\n\n<!-- drawio: one.drawio -->\n```mermaid\nflowchart TD\n  a["A"]\n```\n\nText\n\n<!-- drawio: two.drawio#Second -->\n```mermaid\nflowchart TD\n  b["B"]\n```\nEnd\n';
  assert.equal(readFileSync(join(folder, 'README.md'), 'utf8'), expected);
  assert.equal(run(['--update', '--check', 'README.md']).status, 0);
});

test('update leaves examples in code blocks, other blocks and line endings alone', () => {
  const load = () => 'flowchart TD\n';
  const example = '```html\n<!-- drawio: x.drawio -->\n```\n';
  assert.deepEqual(updateMarkdown(example, load), { text: example, count: 0 });
  assert.equal(updateMarkdown('<!-- drawio: x -->\n```js\n1\n```', load).text, '<!-- drawio: x -->\n```mermaid\nflowchart TD\n```\n```js\n1\n```');
  assert.equal(updateMarkdown('- a\r\n  <!-- drawio: x -->\r\n', load).text, '- a\r\n  <!-- drawio: x -->\r\n  ```mermaid\r\n  flowchart TD\r\n  ```\r\n');
  assert.throws(() => updateMarkdown('<!-- drawio: x -->\n```mermaid\nold', load), /never closed/);
});
