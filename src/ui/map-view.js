// The destination map on Find: the built-in land outline (world.js) drawn as SVG, home as a dark
// pin and each place with coordinates as a blue pin. Drag to pan; pinch, ctrl+wheel or the +/- buttons
// to zoom; Fit goes back to the starting view. Pins are HTML buttons placed over the SVG so their labels
// stay readable at any width. Nothing here is fetched: the outline ships in the page.
import { el, svg } from './dom.js';
import { fitView, toScreen, landPath } from '../map.js';
import { cleanCoords } from '../places.js';

const W = 600;
const H = 320;
const MAX_SCALE = 2e6;

// Pan/zoom survive re-renders while the same set of points is shown.
const kept = { key: '', view: null };

/** Rough label width in viewBox units, for hiding labels that would overlap. */
const labelW = (name) => Math.min(150, 18 + name.length * 6.6);

/**
 * mapView({ home, places, selectedId, onPick, pinPhoto }) -> HTMLElement, or null when nothing has coordinates.
 * places: destinations; those without valid lat/lng get no pin. onPick(id) when a place pin is tapped.
 * pinPhoto(place) -> optional element shown as a small circle in the pin.
 */
export function mapView({ home, places, selectedId, onPick, pinPhoto }) {
  const homeAt = cleanCoords(home);
  const pins = (places || []).map((p) => ({ p, at: cleanCoords(p) })).filter((x) => x.at);
  const points = [...(homeAt ? [homeAt] : []), ...pins.map((x) => x.at)];
  if (!points.length) return null;

  const fit = () => fitView(points, W, H, 36, (homeAt || points[0]).lng);
  const key = points.map((q) => `${q.lat},${q.lng}`).join(';');
  if (kept.key !== key) { kept.key = key; kept.view = fit(); }
  let view = kept.view;

  const land = svg('path', { class: 'land', d: '' });
  const box = el('div', { class: 'map-box', role: 'group', 'aria-label': 'Map of places' },
    svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true', focusable: 'false' }, land));

  const pinEls = [];
  if (homeAt) pinEls.push({ at: homeAt, node: el('span', { class: 'pin home', 'aria-label': 'Home' }, el('span', { class: 'pin-label' }, 'Home')), name: 'Home' });
  for (const { p, at } of pins) {
    const on = p.id === selectedId;
    const photo = typeof pinPhoto === 'function' ? pinPhoto(p) : null;
    const node = el('button', {
      type: 'button', class: on ? 'pin on' : 'pin', 'aria-pressed': on ? 'true' : 'false',
      'aria-label': `${p.name} on the map`, onclick: () => onPick?.(p.id),
    }, photo, el('span', { class: 'pin-label' }, p.name));
    pinEls.push({ at, node, name: p.name, on });
  }
  for (const x of pinEls) box.append(x.node);

  const draw = () => {
    land.setAttribute('d', landPath(view, W, H));
    // Selected pin and home first, so they keep their labels when pins crowd.
    const order = [...pinEls].sort((a, b) => (b.on ? 2 : b.name === 'Home' ? 1 : 0) - (a.on ? 2 : a.name === 'Home' ? 1 : 0));
    const placed = [];
    for (const x of order) {
      const [px, py] = toScreen(view, x.at.lng, x.at.lat);
      const vis = px > -20 && px < W + 20 && py > -10 && py < H + 30;
      x.node.hidden = !vis;
      if (!vis) continue;
      x.node.style.left = `${(px / W) * 100}%`;
      x.node.style.top = `${(py / H) * 100}%`;
      const w = labelW(x.name);
      const clash = placed.some((b) => Math.abs(b.x - px) < (b.w + w) / 2 && Math.abs(b.y - py) < 20);
      x.node.classList.toggle('dot', clash);
      if (!clash) placed.push({ x: px, y: py, w });
    }
  };

  // Zoom about a point in viewBox units.
  const zoomAt = (k, cx = W / 2, cy = H / 2) => {
    const s = Math.max(50, Math.min(MAX_SCALE, view.scale * k));
    const r = s / view.scale;
    view = { ...view, scale: s, tx: cx - (cx - view.tx) * r, ty: cy - (cy - view.ty) * r };
    kept.view = view; draw();
  };
  const unit = () => W / (box.clientWidth || W); // viewBox units per CSS pixel (svg is W wide at 100%)

  const ptrs = new Map();
  let pinchD = 0;
  box.addEventListener('pointerdown', (e) => {
    if (e.target.closest?.('button')) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    box.setPointerCapture?.(e.pointerId);
  });
  box.addEventListener('pointermove', (e) => {
    const prev = ptrs.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    ptrs.set(e.pointerId, cur);
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchD) {
        const r = box.getBoundingClientRect();
        zoomAt(d / pinchD, (((a.x + b.x) / 2) - r.left) * unit(), (((a.y + b.y) / 2) - r.top) * unit());
      }
      pinchD = d;
      return;
    }
    const u = unit();
    view = { ...view, tx: view.tx + (cur.x - prev.x) * u, ty: view.ty + (cur.y - prev.y) * u };
    kept.view = view; draw();
  });
  const up = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinchD = 0; };
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  box.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return; // plain wheel scrolls the page; trackpad pinch arrives as ctrl+wheel
    e.preventDefault();
    const r = box.getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY / 200), (e.clientX - r.left) * unit(), (e.clientY - r.top) * unit());
  }, { passive: false });

  const controls = el('div', { class: 'map-controls' },
    el('button', { type: 'button', 'aria-label': 'Zoom in', onclick: () => zoomAt(1.6) }, '+'),
    el('button', { type: 'button', 'aria-label': 'Zoom out', onclick: () => zoomAt(1 / 1.6) }, '−'),
    el('button', { type: 'button', class: 'fit', onclick: () => { view = fit(); kept.view = view; draw(); } }, 'Fit'));
  box.append(controls);

  draw();
  const missing = (places || []).length - pins.length;
  return el('section', { class: 'map-card', 'aria-label': 'Map' }, box,
    missing > 0 ? el('p', { class: 'muted small map-note' }, `${missing} place${missing === 1 ? '' : 's'} without a map position ${missing === 1 ? 'isn’t' : 'aren’t'} shown.`) : null);
}
