export const center = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
export const area = (box) => Math.max(0, box.width) * Math.max(0, box.height);

/** How far a point is from a rectangle; 0 inside it. */
export function distanceToBox(point, box) {
  const dx = Math.max(box.x - point.x, 0, point.x - box.x - box.width);
  const dy = Math.max(box.y - point.y, 0, point.y - box.y - box.height);
  return Math.hypot(dx, dy);
}

/** How far a point is from the outline of a rectangle, inside or outside. */
export function distanceToBorder(point, box) {
  const outside = distanceToBox(point, box);
  if (outside) return outside;
  return Math.min(point.x - box.x, box.x + box.width - point.x, point.y - box.y, box.y + box.height - point.y);
}

export function contains(outer, inner, slack = 1) {
  return inner.x >= outer.x - slack && inner.y >= outer.y - slack
    && inner.x + inner.width <= outer.x + outer.width + slack
    && inner.y + inner.height <= outer.y + outer.height + slack;
}

/** Empty space between two boxes, sideways and up or down. Negative if they overlap. */
export function gaps(a, b) {
  return {
    x: Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width),
    y: Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height),
  };
}

/** The shortest distance from a line through several points to a box. */
export function distanceToPath(points, box) {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const steps = Math.max(1, Math.min(200, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4)));
    for (let step = 0; step <= steps; step++) {
      const t = step / steps;
      best = Math.min(best, distanceToBox({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, box));
      if (!best) return 0;
    }
  }
  return best;
}
