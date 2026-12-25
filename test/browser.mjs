// Runs the page in Chrome: npm run test:browser
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { chromium } from 'playwright-core';
import { convert } from '../src/index.js';
import { quote } from '../src/mermaid.js';
import { arrow, box, model, onArrow, shape } from './helpers.js';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.drawio': 'application/xml' };
const root = new URL('../', import.meta.url);
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html');
  try {
    const body = readFileSync(new URL(`.${path}`, root));
    response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' });
const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1200, height: 900 } });
const page = await context.newPage();
const problems = [];
const outside = [];
page.on('pageerror', (error) => problems.push(String(error)));
page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
page.on('request', (request) => /^(https?|wss?):/.test(request.url()) && !request.url().startsWith(origin) && outside.push(request.url()));

const upload = (name, text) => page.setInputFiles('#file', { name, mimeType: 'application/xml', buffer: Buffer.from(text) });
const nodes = () => page.locator('#preview svg g.node').count();
const drawn = (count) => page.waitForFunction((n) => document.querySelectorAll('#preview svg g.node').length === n, count);
const code = () => page.inputValue('#code');
const step = async (name, run) => {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    console.log(`FAIL ${name}\n     ${error.stack}`);
    process.exitCode = 1;
  }
};

await page.goto(origin);

await step('the example is converted and drawn', async () => {
  await page.click('[data-example="order.drawio"]');
  await drawn(8);
  assert.equal(await code(), readFileSync(new URL('examples/order.mmd', root), 'utf8'));
  assert.match(await page.innerText('#notes'), /Left out[\s\S]*1 text belongs to no shape[\s\S]*Changed/);
});
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/page.png` });

await step('the preview fits, or is shown in full size', async () => {
  const height = () => page.evaluate(() => {
    const preview = document.getElementById('preview');
    return [preview.querySelector('svg').getBoundingClientRect().height, preview.clientHeight];
  });
  const [fitted, room] = await height();
  assert.ok(fitted <= room && fitted > room * 0.8, `${fitted} in ${room}`);
  await page.check('#full');
  const [full] = await height();
  assert.ok(full > room, `${full} in ${room}`);
  await page.uncheck('#full');
});

await step('copy for Markdown', async () => {
  await page.click('#copy-markdown');
  await page.waitForFunction(() => document.getElementById('status').textContent === 'Copied');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `\`\`\`mermaid\n${(await code()).trim()}\n\`\`\`\n`);
});

