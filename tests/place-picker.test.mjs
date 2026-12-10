import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normName, matchPlaces, exactPlace, pickerOptions, useLabel, resolvePick, previewText, PICKER_MAX,
} from '../src/ui/place-picker.js';
import { NO_ESTIMATE } from '../src/ui/trip-logic.js';

const P = (id, name, region) => ({ id, name, region, searchName: name });
const places = [
  P('portland-1', 'Portland', 'Maine'), P('cape-1', 'Cape Cod', 'Massachusetts'),
  P('mont-1', 'Montréal', 'Quebec'), P('port-2', 'Newport', 'Rhode Island'),
];

test('normName trims, lowercases and drops accents', () => {
  assert.equal(normName('  MontRÉAL '), 'montreal');
  assert.equal(normName(null), '');
});

test('matchPlaces: prefix matches before substring, region matches too, accents ignored', () => {
  assert.deepEqual(matchPlaces(places, 'port').map((p) => p.id), ['portland-1', 'port-2']);
  assert.deepEqual(matchPlaces(places, 'montreal').map((p) => p.id), ['mont-1']);
  assert.deepEqual(matchPlaces(places, 'quebec').map((p) => p.id), ['mont-1']);
  assert.deepEqual(matchPlaces(places, '  ').map((p) => p.id), places.map((p) => p.id));
  assert.deepEqual(matchPlaces(places, 'lisbon'), []);
  assert.deepEqual(matchPlaces(null, 'x'), []);
});

test('matchPlaces caps the list', () => {
  const many = Array.from({ length: 30 }, (_, i) => P(`p${i}`, `Place ${i}`, 'R'));
  assert.equal(matchPlaces(many, 'place').length, PICKER_MAX);
});

test('exactPlace matches the name (or "Name (Region)") ignoring case, spaces and accents', () => {
  assert.equal(exactPlace(places, ' portland ')?.id, 'portland-1');
  assert.equal(exactPlace(places, 'Montreal')?.id, 'mont-1');
  assert.equal(exactPlace(places, 'Cape Cod (Massachusetts)')?.id, 'cape-1');
  assert.equal(exactPlace(places, 'Port'), null);
  assert.equal(exactPlace(places, ''), null);
});

test('pickerOptions adds Use "<typed>" only when nothing matches exactly', () => {
  const opts = pickerOptions(places, ' Lisbon ');
  assert.deepEqual(opts, [{ kind: 'custom', name: 'Lisbon', label: 'Use "Lisbon"' }]);
  const port = pickerOptions(places, 'Port');
  assert.equal(port.at(-1).kind, 'custom');
  assert.equal(port.at(-1).label, 'Use "Port"');
  assert.equal(port.filter((o) => o.kind === 'place').length, 2);
  assert.ok(!pickerOptions(places, 'portland').some((o) => o.kind === 'custom'));
  assert.ok(!pickerOptions(places, '').some((o) => o.kind === 'custom'));
  // Too long for a place name: no Use option.
  assert.ok(!pickerOptions(places, 'x'.repeat(81)).some((o) => o.kind === 'custom'));
});

test('useLabel keeps typed text as is (it is only ever set as text)', () => {
  assert.equal(useLabel('<b>Rome</b>'), 'Use "<b>Rome</b>"');
});

test('resolvePick: a picked place, a typed exact name, a custom place, or a reason', () => {
  assert.deepEqual(resolvePick(places, { text: 'Portland', destId: 'portland-1' }), { destId: 'portland-1', place: null, dest: places[0] });
  assert.deepEqual(resolvePick(places, { text: 'cape cod', destId: '' }), { destId: 'cape-1', place: null, dest: places[1] });
  const lis = { name: 'Lisbon', region: '', searchName: 'Lisbon' };
  assert.deepEqual(resolvePick(places, { text: 'Lisbon', destId: 'custom', place: lis }), { destId: 'custom', place: lis, dest: lis });
  assert.ok(resolvePick(places, { text: 'Lisbon', destId: 'custom', place: lis, loading: true }).error);
  assert.match(resolvePick(places, { text: 'Lisbon', destId: '' }).error, /Use "Lisbon"/);
  assert.equal(resolvePick(places, { text: '', destId: '' }).empty, true);
  // Text edited after picking a custom city: the old pick no longer counts.
  assert.ok(resolvePick(places, { text: 'Lisbo', destId: 'custom', place: lis }).error);
});

test('previewText: airport, travel time and a rough range, or the no-estimate line', () => {
  const band = (n) => ({ transport: [n, n * 2], stayNight: [n, n * 2], food: [n, n * 2], activities: [n, n * 2], nightlife: [n, n * 2] });
  const full = { name: 'Lisbon', region: 'Lisbon District', searchName: 'Lisbon, Portugal', iata: 'LIS', travelMins: 900, minNights: 3, bands: { shoestring: band(10), mid: band(20), comfort: band(30) } };
  const t = previewText(full, 'USD');
  assert.match(t, /LIS/);
  assert.match(t, /15h/);
  assert.match(t, /3 nights/);
  assert.ok(!t.includes(NO_ESTIMATE));
  assert.equal(previewText({ name: 'Lisbon', region: '', searchName: 'Lisbon' }, 'USD'), NO_ESTIMATE);
});

