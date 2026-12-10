// Whoever proposes a trip controls it. New trips live under their proposer (plans/<uid>/trips/<id>),
// which the db rules let only that person (and the planner owner, for removal) write. Who's going
// is each person's own record (going/<uid>). Trips saved before this (trips/<id>) stay where they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFakeDb } from './fake-db.mjs';
import { createStore, DB_RULES } from '../src/store.js';
import { canEditTrip, canDeleteTrip } from '../src/ui/trip-logic.js';

const tick = () => new Promise((r) => setImmediate(r));
const draft = () => JSON.parse(readFileSync(new URL('./fixtures/guide-draft.json', import.meta.url), 'utf8'));

async function two() {
  const { db, ctl } = createFakeDb();
  const me = createStore(db, 'u1');
  const friend = createStore(db, 'u2');
  let state;
  const unsub = me.watchAll((s) => { state = s; });
  await tick();
  return { ctl, me, friend, get: () => state, unsub };
}

const trip = (over = {}) => ({ destId: 'melbourne', start: null, end: null, status: 'idea', travellers: ['u2'], tier: 'shoestring', tags: [], createdBy: 'u2', createdAt: '2026-12-01T00:00:00Z', ...over });

test('rules: trips are per proposer, going is per person, old trips are owner-only', () => {
  const rule = (p) => DB_RULES.find((r) => r.path === p);
  assert.deepEqual(rule('plans'), { path: 'plans', read: 'view', write: 'owner' });
  assert.deepEqual(rule('plans/{self}'), { path: 'plans/{self}', read: 'view', write: 'interact' });
  assert.deepEqual(rule('going'), { path: 'going', read: 'view', write: 'owner' });
  assert.deepEqual(rule('going/{self}'), { path: 'going/{self}', read: 'view', write: 'interact' });
  assert.deepEqual(rule('trips'), { path: 'trips', read: 'view', write: 'owner' });
});

test('addTrip saves under the proposer and shows them as its owner', async () => {
  const { ctl, me, get, unsub } = await two();
  const id = await me.addTrip({ destId: 'melbourne' });
  assert.deepEqual(ctl.writes.map((w) => w.path), [`plans/u1/trips/${id}`]);
  await tick();
  assert.equal(get().trips[id].owner, 'u1');
  assert.deepEqual(get().trips[id].travellers, ['u1']);
  unsub();
});

test("a member's trips appear once they join", async () => {
  const { ctl, get, unsub } = await two();
  ctl.remoteSet('plans/u2/trips/t2', trip());
  ctl.remoteSet('members/u2', { joinedAt: '2026-12-01T00:00:00Z' });
  await tick();
  assert.equal(get().trips.t2.destId, 'melbourne');
  assert.equal(get().trips.t2.owner, 'u2');
  assert.equal(get().loading, false);
  unsub();
});

test("I can't change, draft or adopt an alternative on someone else's trip", async () => {
  const { ctl, me, get, unsub } = await two();
  ctl.remoteSet('members/u2', {});
  ctl.remoteSet('plans/u2/trips/t2', trip());
  await tick();
  assert.ok(get().trips.t2);
  const before = ctl.writes.length;
  await assert.rejects(me.updateTrip('t2', { status: 'planned' }), { message: 'not-yours' });
  await assert.rejects(me.saveDraft('t2', { ...draft(), forDates: { start: '2027-03-20', end: '2027-03-22' } }), { message: 'not-yours' });
  assert.equal(ctl.writes.length, before);
  unsub();
});

test('the proposer can change their own trip', async () => {
  const { ctl, me, get, unsub } = await two();
  const id = await me.addTrip({ destId: 'melbourne' });
  await me.updateTrip(id, { status: 'planned' });
  assert.equal(ctl.writes.at(-1).path, `plans/u1/trips/${id}`);
  await tick();
  assert.equal(get().trips[id].status, 'planned');
  unsub();
});

test("who's going is my own record, never the trip", async () => {
  const { ctl, me, get, unsub } = await two();
  ctl.remoteSet('members/u2', {});
  ctl.remoteSet('plans/u2/trips/t2', trip());
  await tick();
  await me.vote('t2', 'up');
  assert.ok(ctl.writes.every((w) => !w.path.startsWith('plans/')));
  assert.deepEqual(ctl.docs.get('going/u1'), { t2: true });
  await tick();
  assert.deepEqual(get().trips.t2.travellers, ['u2', 'u1']);
  await me.setGoing('t2', false);
  await tick();
  assert.deepEqual(get().trips.t2.travellers, ['u2']);
  unsub();
});

test('a trip never ends up with nobody going', async () => {
  const { me, get, unsub } = await two();
  const id = await me.addTrip({ destId: 'melbourne' });
  await me.vote(id, 'down');
  await tick();
  assert.deepEqual(get().trips[id].travellers, ['u1']);
  unsub();
});

test('travellers are no longer edited on the trip', async () => {
  const { me, unsub } = await two();
  const id = await me.addTrip({ destId: 'melbourne' });
  await assert.rejects(me.updateTrip(id, { travellers: ['u1', 'u2'] }), TypeError);
  unsub();
});

test('a research request says whose trip it is', async () => {
  const { ctl, me, unsub } = await two();
  ctl.remoteSet('members/u2', {});
  ctl.remoteSet('plans/u2/trips/t2', trip());
  await tick();
  await me.requestResearch('t2');
  assert.equal(ctl.docs.get('research/t2').owner, 'u2');
  assert.equal(ctl.docs.get('research/t2').state, 'queued');
  unsub();
});

test('older trips stay in trips/ and are still read, voted on and requested', async () => {
  const { ctl, me, get, unsub } = await two();
  ctl.remoteSet('trips/old1', trip({ travellers: ['u2'], createdBy: 'u2' }));
  await tick();
  assert.equal(get().trips.old1.legacy, true);
  await me.vote('old1', 'up');
  await tick();
  assert.deepEqual(get().trips.old1.travellers, ['u2', 'u1']);
  await me.requestResearch('old1');
  assert.equal(ctl.docs.get('research/old1').owner, undefined);
  assert.ok(ctl.docs.has('trips/old1'));
  unsub();
});

test('deleteTrip removes the trip where it lives', async () => {
  const { ctl, me, get, unsub } = await two();
  const id = await me.addTrip({ destId: 'melbourne' });
  await me.deleteTrip(id);
  assert.deepEqual(ctl.writes.at(-1), { op: 'delete', path: `plans/u1/trips/${id}`, data: undefined });
  await tick();
  assert.equal(get().trips[id], undefined);
  unsub();
});

test('who may edit or remove a trip', () => {
  const mine = { owner: 'u1' };
  const theirs = { owner: 'u2' };
  const old = { legacy: true, createdBy: 'u1' };
  assert.equal(canEditTrip(mine, 'u1', false), true);
  assert.equal(canEditTrip(theirs, 'u1', false), false);
  assert.equal(canEditTrip(theirs, 'u1', true), false, 'the planner owner removes, never edits');
  assert.equal(canDeleteTrip(theirs, 'u1', true), true);
  assert.equal(canDeleteTrip(theirs, 'u1', false), false);
  assert.equal(canDeleteTrip(mine, 'u1', false), true);
  assert.equal(canEditTrip(old, 'u1', false), false, 'older trips are owner-only by the db rules');
  assert.equal(canEditTrip(old, 'u3', true), true);
  assert.equal(canEditTrip(mine, null, false), false);
});