await step('pages, direction and colors', async () => {
  const two = `<mxfile><diagram name="One">${model(shape('a', 'A', [0, 0], 'fillColor=#ff0000;'))}</diagram><diagram name="Two">${model(shape('a', 'A'), shape('b', 'B', [0, 90]), arrow('e', 'a', 'b'))}</diagram></mxfile>`;
  await upload('two.drawio', two);
  await drawn(1);
  assert.match(await code(), /fill:#ff0000/);
  await page.uncheck('#colors');
  assert.doesNotMatch(await code(), /fill/);
  await page.selectOption('#page', { label: 'Two' });
  await drawn(2);
  await page.selectOption('#direction', 'RL');
  assert.match(await code(), /^flowchart RL/);
  assert.equal(await page.locator('#page').inputValue(), '1');
  await page.selectOption('#direction', '');
  await page.check('#colors');
});

await step('shapes copied in draw.io can be pasted', async () => {
  await page.locator('h1').click();
  await page.evaluate((text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  }, encodeURIComponent(model(shape('a', 'Pasted'))));
  await drawn(1);
  assert.match(await code(), /pasted\["Pasted"\]/);
});

await step('edits in the text are drawn', async () => {
  await page.fill('#code', 'flowchart TD\n  a --> b --> c');
  await drawn(3);
  await page.fill('#code', 'flowchart TD\n  a --> ');
  await page.waitForFunction(() => /Mermaid cannot draw this/.test(document.getElementById('preview').textContent));
});

await step('other files give a message', async () => {
  await upload('note.txt', 'hello');
  assert.match(await page.innerText('#error'), /not a draw\.io diagram/);
});

await step('sequence diagrams', async () => {
  await page.click('[data-example="sign-in.drawio"]');
  await page.waitForFunction(() => document.querySelectorAll('#preview .messageText').length === 8);
  assert.equal(await code(), readFileSync(new URL('examples/sign-in.mmd', root), 'utf8'));
  assert.equal(await page.isVisible('#direction'), false);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/sequence.png` });
  await page.click('[data-example="order.drawio"]');
  await drawn(8);
  assert.equal(await page.isVisible('#direction'), true);
});

await step('entity and class diagrams, and the same as a flowchart', async () => {
  const visible = () => Promise.all(['#direction', '#colors', '#flowchart'].map((id) => page.isVisible(id)));
  await page.click('[data-example="shop.drawio"]');
  await page.waitForFunction(() => /customer_id/.test(document.querySelector('#preview svg')?.textContent));
  await drawn(4);
  assert.equal(await code(), readFileSync(new URL('examples/shop.mmd', root), 'utf8'));
  assert.deepEqual(await visible(), [false, false, true]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/er.png` });
  await page.click('[data-example="library.drawio"]');
  await page.waitForFunction(() => /canBorrow/.test(document.querySelector('#preview svg')?.textContent));
  assert.equal(await code(), readFileSync(new URL('examples/library.mmd', root), 'utf8'));
  assert.deepEqual(await visible(), [true, false, true]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/class.png` });
  await page.check('#flowchart');
  assert.match(await code(), /^flowchart /);
  await drawn(6);
  assert.deepEqual(await visible(), [true, true, true]);
  await page.uncheck('#flowchart');
  assert.match(await code(), /^classDiagram/);
  await page.click('[data-example="order.drawio"]');
  await drawn(8);
  assert.deepEqual(await visible(), [true, true, false]);
});

await step('texts in class and entity diagrams are shown as they are', async () => {
  const texts = ['a; b', '#1', 'x #35; y', '<b>T</b>', 'Map<K, List<V>>', '&amp; &', '100%% sure', '%%{init: {}}%%', 'end', 'note: x', 'A-->B: z', '"quoted"', "it's", '`code`', '[else]', '\\server\\x', 'x \\', '{a: 1}', '}', '+1', 'f(', 'a) b',
    'namespace X', 'direction LR', '- item', '1. one', '**bold**', '__init__(self)', '~~s~~', 'x*', 'x$', '$$x$$', '[x](javascript:alert(1))', 'https://example.com/a_b', '# x', 'constructor', '__proto__', 'PK', 'int x', 'click A',
    'accTitle: x', '<script>window.hacked=1</script>', '<img src=x onerror="window.hacked=1">'];
  const plain = (text) => text.replace(/[\s\u200b\ufeff]+/g, '').replace(/ˋ/g, '`');
  const other = box('b', 'Other', ['+ x: int', null], [400, 0]);
  const table = (id, title, x) => box(id, title, [['PK', 'id int']], [x, 0]);
  const feet = 'startArrow=ERmandOne;endArrow=ERzeroToMany;';
  const places = {
    'title of a class': (text) => [box('a', text, ['+ x: int', null]), other],
    member: (text) => [box('a', 'A', ['+ x: int', text, null, '+ f()']), other],
    relation: (text) => [box('a', 'A', ['+ x: int', null]), other, arrow('e', 'a', 'b', text, '')],
    count: (text) => [box('a', 'A', ['+ x: int', null]), other, arrow('e', 'a', 'b', '', ''), onArrow('e', text, 0.9)],
    note: (text) => [box('a', 'A', ['+ x: int', null]), other, shape('n', text, [0, 300], 'shape=note;')],
    'title of a table': (text) => [table('a', text, 0), table('b', 'B', 400), arrow('e', 'a', 'b', '', feet)],
    'relation of tables': (text) => [table('a', 'A', 0), table('b', 'B', 400), arrow('e', 'a', 'b', text, feet)],
  };
  const items = Object.entries(places).flatMap(([place, cells]) => texts.map((text) => ({ place, text, code: convert(model(...cells(text)))[0].code })));
  const shown = await page.evaluate(async (codes) => {
    const all = [];
    for (const [index, code] of codes.entries()) {
      try {
        const { svg } = await window.mermaid.render(`text-${index}`, code);
        const image = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg');
        for (const element of image.querySelectorAll('style, defs, marker')) element.remove();
        all.push(image.textContent);
      } catch (error) {
        all.push(`${error}`);
      }
    }
    return all;
  }, items.map((item) => item.code));
  assert.deepEqual(items.filter(({ text }, i) => !plain(shown[i]).includes(plain(text))).map(({ place, text }) => `${place}: ${text}`), []);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
});

