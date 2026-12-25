#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { convert, describeNotes, DIRECTIONS } from './src/index.js';
import { toMarkdown, updateMarkdown } from './src/markdown.js';

const HELP = `Converts draw.io diagrams to Mermaid flowcharts, and class, entity
relationship and sequence diagrams.

Usage
  drawio-to-mermaid <file> [options]
  drawio-to-mermaid --update <README.md>... [--check]

<file> is a .drawio or .xml file, or a .png, .svg or .html file exported from
draw.io with a copy of the diagram in it. Use - to read from standard input.

Options
  -o, --output <file>     write to this file instead of the screen
  -p, --page <page>       the number or the name of the page to convert
  -d, --direction <dir>   ${DIRECTIONS.join(', ')}; found from the drawing if left out
                          (flowcharts and class diagrams)
      --no-colors         leave the colors out (only flowcharts have them)
      --flowchart         draw tables and classes as boxes in a flowchart
  -m, --markdown          write Markdown, with a code block for each diagram
  -q, --quiet             do not list what was left out or changed
  -u, --update            fill in the diagrams of Markdown files, below lines like
                          <!-- drawio: docs/flow.drawio --> or
                          <!-- drawio: docs/flow.drawio#Page name -->
      --check             with --update: change nothing, fail if a file is out of date
  -h, --help              show this help
  -v, --version           show the version
`;

const EMPTY = 'there are no shapes with text or arrows to convert.';

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: 'string', short: 'o' },
      page: { type: 'string', short: 'p' },
      direction: { type: 'string', short: 'd' },
      'no-colors': { type: 'boolean' },
      flowchart: { type: 'boolean' },
      markdown: { type: 'boolean', short: 'm' },
      quiet: { type: 'boolean', short: 'q' },
      update: { type: 'boolean', short: 'u' },
      check: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help) return void process.stdout.write(HELP);
  if (values.version) {
    return void console.log(JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version);
  }
  const options = { direction: values.direction?.toUpperCase(), colors: !values['no-colors'], flowchart: values.flowchart };
  if (options.direction === 'TB') options.direction = 'TD';
  if (options.direction && !DIRECTIONS.includes(options.direction)) throw new Error(`Unknown direction "${values.direction}". Use ${DIRECTIONS.join(', ')}.`);
  if (!positionals.length) throw new Error('Which file? Try drawio-to-mermaid --help.');
  if (values.update) return updateFiles(positionals, options, values);
  if (values.check) throw new Error('--check only works together with --update.');
  if (positionals.length > 1) throw new Error('Convert one file at a time.');

  const [file] = positionals;
  const pages = convert(readFileSync(file === '-' ? 0 : file), options);
  const chosen = (values.page === undefined ? pages : findPage(pages, values.page, file)).filter((page) => page.code);
  if (!chosen.length) throw new Error(`${file}: ${EMPTY}`);
  const asMarkdown = values.markdown || /\.(md|markdown)$/i.test(values.output ?? '');
  if (chosen.length > 1 && !asMarkdown) {
    const list = (values.page === undefined ? pages : chosen).map((page) => `  ${page.page}  ${page.name}${page.code ? '' : ' (nothing to convert)'}`).join('\n');
    const what = chosen.every(({ page }) => page === chosen[0].page) ? `Page "${chosen[0].pageName}" has several diagrams. Choose one by its name` : `${file} has several pages. Choose one`;
    throw new Error(`${what} with --page, or get all of them with --markdown.\n${list}`);
  }
  const text = asMarkdown ? toMarkdown(chosen) : chosen[0].code;
  if (values.output) writeFileSync(values.output, text);
  else process.stdout.write(text);
  if (!values.quiet) {
    if (asMarkdown && values.page === undefined) {
      for (const page of pages) if (!page.code) console.error(`${page.name}: ${EMPTY}`);
    }
    for (const page of chosen) report(page, chosen.length > 1);
  }
}

/** The diagrams of a page, or one of them. */
function findPage(pages, wanted, file) {
  const tests = [({ name }) => name === wanted, ({ pageName }) => pageName === wanted, ({ page }) => String(page) === wanted];
  for (const test of tests) {
    const found = pages.filter(test);
    if (found.length) return found[0].name === wanted ? [found[0]] : found.filter(({ page }) => page === found[0].page);
  }
  throw new Error(`${file} has no page "${wanted}". Its pages: ${pages.map(({ name }) => name).join(', ')}`);
}

function report(page, withName) {
  const width = process.stderr.columns ?? 100;
  for (const { level, text, items } of describeNotes(page.notes)) {
    console.error(`${withName ? `${page.name}: ` : ''}${level === 'lost' ? 'Left out' : 'Changed'}: ${text}`);
    const shown = items.slice(0, 10);
    for (const item of shown) console.error(`  - ${item.length > width - 5 ? `${item.slice(0, width - 6)}…` : item}`);
    if (items.length > shown.length) console.error(`  - and ${items.length - shown.length} more`);
  }
}

function updateFiles(files, options, { check, quiet }) {
  const outdated = [];
  for (const file of files) {
    const before = readFileSync(file, 'utf8');
    const { text, count } = updateMarkdown(before, (target, wanted) => {
      const pages = convert(readFileSync(resolve(dirname(file), target)), options);
      const page = (wanted === undefined ? pages : findPage(pages, wanted, target)).find(({ code }) => code);
      if (!page) throw new Error(`${target}: ${EMPTY}`);
      return page.code;
    });
    if (!count) throw new Error(`${file} has no line like <!-- drawio: flow.drawio -->.`);
    if (text !== before) {
      outdated.push(file);
      if (!check) writeFileSync(file, text);
    }
    if (!quiet) console.error(`${file}: ${text === before ? 'up to date' : check ? 'out of date' : 'updated'}`);
  }
  if (check && outdated.length) process.exitCode = 1;
}

process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') throw error;
});
try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
