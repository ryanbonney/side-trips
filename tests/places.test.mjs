import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './fake-db.mjs';
import { createStore, DB_RULES } from '../src/store.js';
import { DESTINATIONS } from '../src/destinations.js';
import { plannerConfig } from '../src/config.js';
import {
  TAGS, validateDestination, placesFor, placeLookup, makeDestId, fromSuggestion, PLACES_SCHEMA_TEXT, buildPlacesPrompt,
} from '../src/places.js';

const sydney = plannerConfig({ home: 'SYD' });
const boston = plannerConfig({ setupDone: true, homeCity: 'Boston', homeAirport: 'BOS', currency: 'USD' });

const band = (n) => ({ transport: [n, n * 2], stayNight: [n, n * 2], food: [n, n * 2], activities: [n, n * 2], nightlife: [n, n * 2] });
const doc = (over = {}) => ({
  name: 'Provincetown', region: 'MA', iata: null, ground: 'bus', travelMins: 150, minNights: 1, tags: ['beach'],
  searchName: 'Provincetown, Massachusetts', bands: { shoestring: band(10), mid: band(20), comfort: band(30) }, ...over,
});
const sugg = (over = {}) => ({
  name: 'Newport', region: 'RI', searchName: 'Newport, Rhode Island', iata: null, ground: 'car', travelMins: 100, minNights: 1, tags: ['beach', 'food'],
  shoestring: { transport: [10, 20], stayNight: [30, 50], food: [20, 40], activities: [0, 30], nightlife: [0, 20] },
  mid: { stayNight: [100, 200] }, comfort: { stayNight: [200, 400] }, ...over,
});

test('built-in Sydney list passes through when there are no docs', () => {
  assert.equal(placesFor(sydney, {}).length, DESTINATIONS.length);
  assert.deepEqual([...placesFor(sydney, undefined)], DESTINATIONS);
  assert.equal(placesFor(sydney, {}).invalidCount, 0);
});

test('non-Sydney with no docs is empty', () => {
  assert.equal(placesFor(boston, {}).length, 0);
});

test('hidden excluded from placesFor but found by placeLookup; id is doc id', () => {
  const docs = { a1: doc(), h1: doc({ name: 'Hidden', hidden: true }) };
  const list = placesFor(boston, docs);
  assert.deepEqual(list.map((d) => d.id), ['a1']);
  assert.equal(placeLookup(list)('h1'), undefined);
  const look = placeLookup(list, docs);
  assert.equal(look('h1').name, 'Hidden');
  assert.equal(look('a1').id, 'a1');
});

test('invalid doc skipped and counted', () => {
  const list = placesFor(boston, { ok: doc(), bad: doc({ iata: 'xx' }) });
  assert.deepEqual(list.map((d) => d.id), ['ok']);
  assert.equal(list.invalidCount, 1);
  assert.equal(Object.keys(list).includes('invalidCount'), false);
});

test('validateDestination rules', () => {
  assert.equal(validateDestination(doc()).ok, true);
  assert.equal(validateDestination(doc({ iata: 'BOS', ground: null })).ok, true);
  for (const bad of [
    { name: 'x'.repeat(81) }, { region: 'x'.repeat(81) }, { iata: 'bos' }, { ground: 'boat' }, { ground: null }, { iata: 'BOS' },
    { travelMins: 0 }, { travelMins: 2001 }, { minNights: 31 }, { minNights: 1.5 }, { tags: ['nope'] },
    { searchName: 'x'.repeat(121) }, { currency: 'usd' }, { bands: { shoestring: band(1), mid: band(1) } },
    { bands: { shoestring: band(1), mid: band(1), comfort: { ...band(1), food: [5, 2] } } },
    { bands: { shoestring: band(1), mid: band(1), comfort: { ...band(1), food: [0, 100001] } } },
  ]) assert.equal(validateDestination(doc(bad)).ok, false, JSON.stringify(bad).slice(0, 60));
  assert.equal(validateDestination(doc({ currency: 'USD', hidden: true })).ok, true);
  assert.equal(validateDestination(null).ok, false);
});

