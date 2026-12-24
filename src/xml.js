// A small XML reader: elements, attributes and text are all a draw.io file
// needs. Browsers have DOMParser but Node does not, and the page and the
// command line tool should read a file the same way.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Decodes the XML entities in a text. Other named entities stay as they are. */
export function decodeXml(text) {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (match, hex, decimal, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : parseInt(decimal, 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!(?:"[^"]*"|'[^']*'|\[[\s\S]*?\]|[^>])*>|<\/([^\s>]+)\s*>|<([^\s/>!?][^\s/>]*)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+|</g;
const ATTRIBUTE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/**
 * @typedef {{name: string, attributes: Record<string, string>, children: XmlNode[], text: string}} XmlNode
 */

/**
 * @param {string} source
 * @returns {XmlNode} the root element
 */
export function parseXml(source) {
  const document = element('#document', {});
  const open = [document];
  for (const match of source.matchAll(TOKEN)) {
    const [token, cdata, closing, opening, attributes, selfClosing] = match;
    const current = open[open.length - 1];
    if (opening) {
      const node = element(opening, readAttributes(attributes));
      current.children.push(node);
      if (!selfClosing) open.push(node);
    } else if (closing) {
      if (current.name !== closing) throw new Error(`Not valid XML: </${closing}> closes <${current.name}>`);
      open.pop();
    } else if (cdata !== undefined) {
      current.text += cdata;
    } else if (token === '<') {
      throw new Error('Not valid XML: a tag is damaged');
    } else if (token[0] !== '<') {
      current.text += decodeXml(token);
    }
  }
  if (open.length > 1) throw new Error(`Not valid XML: <${open[open.length - 1].name}> is never closed`);
  if (!document.children.length) throw new Error('Not valid XML: no element found');
  return document.children[0];
}

function element(name, attributes) {
  return { name, attributes, children: [], text: '' };
}

function readAttributes(source) {
  const attributes = Object.create(null);
  for (const [, name, double, single] of source.matchAll(ATTRIBUTE)) {
    attributes[name] = decodeXml((double ?? single).replace(/\r\n?|[\n\t]/g, ' '));
  }
  return attributes;
}
