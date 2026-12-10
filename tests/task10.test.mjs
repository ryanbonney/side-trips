import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sortIdeas, groupTrips, myTripsFilter, placesInUse } from '../src/ui/trip-logic.js';
import { barsForWeek, kindOn, kindLabel } from '../src/ui/calendar.js';
import { detailsPatch, settingsChanges, HOME_CHANGE_WARNING } from '../src/ui/group.js';

const portland = { id: 'portland-ab12', name: 'Portland', region: 'Maine' };
const lookup = (id) => (id === portland.id ? portland : undefined);

test('sortIdeas and groupTrips resolve places through the given lookup', () => {
  const trips = { a: { destId: 'portland-ab12', status: 'idea' }, b: { destId: 'melbourne', status: 'idea' } };
  assert.deepEqual(sortIdeas(trips, {}, lookup).map((x) => [x.id, x.dest.name]), [['a', 'Portland']]);
  const g = groupTrips(trips, lookup);
  assert.equal(g[0].items.find((x) => x.id === 'a').dest.name, 'Portland');
  assert.equal(g[0].items.find((x) => x.id === 'b').dest, null);
  // Without a lookup the built-in list still applies (Sydney).
  assert.deepEqual(sortIdeas(trips, {}).map((x) => x.id), ['b']);
});

test('myTripsFilter keeps trips I am going on or suggested', () => {
  const trips = {
    a: { travellers: ['u1', 'u2'], createdBy: 'u2' },
    b: { travellers: ['u2'], createdBy: 'u1' },
    c: { travellers: ['u2'], createdBy: 'u2' },
    d: null,
  };
  assert.deepEqual(Object.keys(myTripsFilter(trips, 'u1')), ['a', 'b']);
  assert.deepEqual(myTripsFilter(trips, null), {});
  assert.deepEqual(myTripsFilter(undefined, 'u1'), {});
});

test('placesInUse counts trips and alternatives', () => {
  const trips = { t1: { destId: 'a' }, t2: { destId: 'b' }, t3: null };
  const alts = { u1: { t1: { destId: 'c' }, t2: { destId: null } }, u2: 'junk' };
  assert.deepEqual([...placesInUse(trips, alts)].sort(), ['a', 'b', 'c']);
  assert.equal(placesInUse(undefined, undefined).size, 0);
});

test('calendar bars read "<place> · <going>" through the lookup', () => {
  const week = ['2027-03-15', '2027-03-16', '2027-03-17', '2027-03-18', '2027-03-19', '2027-03-20', '2027-03-21'];
  const trips = {
    t1: { destId: 'portland-ab12', start: '2027-03-19', end: '2027-03-20', travellers: ['u1', 'u2', 'u3'] },
    t2: { destId: 'gone', start: '2027-03-16', end: '2027-03-16', travellers: [] },
  };
  const bars = barsForWeek(week, trips, lookup);
  assert.deepEqual(bars.map((b) => b.label), ['Trip · 0', 'Portland · 3']);
});

test('busy periods count like exams and are labelled Busy', () => {
  const periods = [{ name: 'Work trip', start: '2027-02-01', end: '2027-02-05', kind: 'busy' }, { name: 'T', start: '2027-01-01', end: '2027-06-01', kind: 'teaching' }];
  assert.equal(kindOn('2027-02-02', periods), 'busy');
  assert.equal(kindLabel('busy'), 'Busy');
  assert.equal(kindLabel('exams'), 'Exams');
  assert.equal(kindLabel('teaching'), 'Teaching');
});

test('detailsPatch sends only changed fields; blank clears; airport is checked', () => {
  const member = { displayName: 'Sam', homeCity: 'Boston', homeAirport: 'BOS' };
  assert.deepEqual(detailsPatch({ displayName: 'Sam', homeCity: 'Boston', homeAirport: 'bos' }, member), { patch: {}, problem: null });
  assert.deepEqual(detailsPatch({ displayName: ' Sammy ', homeCity: '', homeAirport: ' jfk' }, member),
    { patch: { displayName: 'Sammy', homeCity: '', homeAirport: 'JFK' }, problem: null });
  assert.deepEqual(detailsPatch({ displayName: 'Sam', homeCity: 'Boston', homeAirport: '' }, member), { patch: { homeAirport: '' }, problem: null });
  assert.match(detailsPatch({ displayName: 'Sam', homeCity: 'Boston', homeAirport: 'Boston' }, member).problem, /3-letter/);
  assert.match(detailsPatch({ displayName: 'x'.repeat(41), homeCity: '', homeAirport: '' }, {}).problem, /40/);
  assert.deepEqual(detailsPatch({ displayName: 'Al' }, undefined), { patch: { displayName: 'Al' }, problem: null });
});

