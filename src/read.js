import { inflateRaw } from './inflate.js';
import { decodeXml, parseXml } from './xml.js';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];
const NOT_DRAWIO = 'This is not a draw.io diagram. Use a .drawio or .xml file, or a PNG, SVG or HTML file exported with a copy of the diagram in it.';

/**
 * Finds the pages in any file draw.io writes: .drawio and .xml (compressed or
 * not), and .png, .svg and .html with an embedded diagram. Text copied from the
 * draw.io editor works too.
 *
 * @param {string | Uint8Array} input
 * @returns {{name: string, root: import('./xml.js').XmlNode}[]}
 */
export function readPages(input) {
  const text = (typeof input === 'string' ? input : bytesToText(input)).replace(/^\uFEFF/, '').trim();
  return pagesFromText(text);
}

function pagesFromText(text) {
  if (!text) throw new Error('The file is empty.');
  if (/^%3C/i.test(text)) text = decodeURIComponent(text).trim();

  const htmlExport = /\sdata-mxgraph=(?:"([^"]*)"|'([^']*)')/.exec(text);
  if (htmlExport) {
    const { xml } = JSON.parse(decodeXml(htmlExport[1] ?? htmlExport[2]));
    if (!xml) throw new Error('This HTML file only links to a diagram. Use the diagram file itself.');
    return pagesFromText(xml.trim());
  }
  if (!text.startsWith('<')) {
    const unpacked = tryUnpack(text);
    if (unpacked?.startsWith('<')) return pagesFromText(unpacked);
    throw new Error(NOT_DRAWIO);
  }
  if (!/<(?:mxfile|mxGraphModel|svg|diagram)\b/.test(text)) throw new Error(NOT_DRAWIO);

  const root = parseXml(text);
  if (root.name === 'svg') {
    const { content } = root.attributes;
    if (!content) throw new Error('This SVG has no draw.io diagram in it. In draw.io, export it with "Include a copy of my diagram".');
    return pagesFromText(content.trim());
  }
  if (root.name === 'mxGraphModel') return [{ name: 'Page-1', root }];
  const diagrams = root.name === 'diagram' ? [root] : root.children.filter((child) => child.name === 'diagram');
  if (root.name !== 'mxfile' && root.name !== 'diagram') throw new Error(NOT_DRAWIO);
  return diagrams.map((diagram, index) => ({
    name: diagram.attributes.name || `Page-${index + 1}`,
    root: graphModel(diagram),
  }));
}

function graphModel(diagram) {
  const model = diagram.children.find((child) => child.name === 'mxGraphModel');
  if (model) return model;
  const text = diagram.text.trim();
  if (!text) return { name: 'mxGraphModel', attributes: {}, children: [], text: '' };
  const unpacked = text.startsWith('<') ? text : tryUnpack(text);
  if (!unpacked) throw new Error('A page in this file is damaged and cannot be unpacked.');
  return parseXml(unpacked);
}

/** draw.io packs a page as base64(deflate(encodeURIComponent(xml))). */
function tryUnpack(text) {
  try {
    const binary = atob(text.replace(/\s+/g, ''));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const xml = new TextDecoder().decode(inflateRaw(bytes));
    return xml.startsWith('%') ? decodeURIComponent(xml) : xml;
  } catch {
    return undefined;
  }
}

function bytesToText(bytes) {
  if (PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) return textInPng(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  return new TextDecoder().decode(bytes);
}

function textInPng(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const latin1 = (part) => Array.from(part, (byte) => String.fromCharCode(byte)).join('');
  for (let position = 8; position + 12 <= bytes.length; ) {
    const size = view.getUint32(position);
    const type = latin1(bytes.subarray(position + 4, position + 8));
    const data = bytes.subarray(position + 8, position + 8 + size);
    position += 12 + size;
    if (type !== 'tEXt' && type !== 'zTXt') continue;
    const end = data.indexOf(0);
    const keyword = latin1(data.subarray(0, end));
    if (keyword !== 'mxfile' && keyword !== 'mxGraphModel') continue;
    // zTXt: one byte for the method, then a zlib stream with a two byte header
    const value = type === 'tEXt' ? data.subarray(end + 1) : inflateRaw(data.subarray(end + 4));
    const text = new TextDecoder().decode(value);
    return /^%3C/i.test(text) ? decodeURIComponent(text) : text;
  }
  throw new Error('This PNG has no draw.io diagram in it. In draw.io, export it with "Include a copy of my diagram".');
}