test('TAGS canonical list lives in places and is re-exported from trip-logic', async () => {
  const tl = await import('../src/ui/trip-logic.js');
  assert.equal(tl.TAGS, TAGS);
});

test('fromSuggestion rejects a 5,000-char name', () => {
  assert.equal(fromSuggestion(sugg({ name: 'x'.repeat(5000) }), 'USD'), null);
  assert.equal(fromSuggestion(null, 'USD'), null);
});

test('fromSuggestion derives tiers', () => {
  const d = fromSuggestion(sugg(), 'USD');
  assert.equal(d.currency, 'USD');
  assert.deepEqual(d.bands.shoestring.food, [20, 40]);
  assert.deepEqual(d.bands.mid.food, [Math.round(20 * 1.7), Math.round(40 * 1.7)]);
  assert.deepEqual(d.bands.mid.stayNight, [100, 200]);
  assert.deepEqual(d.bands.comfort.nightlife, [Math.round(0 * 2.2), Math.round(20 * 2.2)]);
  assert.deepEqual(d.bands.mid.transport, [10, 20], 'ground-only transport is the same in every tier');
  assert.equal(validateDestination(d).ok, true);
  const fl = fromSuggestion(sugg({ iata: 'BOS', ground: null }), 'USD');
  assert.deepEqual(fl.bands.mid.transport, [Math.round(10 * 1.15), Math.round(20 * 1.15)]);
});

test('makeDestId', () => {
  assert.equal(makeDestId('Boston → NYC!', 'k3f9'), 'boston-nyc-k3f9');
  assert.ok(makeDestId('a'.repeat(100), 'k3f9').length <= 45);
});

test('buildPlacesPrompt', () => {
  const p = buildPlacesPrompt(boston);
  for (const s of ['Boston', 'BOS', 'USD', PLACES_SCHEMA_TEXT]) assert.ok(p.includes(s), s);
});

test('DB_RULES includes destinations (owner write)', () => {
  assert.ok(DB_RULES.some((r) => r.path === 'destinations' && r.read === 'view' && r.write === 'owner'));
});

test('store destination writes validate then write', async () => {
  const { db, ctl } = createFakeDb();
  let n = 0;
  const store = createStore(db, 'u1', { rand: () => `r${++n}aa` });
  await assert.rejects(store.addDestination(doc({ iata: 'xx' })), TypeError);
  assert.equal(ctl.writes.length, 0);
  const id = await store.addDestination(doc({ name: 'Cape Cod' }));
  assert.equal(id, 'cape-cod-r1aa');
  assert.equal((await db.doc(`destinations/${id}`).get()).data().name, 'Cape Cod');
  await store.updateDestination(id, { minNights: 2 });
  assert.equal((await db.doc(`destinations/${id}`).get()).data().minNights, 2);
  await assert.rejects(store.updateDestination(id, { minNights: 99 }), TypeError);
  await assert.rejects(store.updateDestination('nope', { minNights: 2 }), Error);
  await store.hideDestination(id);
  assert.equal((await db.doc(`destinations/${id}`).get()).data().hidden, true);
  await store.deleteDestination(id);
  assert.equal((await db.doc(`destinations/${id}`).get()).exists, false);
});

test('addTrip accepts any non-empty destId string up to 80', async () => {
  const { db } = createFakeDb();
  const store = createStore(db, 'u1');
  await store.addTrip({ destId: 'cape-cod-r1aa' });
  await assert.rejects(store.addTrip({ destId: '' }), TypeError);
  await assert.rejects(store.addTrip({ destId: 'x'.repeat(81) }), TypeError);
});

test('country is optional string up to 80', () => {
  assert.equal(validateDestination(doc({ country: 'US' })).ok, true);
  assert.equal(validateDestination(doc({ country: 'x'.repeat(81) })).ok, false);
  assert.equal(validateDestination(doc({ country: { a: 1 } })).ok, false);
});

