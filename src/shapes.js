// What a draw.io shape becomes in Mermaid. Only the classic Mermaid shapes are
// used, because GitHub, GitLab and others do not always run the newest Mermaid.

const SHAPES = {
  '': 'rect', rect: 'rect', rectangle: 'rect', label: 'rect', text: 'rect', html: 'rect', swimlane: 'rect', group: 'rect', container: 'rect',
  table: 'rect', tableRow: 'rect', partialRectangle: 'rect', ext: 'rect', rounded: 'round', treenode: 'round', whitespace: 'rect',
  rhombus: 'diamond', hexagon: 'hexagon', parallelogram: 'slanted', trapezoid: 'trapezoid',
  cylinder: 'cylinder', cylinder2: 'cylinder', cylinder3: 'cylinder', datastore: 'cylinder',
  process: 'subroutine', process2: 'subroutine', doubleellipse: 'doublecircle', startstate: 'circle', endstate: 'doublecircle', waypoint: 'circle',
  'mxgraph.flowchart.process': 'rect', 'mxgraph.flowchart.decision': 'diamond', 'mxgraph.flowchart.terminator': 'stadium',
  'mxgraph.flowchart.start_1': 'circle', 'mxgraph.flowchart.start_2': 'circle', 'mxgraph.flowchart.on-page_reference': 'circle',
  'mxgraph.flowchart.database': 'cylinder', 'mxgraph.flowchart.direct_data': 'cylinder', 'mxgraph.flowchart.stored_data': 'cylinder',
  'mxgraph.flowchart.data': 'slanted', 'mxgraph.flowchart.preparation': 'hexagon', 'mxgraph.flowchart.predefined_process': 'subroutine',
  'mxgraph.flowchart.manual_operation': 'funnel', 'mxgraph.bpmn.task': 'round', 'mxgraph.bpmn.task2': 'round', 'mxgraph.bpmn.event': 'circle',
  'mxgraph.bpmn.gateway': 'diamond', 'mxgraph.bpmn.gateway2': 'diamond', 'mxgraph.bpmn.data': 'rect', 'mxgraph.bpmn.data2': 'rect',
  'mxgraph.basic.rect': 'rect', 'mxgraph.archimate3.application': 'rect', 'mxgraph.c4.person2': 'round', 'mxgraph.rounded': 'round',
  'mxgraph.arrows2.arrow': 'rect',
};

const PERIMETERS = {
  ellipseperimeter: 'ellipse', rhombusperimeter: 'diamond', hexagonperimeter: 'hexagon', hexagonperimeter2: 'hexagon',
  parallelogramperimeter: 'slanted', trapezoidperimeter: 'trapezoid', 'mxperimeter.ellipseperimeter': 'ellipse', 'mxperimeter.rhombusperimeter': 'diamond',
};

const CONTAINER_LIKE = new Set(['swimlane', 'table', 'group', 'container', 'umlFrame', 'folder', 'package']);

/**
 * @param {import('./cells.js').Cell} cell
 * @returns {{shape: string, exact: boolean}} exact is false if the drawing says more than the Mermaid shape
 */
export function mermaidShape(cell) {
  const { style, box } = cell;
  const name = cell.shape;
  const lower = name.toLowerCase();
  let shape = Object.hasOwn(SHAPES, name) ? SHAPES[name] : SHAPES[lower];
  let exact = Boolean(shape) || CONTAINER_LIKE.has(name);
  if (lower === 'ellipse') {
    shape = 'ellipse';
    exact = true;
  }
  if (!shape) shape = PERIMETERS[(style.perimeter ?? '').toLowerCase()] ?? 'rect';
  if (shape === 'ellipse') {
    const long = Math.max(box.width, box.height);
    shape = long && Math.min(box.width, box.height) / long < 0.8 ? 'stadium' : 'circle';
  }
  if (shape === 'rect' && style.rounded === '1') {
    const arc = style.absoluteArcSize === '1' ? 0 : parseFloat(style.arcSize ?? '');
    shape = arc >= 40 ? 'stadium' : 'round';
  }
  return { shape, exact };
}

/** The name of an icon that has no label of its own, such as "SQL Database". */
export function iconName(cell) {
  const { style } = cell;
  const image = style.image && !style.image.startsWith('data:') ? style.image : '';
  const stencil = [style.resIcon, style.prIcon, style.grIcon, cell.shape].find((name) => /^mxgraph\.(?!flowchart|bpmn|basic|arrows|shapes|general|mockup|bootstrap)/.test(name ?? ''));
  const source = image ? image.split(/[?#]/)[0].split('/').pop().replace(/\.\w+$/, '') : style.resIcon ?? style.prIcon ?? stencil?.split('.').pop();
  if (!source) return '';
  let name = source.split('.').pop();
  try {
    name = decodeURIComponent(name);
  } catch { /* keep the name as it is written */ }
  const words = name.replace(/[_\-+]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return /[a-z]{2}/i.test(words) ? words[0].toUpperCase() + words.slice(1) : '';
}

const PLAIN_ENDS = new Set(['none', 'baseDash', 'dash']);

/**
 * @param {string | undefined} name startArrow or endArrow in the style
 * @returns {{end: 'none' | 'arrow' | 'circle' | 'cross', exact: boolean}}
 */
export function mermaidEnd(name) {
  if (!name || PLAIN_ENDS.has(name)) return { end: 'none', exact: true };
  if (/^ER/.test(name)) return { end: 'none', exact: false };
  if (/^(oval|circle|circlePlus|halfCircle)$/.test(name)) return { end: 'circle', exact: name === 'oval' || name === 'circle' };
  if (name === 'cross') return { end: 'cross', exact: true };
  if (/^diamond/.test(name)) return { end: 'circle', exact: false };
  return { end: 'arrow', exact: true };
}

/** Only links to the web: a link inside the drawing has no meaning in Mermaid. */
export function webLink(link) {
  if (!/^https?:\/\//i.test(link ?? '')) return undefined;
  return link.trim().replace(/["\s;<>`\\]/g, (char) => encodeURIComponent(char));
}
