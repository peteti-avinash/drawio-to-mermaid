import { convert, describeNotes } from '../src/index.js';
import { fence } from '../src/markdown.js';

const MERMAID = new URL('../vendor/mermaid-13.0.0.min.js', import.meta.url).href;
const EMPTY = 'There are no shapes with text or arrows to convert.';
const get = (id) => document.getElementById(id);
const dark = matchMedia('(prefers-color-scheme: dark)');

let source; // the content of the open file
let fileName = 'diagram';
let pages = [];
let drawing = 0;

function open(content, name) {
  let converted;
  try {
    converted = convert(content, options());
  } catch (error) {
    showError(error.message);
    return;
  }
  if (!converted.some((page) => page.code)) {
    showError(EMPTY);
    return;
  }
  source = content;
  fileName = name;
  pages = converted;
  get('error').hidden = true;
  get('result').hidden = false;
  document.body.classList.add('has-result');
  get('name').textContent = name;
  const select = get('page');
  select.replaceChildren(...pages.map((page, index) => new Option(page.name, index)));
  select.value = pages.findIndex((page) => page.code);
  get('page-field').hidden = pages.length < 2;
  show();
}

const options = () => ({ direction: get('direction').value || undefined, colors: get('colors').checked, flowchart: get('flowchart').checked });

function showError(message) {
  get('error').textContent = message;
  get('error').hidden = false;
}

function show() {
  const page = pages[get('page').value];
  get('code').value = page.code;
  for (const id of ['copy', 'copy-markdown', 'download']) get(id).disabled = !page.code;
  const isShown = {
    direction: page.type === 'flowchart' || page.type === 'class',
    colors: page.type === 'flowchart',
    flowchart: page.type === 'class' || page.type === 'er' || get('flowchart').checked,
  };
  for (const [id, shown] of Object.entries(isShown)) get(id).parentElement.hidden = !shown;
  get('status').textContent = '';
  showNotes(page);
  if (page.code) draw();
  else message(EMPTY);
}

function showNotes(page) {
  const notes = describeNotes(page.notes);
  const list = (level, title) => {
    const entries = notes.filter((note) => note.level === level);
    if (!entries.length) return [];
    const heading = document.createElement('h2');
    heading.textContent = title;
    return [heading, ...entries.map(({ text, items }) => {
      if (!items.length) {
        const plain = document.createElement('p');
        plain.className = 'plain';
        plain.textContent = text;
        return plain;
      }
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = text;
      const ul = document.createElement('ul');
      ul.append(...items.map((item) => Object.assign(document.createElement('li'), { textContent: item })));
      details.append(summary, ul);
      return details;
    })];
  };
  get('notes').replaceChildren(...list('lost', 'Left out'), ...list('changed', 'Changed'));
}

function message(text) {
  get('preview').replaceChildren(Object.assign(document.createElement('p'), { textContent: text }));
}

let loading;
function loadMermaid() {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = MERMAID;
    script.onload = () => resolve(window.mermaid);
    script.onerror = () => {
      loading = undefined;
      reject(new Error('Mermaid could not be loaded.'));
    };
    document.head.append(script);
  });
  return loading;
}

async function draw() {
  const number = ++drawing;
  const code = get('code').value;
  if (!get('preview').childElementCount) message('Drawing…');
  try {
    const mermaid = await loadMermaid();
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true, maxTextSize: 1e6, maxEdges: 5000, theme: dark.matches ? 'dark' : 'default' });
    const { svg } = await mermaid.render(`drawing-${number}`, code);
    if (number !== drawing) return;
    const image = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg');
    image.style.setProperty('--width', `${image.viewBox.baseVal.width}px`);
    get('preview').replaceChildren(image);
  } catch (error) {
    if (number === drawing) message(`Mermaid cannot draw this: ${error.message}`);
  }
}

async function openFile(file) {
  if (file) open(new Uint8Array(await file.arrayBuffer()), file.name);
}

get('file').addEventListener('change', (event) => {
  openFile(event.target.files[0]);
  event.target.value = '';
});
for (const button of document.querySelectorAll('[data-example]')) {
  button.addEventListener('click', async () => {
    const name = button.dataset.example;
    try {
      const response = await fetch(new URL(`../examples/${name}`, import.meta.url));
      if (!response.ok) throw new Error();
      open(await response.text(), name);
    } catch {
      showError('The example could not be loaded.');
    }
  });
}

addEventListener('dragover', (event) => {
  event.preventDefault();
  document.body.classList.add('dragging');
});
addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('dragging');
});
addEventListener('drop', (event) => {
  event.preventDefault();
  document.body.classList.remove('dragging');
  const [file] = event.dataTransfer.files;
  if (file) openFile(file);
  else if (event.dataTransfer.getData('text')) open(event.dataTransfer.getData('text'), 'Dropped diagram');
});
addEventListener('paste', (event) => {
  if (event.target === get('code')) return;
  const [file] = event.clipboardData.files;
  const text = event.clipboardData.getData('text');
  if (text) open(text, 'Pasted diagram');
  else if (file) openFile(file);
});

get('page').addEventListener('change', show);
get('full').addEventListener('change', () => get('preview').classList.toggle('full', get('full').checked));
for (const id of ['direction', 'colors', 'flowchart']) {
  get(id).addEventListener('change', () => {
    pages = convert(source, options());
    show();
  });
}
let typing;
get('code').addEventListener('input', () => {
  clearTimeout(typing);
  typing = setTimeout(draw, 400);
});
dark.addEventListener('change', () => {
  if (get('code').value) draw();
});

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    get('status').textContent = 'Copied';
  } catch {
    get('code').select();
    get('status').textContent = 'Press Ctrl+C to copy';
  }
}
get('copy').addEventListener('click', () => copy(get('code').value));
get('copy-markdown').addEventListener('click', () => copy(`${fence(get('code').value)}\n`));
get('download').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([get('code').value], { type: 'text/plain' }));
  link.download = `${fileName.replace(/\.(drawio|dio|xml|png|svg|html?)$/i, '').replace(/\.drawio$/i, '')}.mmd`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