test('tags must be unique and at most the tag list length', () => {
  assert.equal(validateDestination(doc({ tags: ['beach', 'beach'] })).ok, false);
  assert.equal(validateDestination(doc({ tags: [...TAGS] })).ok, true);
});

test('Sydney planners merge built-ins with valid non-hidden docs', () => {
  const docs = { a1: doc(), h1: doc({ hidden: true }), bad: doc({ iata: 'xx' }) };
  const list = placesFor(sydney, docs);
  assert.equal(list.length, DESTINATIONS.length + 1);
  assert.equal(list.at(-1).id, 'a1');
  assert.equal(list.invalidCount, 1);
});

test('placeLookup: built-ins do not resolve for non-Sydney config; null entries skipped', () => {
  assert.equal(placeLookup([], {}, boston)('melbourne'), undefined);
  assert.equal(placeLookup([], {}, sydney)('melbourne').name, 'Melbourne');
  assert.equal(placeLookup([], {})('melbourne').name, 'Melbourne');
  assert.doesNotThrow(() => placeLookup([null, undefined], { x: null }));
});

test('store rejects bad ids and oversize country', async () => {
  const { db } = createFakeDb();
  const store = createStore(db, 'u1', { rand: () => 'abcd' });
  await assert.rejects(store.addDestination(doc({ country: 'x'.repeat(500) })), TypeError);
  for (const bad of ['', 'A/b', 'x'.repeat(81), 'a b']) {
    await assert.rejects(store.updateDestination(bad, { minNights: 1 }), TypeError);
    await assert.rejects(store.hideDestination(bad), TypeError);
    await assert.rejects(store.deleteDestination(bad), TypeError);
  }
});

// ---- Optional map coordinates ----
import { cleanCoords } from '../src/places.js';

test('cleanCoords keeps in-range number pairs only', () => {
  assert.deepEqual(cleanCoords({ lat: -33.7, lng: 150.3 }), { lat: -33.7, lng: 150.3 });
  assert.equal(cleanCoords({ lat: '-33.7', lng: 150.3 }), null);
  assert.equal(cleanCoords({ lat: 151, lng: -33 }), null);
  assert.equal(cleanCoords({ lat: 10 }), null);
  assert.equal(cleanCoords({ lat: NaN, lng: 0 }), null);
  assert.equal(cleanCoords(null), null);
});

test('a suggestion with bad coords still becomes a place, just without coords', () => {
  const bad = fromSuggestion(sugg({ lat: '41.49', lng: -71.31 }), 'USD');
  assert.ok(bad); assert.equal(bad.lat, undefined); assert.equal(bad.lng, undefined);
  const outOfRange = fromSuggestion(sugg({ lat: -71.31, lng: 191.49 }), 'USD');
  assert.ok(outOfRange); assert.equal('lat' in outOfRange, false);
  const good = fromSuggestion(sugg({ lat: 41.49, lng: -71.31 }), 'USD');
  assert.equal(good.lat, 41.49); assert.equal(good.lng, -71.31);
});

test('validateDestination refuses one-sided or out-of-range coords', () => {
  assert.equal(validateDestination(doc({ lat: 10 })).ok, false);
  assert.equal(validateDestination(doc({ lat: 100, lng: 0 })).ok, false);
  assert.equal(validateDestination(doc({ lat: 41.5, lng: -70 })).ok, true);
});

test('the places prompt asks for coordinates', () => {
  assert.match(PLACES_SCHEMA_TEXT, /"lat"/);
  assert.match(PLACES_SCHEMA_TEXT, /"lng"/);
});

test('store keeps coordinates on a saved destination', async () => {
  const { db } = createFakeDb();
  const store = createStore(db, 'u1', { rand: () => 'abcd' });
  const id = await store.addDestination(doc({ lat: 42.05, lng: -70.19 }));
  const saved = (await db.doc(`destinations/${id}`).get()).data();
  assert.equal(saved.lat, 42.05); assert.equal(saved.lng, -70.19);
});