await step('texts in sequence diagrams are shown as they are', async () => {
  const texts = ['a; b', '#1', 'x #35; y', '<b>T</b>', 'List<T>', '&amp; &', '100%% sure', '%%{init: {}}%%', 'end', 'note: x', 'wrap: x', ':nowrap: y', 'A->>B: z', '"quoted"', "it's", '`code`', '[else]',
    '\\server\\x', '{a: 1}', '+1', '-1', '()', 'as', 'loop', 'activate A', 'C:\\x', 'ünï 日本', '- item', '1. one', '**bold**', '$$x$$', '@{ "type": "queue" }', '<script>window.hacked=1</script>', '<img src=x onerror="window.hacked=1">'];
  const y = (index) => 100 + index * 40;
  const line = (id, label, x) => shape(id, label, [x, 0, 100, 3000], 'shape=umlLifeline;');
  const shown = async (selector) => (await page.locator(`#preview ${selector}`).allTextContents()).map((text) => text.replace(/[\u200b\ufeff]/g, '').trim());
  const parts = {
    '.messageText': (text, i) => arrow(`m${i}`, [50, y(i)], [350, y(i)], text, ''),
    '.noteText': (text, i) => shape(`m${i}`, text, [420, y(i), 90, 30], 'shape=note;'),
  };
  for (const [selector, part] of Object.entries(parts)) {
    await upload('texts.drawio', model(line('a', 'A', 0), line('b', 'B', 300), ...texts.map(part)));
    await page.waitForFunction(([css, count]) => document.querySelectorAll(`#preview ${css}`).length === count, [selector, texts.length]);
    assert.deepEqual(await shown(selector), texts);
  }
  await upload('names.drawio', model(...texts.map((text, i) => line(`p${i}`, text, i * 200))));
  await page.waitForFunction((count) => document.querySelectorAll('#preview text.actor').length === count * 2, texts.length);
  assert.deepEqual([...new Set(await shown('text.actor'))].sort(), [...texts].sort());
  assert.equal(await page.evaluate(() => window.hacked), undefined);
});

await step('labels cannot run code', async () => {
  const labels = ['<img src=x onerror="window.hacked=1">', '"]\nclick a call alert()', '<script>window.hacked=1</script>', '%%{init: {"securityLevel":"loose"}}%%', '[x](javascript:window.hacked=1)'];
  await upload('bad.drawio', model(...labels.map((label, i) => shape(`s${i}`, label, [0, i * 60], ''))));
  await drawn(labels.length);
  const plain = (text) => text.replace(/[\s\u200b\ufeff]+/g, '');
  const text = plain(await page.locator('#preview svg').textContent());
  for (const label of labels) for (const line of label.split('\n')) assert.ok(text.includes(plain(line)), line);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  assert.equal(await page.locator('#preview img, #preview script').count(), 0);
  assert.equal(await nodes(), labels.length);
});

await step('labels are shown as they are', async () => {
  const lines = ['1. first', '2) b', '- item', '* star', '# heading', '> quote', '**bold** __x__', 'a*b*c', '0..*', 'a_b_c', '~~s~~', '~/a/~b', '`code`', '---', '===', '***', '____', '~~~', '| a | b |', '--- | ---',
    'https://example.com/a_b', 'www.example.com', 'me@example.com', '[a](b)', '![a](b)', 'C:\\new\\*', '\\', '&amp; &#35; #35;', '50 %% x', 'fa:fa-car x', '$$x$$', '{a} [b] (c) |d|', 'a --> b;', 'end', '日本語 🎉', '"', "'", '<br>'];
  const labels = lines.flatMap((line) => [line, `${line}\nsecond`, `first\n${line}\n${line}`]);
  const wrong = await page.evaluate(async (items) => {
    const clean = (text) => text.replace(/[\s\u200b\ufeff]+/g, '').replace(/ˋ/g, '`');
    const bad = [];
    for (const [index, [label, quoted]] of items.entries()) {
      for (const [kind, text] of [['node', `a[${quoted}]`], ['edge', `a[" "] -->|${quoted}| b[" "]`], ['cluster', `subgraph s [${quoted}]\na[" "]\nend`]]) {
        const { svg } = await window.mermaid.render(`label-${kind}-${index}`, `flowchart TD\n${text}`);
        const shown = new DOMParser().parseFromString(svg, 'text/html').querySelector({ node: 'g.node', edge: 'g.edgeLabels', cluster: 'g.cluster' }[kind]).textContent;
        if (clean(shown) !== clean(label)) bad.push(`${kind} ${JSON.stringify(label)}: ${JSON.stringify(shown)}`);
      }
    }
    return bad;
  }, labels.map((label) => [label, quote(label)]));
  assert.deepEqual(wrong, []);
});

await step('fits on a phone', async () => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.click('[data-example="order.drawio"]');
  await drawn(8);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/phone.png` });
});

await step('nothing leaves the computer', async () => {
  assert.deepEqual(outside, []);
  assert.deepEqual(problems, []);
  assert.equal(await page.evaluate(() => fetch('https://example.com').then(() => 'sent', () => 'blocked')), 'blocked');
});

await browser.close();
server.close();
