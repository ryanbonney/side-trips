// Map maths for the destination map: Web Mercator in unit space, a view that fits a set of
// points (the short way round the antimeridian), and an SVG path for the land outline. Pure.
import { LAND } from './world.js';

const MAX_LAT = 85;
const MIN_SPAN = 2 / 360; // about 2° of longitude: one point or a tight cluster gets a regional view

/** Web Mercator in unit space: x 0–1 west to east (beyond for unwrapped longitudes), y 0–1 north to south. */
export function project(lng, lat) {
  const phi = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return [(lng + 180) / 360, 0.5 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / (2 * Math.PI)];
}

/** lng shifted by whole turns so it sits within 180° of refLng. */
export function unwrap(lng, refLng) {
  let x = lng;
  while (x - refLng > 180) x -= 360;
  while (x - refLng < -180) x += 360;
  return x;
}

/** A view { scale, tx, ty, refLng } that fits every point inside width × height less pad on each side. */
export function fitView(points, width, height, pad = 32, refLng = points[0].lng) {
  const xy = points.map((p) => project(unwrap(p.lng, refLng), p.lat));
  let x0 = Math.min(...xy.map((p) => p[0])); let x1 = Math.max(...xy.map((p) => p[0]));
  let y0 = Math.min(...xy.map((p) => p[1])); let y1 = Math.max(...xy.map((p) => p[1]));
  const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2;
  x0 = Math.min(x0, cx - MIN_SPAN / 2); x1 = Math.max(x1, cx + MIN_SPAN / 2);
  y0 = Math.min(y0, cy - MIN_SPAN / 2); y1 = Math.max(y1, cy + MIN_SPAN / 2);
  const scale = Math.min((width - 2 * pad) / (x1 - x0), (height - 2 * pad) / (y1 - y0));
  return { scale, tx: width / 2 - cx * scale, ty: height / 2 - cy * scale, refLng };
}

/**
 * A view the user can pan and zoom without losing the map: never zoomed out past one world across
 * the width (no blank sides), centre kept within half a turn of home and inside the map vertically.
 */
export function clampView(view, width, height) {
  const scale = Math.max(view.scale, width);
  const k = scale / view.scale;
  let tx = width / 2 - (width / 2 - view.tx) * k;
  let ty = height / 2 - (height / 2 - view.ty) * k;
  const refX = (view.refLng + 180) / 360;
  const cx = Math.max(refX - 0.5, Math.min(refX + 0.5, (width / 2 - tx) / scale));
  const cy = Math.max(0, Math.min(1, (height / 2 - ty) / scale));
  tx = width / 2 - cx * scale;
  ty = height / 2 - cy * scale;
  return { ...view, scale, tx, ty };
}

/** Screen pixels for a point, on whichever copy of the world is nearest the screen centre. */
export function toScreenNear(view, lng, lat, width) {
  let [x, y] = toScreen(view, lng, lat);
  const mid = width / 2;
  while (x - mid > view.scale / 2) x -= view.scale;
  while (mid - x > view.scale / 2) x += view.scale;
  return [x, y];
}

/** Screen pixels for a point in a view. */
export function toScreen(view, lng, lat) {
  const [x, y] = project(unwrap(lng, view.refLng), lat);
  return [x * view.scale + view.tx, y * view.scale + view.ty];
}

/**
 * SVG path data for land rings (flat [lng×100, lat×100, …] arrays) in a view. Each ring is drawn
 * at whichever whole-turn shifts put it on screen, so land wraps round the antimeridian.
 */
export function landPath(view, width, height, rings = LAND) {
  const out = [];
  const m = 8;
  for (const ring of rings) {
    if (ring.length < 6) continue;
    const pts = [];
    for (let i = 0; i < ring.length; i += 2) pts.push(project(ring[i] / 100, ring[i + 1] / 100));
    let bx0 = Infinity; let bx1 = -Infinity; let by0 = Infinity; let by1 = -Infinity;
    for (const [x, y] of pts) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
    const sy0 = by0 * view.scale + view.ty; const sy1 = by1 * view.scale + view.ty;
    if (sy1 < -m || sy0 > height + m) continue;
    // Draw every whole-turn copy of the ring that the view can reach (pan may cross the antimeridian).
    const x0 = Math.floor(-view.tx / view.scale) - 1;
    const x1 = Math.ceil((width - view.tx) / view.scale);
    for (let dx = x0; dx <= x1; dx += 1) {
      const sx0 = (bx0 + dx) * view.scale + view.tx; const sx1 = (bx1 + dx) * view.scale + view.tx;
      if (sx1 < -m || sx0 > width + m) continue;
      let d = ''; let last = '';
      for (const [x, y] of pts) {
        const p = `${((x + dx) * view.scale + view.tx).toFixed(1)} ${(y * view.scale + view.ty).toFixed(1)}`;
        if (p === last) continue;
        d += `${d ? 'L' : 'M'}${p}`;
        last = p;
      }
      out.push(`${d}Z`);
    }
  }
  return out.join('');
}
