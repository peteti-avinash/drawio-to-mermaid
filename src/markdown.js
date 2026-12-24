const MARKER = /^([ \t]*)<!--[ \t]*drawio:[ \t]*(.+?)[ \t]*-->[ \t]*$/;
const FENCE = /^[ \t]*(`{3,}|~{3,})[ \t]*mermaid[ \t]*$/;

export function fence(code) {
  return `\`\`\`mermaid\n${code.trimEnd()}\n\`\`\``;
}

/** One heading and one code block for each page. */
export function toMarkdown(pages) {
  return `${pages.map(({ name, code }) => (pages.length > 1 ? `## ${name.replace(/[\\`*_[\]<>#]/g, '\\$&')}\n\n` : '') + fence(code)).join('\n\n')}\n`;
}

/**
 * Fills in the diagrams of a Markdown document. A line like
 * `<!-- drawio: flow.drawio -->` or `<!-- drawio: flow.drawio#Page name -->`
 * gets the diagram as a Mermaid block below it, replacing the one from last time.
 *
 * @param {string} text
 * @param {(file: string, page: string | undefined) => string} load returns the Mermaid code
 */
export function updateMarkdown(text, load) {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const result = [];
  let count = 0;
  let codeBlock;
  for (let i = 0; i < lines.length; i++) {
    result.push(lines[i]);
    // a marker inside a code block is an example, not a marker
    const mark = /^[ \t]*(`{3,}|~{3,})/.exec(lines[i])?.[1];
    if (codeBlock) {
      if (mark && mark[0] === codeBlock[0] && mark.length >= codeBlock.length && lines[i].trim() === mark) codeBlock = undefined;
      continue;
    }
    if (mark) {
      codeBlock = mark;
      continue;
    }
    const marker = MARKER.exec(lines[i]);
    if (!marker) continue;
    const [, indent, target] = marker;
    const hash = target.indexOf('#');
    const code = load(hash < 0 ? target : target.slice(0, hash), hash < 0 ? undefined : target.slice(hash + 1));
    let next = i + 1;
    while (next < lines.length && !lines[next].trim()) next++;
    const open = FENCE.exec(lines[next] ?? '')?.[1];
    if (open) {
      let end = next + 1;
      while (end < lines.length && lines[end].trim() !== open) end++;
      if (end === lines.length) throw new Error(`The Mermaid block below "${lines[i].trim()}" is never closed.`);
      i = end;
    }
    result.push(...fence(code).split('\n').map((line) => (line ? indent + line : line)));
    count++;
  }
  return { text: result.join(newline), count };
}
