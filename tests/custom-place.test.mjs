import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './fake-db.mjs';
import { createStore } from '../src/store.js';
import { byId } from '../src/destinations.js';
import { buildLinks } from '../src/links.js';
import { plannerConfig } from '../src/config.js';
import {
  validateCustomPlace, resolveTripPlace, buildCityPrompt, fromCityAnswer, validateDestination,
} from '../src/places.js';
import { budgetSummary, sortIdeas, groupTrips, altProposal, placesInUse } from '../src/ui/trip-logic.js';
import { barsForWeek } from '../src/ui/calendar.js';

const tick = () => new Promise((r) => setImmediate(r));
async function setup(uid = 'u1') {
  const { db, ctl } = createFakeDb();
  const store = createStore(db, uid);
  let state;
  const unsub = store.watchAll((s) => { state = s; });
  await tick();
  return { db, ctl, store, get: () => state, unsub };
}

const band = (n) => ({ transport: [n, n * 2], stayNight: [n, n * 2], food: [n, n * 2], activities: [n, n * 2], nightlife: [n, n * 2] });
const nameOnly = { name: 'Lisbon', region: '', searchName: 'Lisbon' };
const full = {
  name: 'Lisbon', region: 'Lisbon District', searchName: 'Lisbon, Portugal', iata: 'LIS', travelMins: 900, minNights: 3,
  bands: { shoestring: band(10), mid: band(20), comfort: band(30) },
};
const answer = (over = {}) => ({
  region: 'Lisbon District', searchName: 'Lisbon, Portugal', iata: 'LIS', ground: null, travelMins: 900, minNights: 3, tags: ['city', 'food'],
  shoestring: { transport: [800, 1400], stayNight: [30, 50], food: [20, 40], activities: [0, 30], nightlife: [0, 20] },
  mid: { stayNight: [100, 200] }, comfort: { stayNight: [200, 400] }, ...over,
});
const trip = (over = {}) => ({
  destId: 'melbourne', start: '2027-03-20', end: '2027-03-23', status: 'idea', travellers: ['u2'],
  tier: 'shoestring', tags: [], createdBy: 'u2', createdAt: '2026-11-01T00:00:00Z', ...over,
});

test('a custom place without bands validates; full one too', () => {
  assert.equal(validateCustomPlace(nameOnly).ok, true);
  assert.equal(validateCustomPlace(full).ok, true);
});

test('custom place rejects bad shapes', () => {
  assert.equal(validateCustomPlace({ name: 'x'.repeat(81), region: '', searchName: 'x' }).ok, false);
  assert.equal(validateCustomPlace({ name: 'x'.repeat(81) }).ok, false);
  assert.equal(validateCustomPlace(null).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, iata: 'lis' }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, iata: 'LIS', ground: 'car' }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, travelMins: 0 }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, minNights: 31 }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, bands: { shoestring: band(1) } }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, searchName: 'y'.repeat(121) }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, evil: '<script>' }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, name: ' Lisbon' }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, region: 'Lisbon ' }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, searchName: 'Lisbon ' }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, travelMins: 90.5 }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, travelMins: 90 }).ok, true);
});

test('resolveTripPlace returns the custom place, else looks up destId', () => {
  assert.deepEqual(resolveTripPlace({ destId: 'custom', place: nameOnly }, byId), nameOnly);
  assert.equal(resolveTripPlace({ destId: 'custom', place: { name: '' } }, byId), null);
  assert.equal(resolveTripPlace({ destId: 'melbourne' }, byId), byId('melbourne'));
  assert.equal(resolveTripPlace({ destId: 'nowhere' }, byId), null);
});

test('buildCityPrompt names the city, home, airport and currency and asks for ONE JSON object', () => {
  const cfg = plannerConfig({ setupDone: true, homeCity: 'Boston', homeAirport: 'BOS', currency: 'USD' });
  const p = buildCityPrompt('Lisbon', cfg);
  for (const s of ['"Lisbon"', 'Boston', 'BOS', 'USD', 'ONE JSON object']) assert.ok(p.includes(s), s);
});