test('destinationFromCustom: only a typed city with full estimates becomes a planner place', async () => {
  const { destinationFromCustom } = await import('../src/ui/trip-logic.js');
  const { validateDestination } = await import('../src/places.js');
  const band = (n) => ({ transport: [n, n * 2], stayNight: [n, n * 2], food: [n, n * 2], activities: [n, n * 2], nightlife: [n, n * 2] });
  const full = { name: 'Lisbon', region: 'Lisbon District', searchName: 'Lisbon, Portugal', iata: 'LIS', travelMins: 900, minNights: 3, bands: { shoestring: band(10), mid: band(20), comfort: band(30) } };
  const d = destinationFromCustom(full, 'USD');
  assert.ok(validateDestination(d).ok);
  assert.equal(d.ground, null);
  assert.equal(d.currency, 'USD');
  assert.deepEqual(d.tags, []);
  assert.equal(destinationFromCustom({ name: 'Lisbon', region: '', searchName: 'Lisbon' }, 'USD'), null);
  assert.equal(destinationFromCustom({ ...full, region: '' }, 'USD'), null);
  const { bands, ...noBands } = full;
  assert.equal(destinationFromCustom(noBands, 'USD'), null);
});

test('pickerOptions: no Use "<typed>" when the text names any known place, even one not offered', () => {
  const offered = places.filter((p) => p.id !== 'portland-1');
  assert.ok(pickerOptions(offered, 'Portland', places).every((o) => o.kind !== 'custom'));
  assert.ok(pickerOptions(offered, 'Lisbon', places).some((o) => o.kind === 'custom'));
});

test('sameAsTripPlace: the trip\'s own place, by planner name or typed-city name', async () => {
  const { sameAsTripPlace } = await import('../src/ui/place-picker.js');
  assert.equal(sameAsTripPlace({ destId: 'portland-1' }, ' portland ', places), true);
  assert.equal(sameAsTripPlace({ destId: 'portland-1' }, 'Newport', places), false);
  assert.equal(sameAsTripPlace({ destId: 'custom', place: { name: 'Lisbon', region: '', searchName: 'Lisbon' } }, 'LISBON', places), true);
  assert.equal(sameAsTripPlace({ destId: 'custom', place: { name: 'Lisbon', region: '', searchName: 'Lisbon' } }, 'Porto', places), false);
  assert.equal(sameAsTripPlace({ destId: 'portland-1' }, '', places), false);
});

test('pendingPlace: right after Add to places, the copied place stands in until placeById knows the new id', async () => {
  const { pendingPlace } = await import('../src/ui/trip-logic.js');
  const lis = { name: 'Lisbon', region: 'R', searchName: 'Lisbon' };
  const just = { tripId: 't1', newId: 'lisbon-ab12', place: lis };
  const none = () => undefined;
  assert.deepEqual(pendingPlace('t1', { destId: 'lisbon-ab12' }, just, none), { place: lis, keep: true });
  assert.deepEqual(pendingPlace('t1', { destId: 'lisbon-ab12' }, just, (x) => (x === 'lisbon-ab12' ? lis : undefined)), { place: null, keep: false });
  assert.deepEqual(pendingPlace('t2', { destId: 'lisbon-ab12' }, just, none), { place: null, keep: true });
  assert.deepEqual(pendingPlace('t1', { destId: 'custom' }, just, none), { place: null, keep: true });
  assert.deepEqual(pendingPlace('t1', { destId: 'x' }, null, none), { place: null, keep: false });
});

test('lookUpCity: a failed Claude call is not cached, so picking again asks again', async () => {
  const { lookUpCity } = await import('../src/ui/place-picker.js');
  let calls = 0;
  const sample = { json: async () => { calls += 1; if (calls === 1) throw new Error('down'); return { region: 'X' }; } };
  const a = await lookUpCity('Faro', { currency: 'USD' }, sample);
  assert.deepEqual(a, { name: 'Faro', region: '', searchName: 'Faro' });
  const b = await lookUpCity('Faro', { currency: 'USD' }, sample);
  assert.equal(calls, 2);
  assert.equal(b.region, 'X');
  await lookUpCity(' faro ', { currency: 'USD' }, sample);
  assert.equal(calls, 2, 'a good answer is cached');
});

import { withTimeout, lookUpCity } from '../src/ui/place-picker.js';
test('withTimeout falls back when the promise stays pending', async () => {
  assert.equal(await withTimeout(new Promise(() => {}), 10, 'fb'), 'fb');
  assert.equal(await withTimeout(Promise.resolve('ok'), 50, 'fb'), 'ok');
});
test('lookUpCity resolves name-only when Claude never answers', async () => {
  const sample = { json: () => new Promise(() => {}) };
  const p = await lookUpCity('Hangtown', { currency: 'AUD' }, sample, 10);
  assert.equal(p.name, 'Hangtown');
});

test('lookUpHome returns coordinates from Claude, or null when the answer is unusable', async () => {
  const { lookUpHome } = await import('../src/ui/place-picker.js');
  const { buildHomePrompt } = await import('../src/places.js');
  assert.match(buildHomePrompt('Lisbon', 'LIS'), /Lisbon/);
  assert.match(buildHomePrompt('Lisbon', 'LIS'), /"lat"/);
  assert.deepEqual(await lookUpHome('Lisbon', 'LIS', { json: async () => ({ lat: 38.72, lng: -9.14 }) }), { lat: 38.72, lng: -9.14 });
  assert.equal(await lookUpHome('Lisbon', null, { json: async () => ({ lat: 'x' }) }), null);
  assert.equal(await lookUpHome('Lisbon', null, { json: async () => { throw new Error('busy'); } }), null);
  assert.equal(await lookUpHome('Lisbon', null, { json: () => new Promise(() => {}) }, 20), null);
  assert.equal(await lookUpHome('Lisbon', null, null), null);
});

test('setup waits at most 8 s for the home position', async () => {
  const { HOME_LOOKUP_TIMEOUT_MS } = await import('../src/ui/place-picker.js');
  assert.ok(HOME_LOOKUP_TIMEOUT_MS <= 8000);
});
