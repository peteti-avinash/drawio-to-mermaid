// Raw DEFLATE (RFC 1951). Small and synchronous, so the page and the command
// line tool share the same code.

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const MAX_BITS = 15;

function buildTable(lengths) {
  const counts = new Uint16Array(MAX_BITS + 1);
  for (const length of lengths) counts[length]++;
  counts[0] = 0;
  const offsets = new Uint16Array(MAX_BITS + 2);
  for (let i = 1; i <= MAX_BITS; i++) offsets[i + 1] = offsets[i] + counts[i];
  const symbols = new Uint16Array(lengths.length);
  lengths.forEach((length, symbol) => {
    if (length) symbols[offsets[length]++] = symbol;
  });
  return { counts, symbols };
}

let fixedTables;
function getFixedTables() {
  if (!fixedTables) {
    const lengths = [];
    for (let i = 0; i < 288; i++) lengths.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
    fixedTables = { literals: buildTable(lengths), distances: buildTable(new Array(30).fill(5)) };
  }
  return fixedTables;
}

/**
 * @param {Uint8Array} input
 * @param {number} [limit] refuse to produce more bytes than this
 * @returns {Uint8Array}
 */
export function inflateRaw(input, limit = 256 * 1024 * 1024) {
  let output = new Uint8Array(Math.max(1024, input.length * 4));
  let length = 0;
  let position = 0;
  let bitBuffer = 0;
  let bitCount = 0;

  function bits(count) {
    while (bitCount < count) {
      if (position >= input.length) throw new Error('Compressed data ends too early');
      bitBuffer |= input[position++] << bitCount;
      bitCount += 8;
    }
    const value = bitBuffer & ((1 << count) - 1);
    bitBuffer >>>= count;
    bitCount -= count;
    return value;
  }

  function symbol({ counts, symbols }) {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let i = 1; i <= MAX_BITS; i++) {
      code |= bits(1);
      const count = counts[i];
      if (code - count < first) return symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error('Compressed data is damaged');
  }

  function reserve(count) {
    if (length + count > limit) throw new Error('Compressed data is too large');
    if (length + count <= output.length) return;
    const bigger = new Uint8Array(Math.max(output.length * 2, length + count));
    bigger.set(output);
    output = bigger;
  }

  function readTables() {
    const literalCount = bits(5) + 257;
    const distanceCount = bits(5) + 1;
    const codeCount = bits(4) + 4;
    const codeLengths = new Array(19).fill(0);
    for (let i = 0; i < codeCount; i++) codeLengths[CODE_LENGTH_ORDER[i]] = bits(3);
    const codes = buildTable(codeLengths);
    const lengths = [];
    while (lengths.length < literalCount + distanceCount) {
      const value = symbol(codes);
      if (value < 16) {
        lengths.push(value);
        continue;
      }
      if (value === 16 && !lengths.length) throw new Error('Compressed data is damaged');
      const repeated = value === 16 ? lengths[lengths.length - 1] : 0;
      let times = value === 16 ? 3 + bits(2) : value === 17 ? 3 + bits(3) : 11 + bits(7);
      while (times--) lengths.push(repeated);
    }
    return {
      literals: buildTable(lengths.slice(0, literalCount)),
      distances: buildTable(lengths.slice(literalCount, literalCount + distanceCount)),
    };
  }

  let last;
  do {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuffer = 0;
      bitCount = 0;
      const size = input[position] | (input[position + 1] << 8);
      position += 4;
      if (!(position + size <= input.length)) throw new Error('Compressed data ends too early');
      reserve(size);
      output.set(input.subarray(position, position + size), length);
      position += size;
      length += size;
    } else if (type === 3) {
      throw new Error('Compressed data is damaged');
    } else {
      const { literals, distances } = type === 1 ? getFixedTables() : readTables();
      for (;;) {
        let value = symbol(literals);
        if (value === 256) break;
        if (value < 256) {
          reserve(1);
          output[length++] = value;
          continue;
        }
        value -= 257;
        if (value >= LENGTH_BASE.length) throw new Error('Compressed data is damaged');
        const size = LENGTH_BASE[value] + bits(LENGTH_EXTRA[value]);
        const code = symbol(distances);
        if (code >= DISTANCE_BASE.length) throw new Error('Compressed data is damaged');
        const distance = DISTANCE_BASE[code] + bits(DISTANCE_EXTRA[code]);
        if (distance > length) throw new Error('Compressed data is damaged');
        reserve(size);
        for (let i = 0; i < size; i++, length++) output[length] = output[length - distance];
      }
    }
  } while (!last);
  return output.subarray(0, length);
}