test('fromCityAnswer: valid bands give a full place; junk gives name-only; hostile name gives null', () => {
  const f = fromCityAnswer(answer(), 'Lisbon', 'USD');
  assert.equal(f.name, 'Lisbon');
  assert.equal(f.iata, 'LIS');
  assert.equal(f.currency, 'USD');
  assert.ok(f.bands.mid);
  assert.equal(validateCustomPlace(f).ok, true);
  assert.equal(validateDestination(f).ok, true, 'full answers can later be added to places');
  assert.deepEqual(fromCityAnswer('junk', 'Lisbon', 'USD'), { name: 'Lisbon', region: '', searchName: 'Lisbon' });
  assert.deepEqual(fromCityAnswer({ shoestring: 'x' }, ' Lisbon ', 'USD'), { name: 'Lisbon', region: '', searchName: 'Lisbon' });
  assert.deepEqual(fromCityAnswer(answer({ mid: null }), 'Lisbon', 'USD'), { name: 'Lisbon', region: 'Lisbon District', searchName: 'Lisbon, Portugal' });
  assert.equal(fromCityAnswer(answer(), 'x'.repeat(5000), 'USD'), null);
  assert.equal(fromCityAnswer(answer({ name: 'x'.repeat(5000) }), 'Lisbon', 'USD').name, 'Lisbon');
});

test('budgetSummary with no bands gives the exact no-estimate text', () => {
  assert.deepEqual(budgetSummary({ dest: nameOnly, tier: 'mid', nights: 2, travellers: 3 }),
    { rows: [], total: 'No estimate yet — see the booking links', noEstimate: true });
  const b = budgetSummary({ dest: full, tier: 'mid', nights: 2, travellers: 3, currency: 'USD' });
  assert.equal(b.rows.length, 5);
});