const saved = {
  setupDone: true, plannerName: 'Weekend Escapes', ownerName: 'Maya', homeCity: 'Boston', homeAirport: 'BOS', currency: 'USD',
  start: '2027-01-01', end: '2027-06-30', defaultTier: 'shoestring', periods: [{ name: 'Spring break', start: '2027-03-13', end: '2027-03-21', kind: 'break' }],
};
const formOf = (s) => ({
  plannerName: s.plannerName, ownerName: s.ownerName, homeCity: s.homeCity, homeAirport: s.homeAirport || '', currency: s.currency,
  start: s.start, end: s.end, defaultTier: s.defaultTier, breaks: s.periods.map((p) => ({ ...p })),
});

test('settingsChanges: nothing changed means an empty patch and no warning', () => {
  assert.deepEqual(settingsChanges(formOf(saved), saved), { patch: {}, problems: [], homeChanged: false });
});

test('settingsChanges: start date, breaks added and removed, home change warns', () => {
  const f = formOf(saved);
  f.start = '2027-01-10';
  f.breaks = [{ name: 'Busy week', start: '2027-02-01', end: '2027-02-05', kind: 'busy' }];
  f.homeAirport = 'jfk';
  const r = settingsChanges(f, saved);
  assert.deepEqual(r.problems, []);
  assert.equal(r.homeChanged, true);
  assert.deepEqual(r.patch, {
    start: '2027-01-10', homeAirport: 'JFK', home: 'JFK',
    periods: [{ name: 'Busy week', start: '2027-02-01', end: '2027-02-05', kind: 'busy' }],
  });
  assert.equal(settingsChanges({ ...formOf(saved), currency: 'eur' }, saved).homeChanged, true);
  assert.equal(settingsChanges({ ...formOf(saved), homeCity: 'Cambridge' }, saved).homeChanged, true);
  assert.equal(settingsChanges({ ...formOf(saved), homeAirport: '' }, saved).patch.homeAirport, null);
  assert.equal(HOME_CHANGE_WARNING, 'Existing places and prices stay as they are until you edit them or suggest places again.');
});

test('settingsChanges lists problems in page order', () => {
  const f = { ...formOf(saved), plannerName: '', homeCity: '', homeAirport: 'BOSTON', currency: '12', end: '2026-12-01' };
  f.breaks = [{ name: '', start: '2027-02-05', end: '2027-02-01', kind: 'nap' }];
  const p = settingsChanges(f, saved).problems;
  assert.equal(p.length, 8);
  assert.match(p[0], /planner name/i);
  assert.match(p.at(-1), /kind/);
});

test('placesInUse ignores alternatives on trips that no longer exist', () => {
  const trips = { t1: { destId: 'a' } };
  const alts = { u1: { t1: { destId: 'c' }, gone: { destId: 'd' } } };
  assert.deepEqual([...placesInUse(trips, alts)].sort(), ['a', 'c']);
});

test('settingsChanges: a missing saved text field equals an empty one', () => {
  const { ownerName, ...noOwner } = saved;
  const f = { ...formOf(saved), ownerName: '' };
  assert.deepEqual(settingsChanges(f, noOwner).patch, {});
  assert.deepEqual(settingsChanges({ ...f, ownerName: 'Sam' }, noOwner).patch, { ownerName: 'Sam' });
});

import { originFor } from '../src/ui/trip-logic.js';

test('originFor: no airport still gives the planner home city (Rome2Rio needs it)', () => {
  assert.deepEqual(originFor(null, { travellers: [] }, {}, { homeCity: 'Boston' }), { airport: null, city: 'Boston' });
  assert.deepEqual(originFor('JFK', { travellers: ['u1'] }, { u1: { homeCity: 'New York', homeAirport: 'JFK' } }, { homeCity: 'Boston', homeAirport: 'BOS' }), { airport: 'JFK', city: 'New York' });
  assert.deepEqual(originFor(null, {}, {}, {}), { airport: null, city: '' });
});

test('settingsChanges: the research choice saves only when it changes', () => {
  assert.deepEqual(settingsChanges({ ...formOf(saved), researchEnabled: true }, saved).patch, { researchEnabled: true });
  assert.deepEqual(settingsChanges({ ...formOf(saved), researchEnabled: false }, { ...saved, researchEnabled: false }).patch, {});
  assert.deepEqual(settingsChanges({ ...formOf(saved), researchEnabled: false }, { ...saved, researchEnabled: true }).patch, { researchEnabled: false });
});

test('settingsChanges clears home coordinates only when the home city changes', () => {
  const withHome = { ...saved, homeLat: 42.36, homeLng: -71.06 };
  const moved = settingsChanges({ ...formOf(withHome), homeCity: 'Providence' }, withHome).patch;
  assert.equal(moved.homeLat, null); assert.equal(moved.homeLng, null);
  const renamed = settingsChanges({ ...formOf(withHome), plannerName: 'Trips' }, withHome).patch;
  assert.equal('homeLat' in renamed, false);
});
