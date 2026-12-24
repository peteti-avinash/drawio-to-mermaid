import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { inflateRaw } from '../src/inflate.js';
import { readPages } from '../src/read.js';
import { parseXml } from '../src/xml.js';
import { model, shape } from './helpers.js';

const xml = model(shape('a', 'Straße & <b>日本</b>'));
const labelOf = (page) => page.root.children[0].children[2].attributes.value;
const packed = deflateRawSync(Buffer.from(encodeURIComponent(xml))).toString('base64');
const escape = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

test('reads the same diagram from every kind of file', () => {
  const chunk = (type, data) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    return Buffer.concat([size, Buffer.from(type), data, Buffer.alloc(4)]);
  };
  const png = (type, data) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.alloc(13)), chunk(type, data), chunk('IEND', Buffer.alloc(0))]);
  const file = `<mxfile><diagram name="P">${packed}</diagram></mxfile>`;
  const inputs = {
    model: xml,
    'plain file': `\uFEFF<?xml version="1.0"?>\n<!-- made by hand -->\n<mxfile><diagram name="P">${xml}</diagram></mxfile>`,
    'compressed file': file,
    bytes: new TextEncoder().encode(file),
    'copied from the editor': encodeURIComponent(xml),
    svg: `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg content="${escape(file)}"><g/></svg>`,
    html: `<html><body><div class="mxgraph" data-mxgraph="${escape(JSON.stringify({ xml: file }))}"></div></body></html>`,
    png: png('tEXt', Buffer.from(`mxfile\0${encodeURIComponent(file)}`)),
    'old png': png('zTXt', Buffer.concat([Buffer.from('mxGraphModel\0\0'), deflateSync(Buffer.from(encodeURIComponent(xml)))])),
  };
  for (const [kind, input] of Object.entries(inputs)) {
    const pages = readPages(input);
    assert.equal(pages.length, 1, kind);
    assert.equal(labelOf(pages[0]), 'Straße & <b>日本</b>', kind);
  }
});

test('reads all pages, also empty ones and ones without a name', () => {
  const pages = readPages(`<mxfile><diagram name="First">${packed}</diagram><diagram>${xml}</diagram><diagram name="Empty"></diagram></mxfile>`);
  assert.deepEqual(pages.map((page) => page.name), ['First', 'Page-2', 'Empty']);
});

test('says what is wrong with other files', () => {
  assert.throws(() => readPages(''), /empty/);
  assert.throws(() => readPages('hello'), /not a draw\.io diagram/);
  assert.throws(() => readPages('<html><body>hi</body></html>'), /not a draw\.io diagram/);
  assert.throws(() => readPages('<svg><g/></svg>'), /Include a copy of my diagram/);
  assert.throws(() => readPages(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), /Include a copy of my diagram/);
  assert.throws(() => readPages('<mxfile><diagram>!!!</diagram></mxfile>'), /damaged/);
  assert.throws(() => readPages('<mxGraphModel><root>'), /never closed/);
});

test('XML: entities, CDATA, quotes and comments', () => {
  const root = parseXml('<a x=\'1 "2"\' y="&lt;&#x41;&#66;&amp;amp;&unknown;"><!-- <b> --><c/>t<![CDATA[<d>]]></a>');
  assert.deepEqual({ ...root.attributes }, { x: '1 "2"', y: '<AB&amp;&unknown;' });
  assert.equal(root.children.length, 1);
  assert.equal(root.text, 't<d>');
  assert.throws(() => parseXml('<a><b></a>'), /Not valid XML/);
});

test('inflate gives the same as zlib', () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const size of [0, 1, 100, 5000, 200000]) {
    for (const range of [1, 4, 90, 256]) {
      const data = Uint8Array.from({ length: size }, () => Math.floor(random() * range));
      for (const level of [0, 1, 9]) assert.deepEqual(Buffer.from(inflateRaw(deflateRawSync(data, { level }))), Buffer.from(data));
    }
  }
  assert.throws(() => inflateRaw(deflateRawSync(Buffer.from('some text to pack')).subarray(0, 8)), /ends too early/);
  assert.throws(() => inflateRaw(deflateRawSync(Buffer.alloc(100000)), 1000), /too large/);
});