test('buildLinks with a name-only custom place gives stays, activities and a Google Flights search only (no Skyscanner)', () => {
  const links = buildLinks({ dest: nameOnly, start: '2027-03-20', end: '2027-03-23', travellers: 2, origin: { airport: 'BOS', city: 'Boston' }, sydney: false });
  const cats = new Set(links.map((l) => l.category));
  assert.ok(cats.has('stays'));
  assert.ok(cats.has('activities'));
  assert.deepEqual(links.filter((l) => l.category === 'flights').map((l) => l.site), ['Google Flights']);
  for (const l of links) assert.match(l.url, /^https:\/\//);
});

test('store rejects destId custom without a valid place, stores a valid one', async () => {
  const s = await setup('u1');
  await assert.rejects(s.store.addTrip({ destId: 'custom' }), TypeError);
  await assert.rejects(s.store.addTrip({ destId: 'custom', place: { name: 'x'.repeat(81), region: '', searchName: 'x' } }), TypeError);
  await assert.rejects(s.store.addTrip({ destId: 'melbourne', place: nameOnly }), TypeError);
  const id = await s.store.addTrip({ destId: 'custom', place: nameOnly });
  assert.deepEqual(s.get().trips[id].place, nameOnly);
  s.unsub();
});

test('updateTrip: replacing the place drops old keys; place null removes it; leaving custom clears it', async () => {
  const s = await setup('u1');
  const id = await s.store.addTrip({ destId: 'custom', place: full });
  await s.store.updateTrip(id, { place: nameOnly });
  assert.deepEqual(s.get().trips[id].place, nameOnly);
  await assert.rejects(s.store.updateTrip(id, { place: { name: '' } }), TypeError);
  await assert.rejects(s.store.updateTrip(id, { place: null }), TypeError, 'custom trips need a place');
  await s.store.updateTrip(id, { destId: 'melbourne' });
  assert.equal(s.get().trips[id].destId, 'melbourne');
  assert.equal(s.get().trips[id].place == null, true);
  const id2 = await s.store.addTrip({ destId: 'custom', place: full });
  await s.store.updateTrip(id2, { destId: 'lisbon-ab12', place: null });
  assert.equal(s.get().trips[id2].place == null, true);
  assert.equal(s.get().trips[id2].status, 'idea');
  await assert.rejects(s.store.updateTrip(id2, { place: nameOnly }), TypeError, 'place only on custom trips');
  s.unsub();
});

test('suggestAlt stores a custom place and useAlt copies it', async () => {
  const s = await setup('u2');
  s.ctl.remoteSet('trips/t1', trip());
  await assert.rejects(s.store.suggestAlt('t1', { destId: 'custom' }), TypeError);
  await s.store.suggestAlt('t1', { destId: 'custom', place: nameOnly });
  assert.deepEqual(s.get().alts.u2.t1.place, nameOnly);
  await s.store.useAlt('t1', 'u2', () => false);
  assert.equal(s.get().trips.t1.destId, 'custom');
  assert.deepEqual(s.get().trips.t1.place, nameOnly);
  // Back to a listed place: the custom place goes.
  await s.store.suggestAlt('t1', { destId: 'bali' });
  assert.equal(s.get().alts.u2.t1.place == null, true);
  await s.store.useAlt('t1', 'u2', (id) => id === 'bali');
  assert.equal(s.get().trips.t1.destId, 'bali');
  assert.equal(s.get().trips.t1.place == null, true);
  s.unsub();
});

test('sortIdeas and groupTrips include custom trips; calendar shows the custom name', () => {
  const trips = { a: trip({ destId: 'custom', place: nameOnly }), b: trip(), c: trip({ destId: 'custom', place: { name: '' } }) };
  const ideas = sortIdeas(trips, {}, byId);
  assert.deepEqual(ideas.map((x) => x.id).sort(), ['a', 'b']);
  assert.equal(ideas.find((x) => x.id === 'a').dest.name, 'Lisbon');
  assert.equal(sortIdeas(trips, {}).length, 2, 'default resolver still works');
  assert.equal(sortIdeas(trips, {}, byId, (t) => (t.destId === 'melbourne' ? byId('melbourne') : null)).length, 1);
  const g = groupTrips(trips, byId);
  assert.equal(g[0].items.find((x) => x.id === 'a').dest.name, 'Lisbon');
  const week = ['2027-03-15', '2027-03-16', '2027-03-17', '2027-03-18', '2027-03-19', '2027-03-20', '2027-03-21'];
  assert.ok(barsForWeek(week, { a: trips.a }, byId)[0].label.startsWith('Lisbon'));
});

test('altProposal names a custom alt place; placesInUse ignores custom', () => {
  assert.equal(altProposal({ destId: 'custom', place: nameOnly }, null), 'Lisbon');
  assert.equal(altProposal({ destId: 'custom', place: { name: 'x'.repeat(81) } }, null), 'a place that isn’t on the list');
  const used = placesInUse({ a: trip({ destId: 'custom', place: nameOnly }), b: trip() }, { u1: { a: { destId: 'custom', place: nameOnly } } });
  assert.deepEqual([...used], ['melbourne']);
});

test('altPlaceUsable accepts a valid custom alt place', async () => {
  const { altPlaceUsable } = await import('../src/ui/trip-logic.js');
  assert.equal(altPlaceUsable({ destId: 'custom', place: nameOnly }, []), true);
  assert.equal(altPlaceUsable({ destId: 'custom', place: {} }, []), false);
});

test('removing a place writes only place: null, never the whole trip', async () => {
  const s = await setup('u1');
  const id = await s.store.addTrip({ destId: 'custom', place: full });
  s.ctl.writes.length = 0;
  await s.store.updateTrip(id, { destId: 'melbourne' });
  assert.deepEqual(s.ctl.writes, [{ op: 'update', path: `plans/u1/trips/${id}`, data: { destId: 'melbourne', place: null } }]);
  const id2 = await s.store.addTrip({ destId: 'custom', place: full });
  s.ctl.writes.length = 0;
  await s.store.updateTrip(id2, { destId: 'lisbon-ab12', place: null });
  assert.deepEqual(s.ctl.writes, [{ op: 'update', path: `plans/u1/trips/${id2}`, data: { destId: 'lisbon-ab12', place: null } }]);
  s.ctl.writes.length = 0;
  await s.store.updateTrip(id2, { place: null });
  assert.deepEqual(s.ctl.writes, [], 'already gone: no write');
  assert.equal(s.ctl.writes.some((w) => w.op === 'set'), false);
  s.unsub();
});

test('useAlt to a listed place clears the custom place with an update only', async () => {
  const s = await setup('u2');
  s.ctl.remoteSet('trips/t1', trip({ destId: 'custom', place: nameOnly }));
  await s.store.suggestAlt('t1', { destId: 'bali' });
  s.ctl.writes.length = 0;
  await s.store.useAlt('t1', 'u2', (id) => id === 'bali');
  assert.deepEqual(s.ctl.writes, [{ op: 'update', path: 'trips/t1', data: { destId: 'bali', place: null } }]);
  assert.equal(s.get().trips.t1.place, null);
  s.unsub();
});

test('an ordinary update on a trip with no place field never writes place', async () => {
  const s = await setup('u1');
  const id = await s.store.addTrip({ destId: 'melbourne' });
  assert.equal('place' in s.get().trips[id], false);
  s.ctl.writes.length = 0;
  await s.store.updateTrip(id, { status: 'planned' });
  assert.deepEqual(s.ctl.writes, [{ op: 'update', path: `plans/u1/trips/${id}`, data: { status: 'planned' } }]);
  s.ctl.remoteSet('trips/t9', trip());
  s.ctl.writes.length = 0;
  await s.store.updateTrip('t9', { status: 'planned' });
  assert.deepEqual(s.ctl.writes, [{ op: 'update', path: 'trips/t9', data: { status: 'planned' } }]);
  s.unsub();
});

test('fromCityAnswer trims spaced input and always returns a valid place', () => {
  const junkSpaced = { region: '  Lisbon District  ', searchName: '  Lisbon, Portugal  ' };
  const a = fromCityAnswer(junkSpaced, '  Lisbon  ', 'USD');
  assert.deepEqual(a, { name: 'Lisbon', region: 'Lisbon District', searchName: 'Lisbon, Portugal' });
  assert.equal(validateCustomPlace(a).ok, true);
  const f = fromCityAnswer(answer({ region: '  Lisbon District  ', searchName: '  Lisbon, Portugal  ' }), '  Lisbon  ', 'USD');
  assert.equal(f.name, 'Lisbon');
  assert.equal(f.region, 'Lisbon District');
  assert.equal(f.searchName, 'Lisbon, Portugal');
  assert.ok(f.bands);
  assert.equal(validateCustomPlace(f).ok, true);
  for (const obj of [null, 'junk', { region: '   ', searchName: '   ' }, { region: 5, searchName: ['x'] }, answer({ travelMins: 'abc' })]) {
    const r = fromCityAnswer(obj, '  Lisbon  ', 'USD');
    assert.equal(validateCustomPlace(r).ok, true, JSON.stringify(obj));
  }
});

test('a typed city keeps good coordinates and drops bad ones', () => {
  const good = fromCityAnswer(answer({ lat: 38.72, lng: -9.14 }), 'Lisbon', 'AUD');
  assert.equal(good.lat, 38.72); assert.equal(good.lng, -9.14);
  assert.equal(validateCustomPlace(good).ok, true);
  const bad = fromCityAnswer(answer({ lat: 'x', lng: -9.14 }), 'Lisbon', 'AUD');
  assert.ok(bad); assert.equal('lat' in bad, false);
  assert.equal(validateCustomPlace({ ...nameOnly, lat: 38.72 }).ok, false);
  assert.equal(validateCustomPlace({ ...nameOnly, lat: 38.72, lng: -9.14 }).ok, true);
});
