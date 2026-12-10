import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { project, unwrap, fitView, toScreen, landPath } from '../src/map.js';

const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

test('project puts the equator and Greenwich in the middle', () => {
  const [x, y] = project(0, 0);
  assert.ok(near(x, 0.5, 1e-9) && near(y, 0.5, 1e-9));
  const [, yn] = project(0, 60);
  assert.ok(yn < 0.5, 'north is up');
  assert.ok(Number.isFinite(project(0, 90)[1]), 'poles are clamped');
});

test('unwrap brings a longitude within 180 degrees of the reference', () => {
  assert.equal(unwrap(-149.57, 174.76), -149.57 + 360);
  assert.equal(unwrap(170, -170), 170 - 360);
  assert.equal(unwrap(10, 20), 10);
});

test('fitView with one point gives a finite regional view centred on it', () => {
  const v = fitView([{ lat: -33.87, lng: 151.21 }], 600, 300);
  assert.ok(Number.isFinite(v.scale) && v.scale > 0);
  const [x, y] = toScreen(v, 151.21, -33.87);
  assert.ok(near(x, 300) && near(y, 150));
});

test('fitView with identical points matches the one-point view', () => {
  const p = { lat: 38.72, lng: -9.14 };
  assert.deepEqual(fitView([p, p, p], 600, 300), fitView([p], 600, 300));
});

test('fitView keeps every point inside the padded box', () => {
  const pts = [{ lat: -33.87, lng: 151.21 }, { lat: -16.92, lng: 145.77 }, { lat: -42.88, lng: 147.33 }, { lat: -31.95, lng: 115.86 }];
  const v = fitView(pts, 600, 300, 32);
  for (const p of pts) {
    const [x, y] = toScreen(v, p.lng, p.lat);
    assert.ok(x >= 31 && x <= 569 && y >= 31 && y <= 269, `${p.lat},${p.lng} -> ${x},${y}`);
  }
});

test('antimeridian: Auckland to Tahiti fits the short way round', () => {
  const pts = [{ lat: -36.85, lng: 174.76 }, { lat: -17.53, lng: -149.57 }];
  const v = fitView(pts, 600, 300);
  const a = toScreen(v, 174.76, -36.85);
  const b = toScreen(v, -149.57, -17.53);
  assert.ok(b[0] > a[0], 'Tahiti is east of Auckland on screen');
  assert.ok(b[0] - a[0] < 600);
});

test('landPath draws an on-screen ring and skips one far away', () => {
  const v = fitView([{ lat: 0, lng: 0 }], 600, 300);
  const square = [-100, -100, 100, -100, 100, 100, -100, 100]; // lng/lat × 100: a 2° box round 0,0
  const farAway = [17000, 4000, 17100, 4000, 17100, 4100];
  const d = landPath(v, 600, 300, [square, farAway]);
  assert.equal((d.match(/M/g) || []).length, 1);
  assert.match(d, /Z$/);
});

test('world outline fits the size budget', () => {
  assert.ok(statSync(new URL('../src/world.js', import.meta.url)).size <= 150 * 1024);
});

// ---- Final review fixes: zoom floor, pan wrap ----
import { clampView, toScreenNear } from '../src/map.js';

test('clampView never zooms out past one world across the width', () => {
  const v = clampView({ scale: 50, tx: 0, ty: 0, refLng: 0 }, 600, 360);
  assert.ok(v.scale >= 600);
});

test('clampView keeps the centre within half a turn of home after a long pan', () => {
  const start = fitView([{ lat: 0, lng: 0 }], 600, 360);
  const world = { ...start, scale: 600, tx: 300 - 0.5 * 600 };
  const panned = clampView({ ...world, tx: world.tx + 1.5 * 600 }, 600, 360);
  const centreX = (300 - panned.tx) / panned.scale; // unit-space x at the screen centre
  assert.ok(Math.abs(centreX - 0.5) <= 0.5 + 1e-9, `centre ${centreX}`);
});

test('land still draws after panning a full world sideways', () => {
  const v = clampView({ scale: 600, tx: 300 - 0.5 * 600 + 1.2 * 600, ty: 0, refLng: 0 }, 600, 360);
  const square = [-1000, -1000, 1000, -1000, 1000, 1000, -1000, 1000];
  assert.ok(landPath(v, 600, 360, [square]).length > 0);
});

test('toScreenNear shows a pin on the copy of the world nearest the screen centre', () => {
  // A world-wide view panned so the centre sits at lng +170: a pin at -175 should appear just right of centre.
  const v = { scale: 600, tx: 300 - ((170 + 180) / 360) * 600, ty: 0, refLng: 0 };
  const [x] = toScreenNear(v, -175, 0, 600);
  assert.ok(x > 300 && x < 330, `x ${x}`);
});
