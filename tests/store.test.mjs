import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFakeDb } from './fake-db.mjs';
import { createStore, DB_RULES, freeCountByDate, DEFAULT_SETTINGS } from '../src/store.js';
import { UNSW_2027, DEFAULT_RANGE } from '../src/dates.js';

const load = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8'));
const tick = () => new Promise((r) => setImmediate(r));

function setup(uid = 'u1') {
  const { db, ctl } = createFakeDb();
  const store = createStore(db, uid);
  return { db, ctl, store };
}

async function watching(store) {
  let state;
  const unsub = store.watchAll((s) => { state = s; });
  await tick();
  return { get: () => state, unsub };
}

test('DB_RULES is the exact rules array', () => {
  assert.deepEqual(DB_RULES, [
    { path: 'settings', read: 'view', write: 'admin' },
    { path: 'members', read: 'view', write: 'owner' }, { path: 'members/{self}', read: 'view', write: 'interact' },
    { path: 'availability', read: 'view', write: 'owner' }, { path: 'availability/{self}', read: 'view', write: 'interact' },
    { path: 'votes', read: 'view', write: 'owner' }, { path: 'votes/{self}', read: 'view', write: 'interact' },
    { path: 'trips', read: 'view', write: 'owner' },
    { path: 'plans', read: 'view', write: 'owner' }, { path: 'plans/{self}', read: 'view', write: 'interact' },
    { path: 'going', read: 'view', write: 'owner' }, { path: 'going/{self}', read: 'view', write: 'interact' },
    { path: 'research', read: 'view', write: 'interact' },
    { path: 'guides', read: 'view', write: 'owner' },
    { path: 'destinations', read: 'view', write: 'owner' },
    { path: 'alts', read: 'view', write: 'owner' }, { path: 'alts/{self}', read: 'view', write: 'interact' },
    { path: 'backs', read: 'view', write: 'owner' }, { path: 'backs/{self}', read: 'view', write: 'interact' },
    { path: 'schedules', read: 'view', write: 'owner' }, { path: 'schedules/{self}', read: 'view', write: 'interact' },
  ]);
});

test('default settings come from code constants', () => {
  assert.deepEqual(DEFAULT_SETTINGS, {
    start: DEFAULT_RANGE.start, end: DEFAULT_RANGE.end, periods: UNSW_2027, defaultTier: 'shoestring', home: 'SYD',
  });
});

test('createStore(null, null) is read-only, rejects writes, delivers defaults once', async () => {
  const store = createStore(null, null);
  assert.equal(store.readOnly, true);
  const calls = [
    () => store.joinGroup(), () => store.setDay('2027-03-24', 'free'), () => store.vote('t1', 'up'),
    () => store.addTrip({ destId: 'melbourne' }), () => store.updateTrip('t1', { status: 'planned' }),
    () => store.saveDraft('t1', load('guide-draft')), () => store.requestResearch('t1'),
    () => store.updateSettings({ home: 'SYD' }), () => store.deleteTrip('t1'),
    () => store.setSchedule({ classes: [], source: 'manual' }), () => store.removeSchedule(),
  ];
  for (const c of calls) await assert.rejects(c(), { message: 'read-only' });
  const seen = [];
  const unsub = store.watchAll((s) => seen.push(s));
  await tick();
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].settings, DEFAULT_SETTINGS);
  for (const k of ['members', 'availability', 'votes', 'trips', 'research', 'guides', 'destinations', 'alts', 'backs', 'schedules']) assert.deepEqual(seen[0][k], {});
  unsub();
});

test('a db with no user id is read-only too', async () => {
  const { db } = createFakeDb();
  const store = createStore(db, null);
  assert.equal(store.readOnly, true);
  await assert.rejects(store.vote('t1', 'up'), { message: 'read-only' });
});

test('watchAll subscribes once per collection and shares subscriptions', async () => {
  const { ctl, store } = setup();
  const a = store.watchAll(() => {});
  const b = store.watchAll(() => {});
  await tick();
  assert.deepEqual([...ctl.subscriptions].sort(),
    ['alts', 'availability', 'backs', 'destinations', 'going', 'guides', 'members', 'plans/u1/trips', 'research', 'schedules', 'settings', 'trips', 'votes']);
  a();
  assert.equal(ctl.listenerCount(), 13);
  b();
  assert.equal(ctl.listenerCount(), 0);
});

test('watchAll maps collections into state and never writes', async () => {
  const { ctl, store } = setup();
  ctl.remoteSet('settings/main', { ...DEFAULT_SETTINGS, home: 'SYD', start: '2027-02-01' });
  ctl.remoteSet('trips/t9', { destId: 'melbourne', status: 'idea' });
  ctl.remoteSet('guides/t9', { kind: 'researched' });
  ctl.remoteSet('votes/u2', { t9: 'up' });
  const w = await watching(store);
  const s = w.get();
  assert.equal(s.settings.start, '2027-02-01');
  assert.equal(s.trips.t9.destId, 'melbourne');
  assert.equal(s.guides.t9.kind, 'researched');
  assert.deepEqual(s.votes.u2, { t9: 'up' });
  assert.equal(s.loading, false);
  assert.equal(s.couldntLoad, false);
  ctl.remoteSet('votes/u3', { t9: 'down' });
  assert.equal(w.get().votes.u3.t9, 'down');
  assert.equal(ctl.writes.length, 0, 'watching never writes');
  w.unsub();
});

test('10 s load timer falls back to defaults with a couldnt-load flag', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { ctl, store } = setup();
    ctl.silent = true;
    const seen = [];
    const unsub = store.watchAll((s) => seen.push(s));
    await tick();
    assert.equal(seen.at(-1).loading, true);
    mock.timers.tick(9999);
    assert.equal(seen.at(-1).couldntLoad, false);
    mock.timers.tick(1);
    assert.equal(seen.at(-1).loading, false);
    assert.equal(seen.at(-1).couldntLoad, true);
    assert.deepEqual(seen.at(-1).settings, DEFAULT_SETTINGS);
    ctl.flush();
    assert.equal(seen.at(-1).couldntLoad, false);
    unsub();
  } finally { mock.timers.reset(); }
});

test('timer is cleared once data arrives', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { store } = setup();
    const seen = [];
    const unsub = store.watchAll((s) => seen.push(s));
    await tick();
    const n = seen.length;
    mock.timers.tick(20000);
    assert.equal(seen.length, n, 'no emission after timer would have fired');
    assert.equal(seen.at(-1).couldntLoad, false);
    unsub();
  } finally { mock.timers.reset(); }
});

test('an onSnapshot error ends loading with the couldnt-load flag', async () => {
  const { ctl, store } = setup();
  ctl.failCollection.set('trips', 'revoked');
  const w = await watching(store);
  assert.equal(w.get().loading, false);
  assert.equal(w.get().couldntLoad, true);
  w.unsub();
});

test('fromCache snapshots do not end loading', async () => {
  const { ctl, store } = setup();
  ctl.fromCache = true;
  const w = await watching(store);
  assert.equal(w.get().loading, true);
  ctl.fromCache = false;
  ctl.flush();
  assert.equal(w.get().loading, false);
  w.unsub();
});

test('vote writes only my own records (votes, and going for up/down); null removes my vote', async () => {
  const { ctl, store } = setup('u1');
  ctl.remoteSet('votes/u2', { t1: 'down' });
  const w = await watching(store);
  await store.vote('t1', 'up');
  await store.vote('t2', 'alt');
  assert.deepEqual(ctl.writes.map((x) => x.path), ['votes/u1', 'going/u1', 'votes/u1']);
  assert.deepEqual(w.get().votes.u1, { t1: 'up', t2: 'alt' });
  await store.vote('t1', null);
  assert.deepEqual(w.get().votes.u1, { t2: 'alt' });
  assert.deepEqual(w.get().votes.u2, { t1: 'down' });
  assert.ok(ctl.writes.every((x) => x.path === 'votes/u1' || x.path === 'going/u1'));
  await assert.rejects(store.vote('t1', 'maybe'), TypeError);
  w.unsub();
});

test('vote and setDay skip unchanged writes', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  await store.vote('t1', 'up');
  await store.vote('t1', 'up');
  await store.vote('t9', null);
  await store.setDay('2027-03-24', 'busy');
  await store.setDay('2027-03-24', 'busy');
  assert.equal(ctl.writes.length, 3, 'one vote, its going record, one day');
  w.unsub();
});

test('writes to one doc run one at a time and none are lost', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  await Promise.all([store.vote('a', 'up'), store.vote('b', 'down'), store.vote('c', 'alt')]);
  assert.deepEqual(ctl.docs.get('votes/u1'), { a: 'up', b: 'down', c: 'alt' });
  w.unsub();
});

test('vote works without watchAll (reads my doc first)', async () => {
  const { ctl, store } = setup('u1');
  ctl.remoteSet('votes/u1', { t0: 'down' });
  await store.vote('t1', 'up');
  assert.deepEqual(ctl.docs.get('votes/u1'), { t0: 'down', t1: 'up' });
});

test('setDay writes only availability/<self>', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  await store.setDay('2027-03-24', 'busy');
  await store.setDay('2027-03-25', 'free');
  assert.ok(ctl.writes.every((x) => x.path === 'availability/u1'));
  assert.deepEqual(w.get().availability.u1, { overrides: { '2027-03-24': 'busy', '2027-03-25': 'free' } });
  await assert.rejects(store.setDay('2027-03-24', 'maybe'), TypeError);
  await assert.rejects(store.setDay('24/03/2027', 'free'), TypeError);
  w.unsub();
});

test('joinGroup writes members/<self> once', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  await store.joinGroup();
  await store.joinGroup();
  assert.deepEqual(ctl.writes.map((x) => x.path), ['members/u1']);
  assert.match(w.get().members.u1.joinedAt, /^\d{4}-\d{2}-\d{2}T/);
  w.unsub();
});

test('joinGroup accepts profile fields; rejoin updates only given fields and keeps joinedAt', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  await store.joinGroup({ displayName: ' Maya ', homeAirport: 'jfk', homeCity: 'New York' });
  const joined = w.get().members.u1;
  assert.equal(joined.displayName, 'Maya');
  assert.equal(joined.homeAirport, 'JFK');
  await store.joinGroup({ homeAirport: 'BOS' });
  await store.joinGroup();
  const m = w.get().members.u1;
  assert.equal(m.joinedAt, joined.joinedAt);
  assert.equal(m.homeAirport, 'BOS');
  assert.equal(m.displayName, 'Maya');
  assert.ok(ctl.writes.every((x) => x.path === 'members/u1'));
  w.unsub();
});

test('updateMe trims names, writes own doc only, validates before writing', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  await store.joinGroup();
  const before = ctl.writes.length;
  await store.updateMe({ displayName: '  Maya  ' });
  assert.equal(w.get().members.u1.displayName, 'Maya');
  assert.ok(ctl.writes.every((x) => x.path === 'members/u1'));
  await assert.rejects(store.updateMe({ displayName: 'x'.repeat(41) }), TypeError);
  await assert.rejects(store.updateMe({ homeAirport: 'Boston' }), TypeError);
  await assert.rejects(store.updateMe({ homeCity: 'y'.repeat(81) }), TypeError);
  await assert.rejects(store.updateMe({ displayName: 'Ok', bogus: 1 }), TypeError);
  assert.equal(w.get().members.u1.displayName, 'Maya');
  await store.updateMe({ homeAirport: 'bos', homeCity: 'Boston' });
  assert.equal(w.get().members.u1.homeAirport, 'BOS');
  await store.updateMe({ homeAirport: '', displayName: '' });
  assert.ok(!('homeAirport' in w.get().members.u1));
  assert.ok(!('displayName' in w.get().members.u1));
  assert.equal(w.get().members.u1.homeCity, 'Boston');
  assert.ok(ctl.writes.length > before);
  w.unsub();
});

test('addTrip creates an idea trip with defaults', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  const id = await store.addTrip({ destId: 'melbourne', start: '2027-03-20', end: '2027-03-23', tags: ['food'] });
  assert.equal(typeof id, 'string');
  const t = w.get().trips[id];
  assert.equal(t.destId, 'melbourne');
  assert.equal(t.start, '2027-03-20');
  assert.equal(t.end, '2027-03-23');
  assert.equal(t.status, 'idea');
  assert.deepEqual(t.travellers, ['u1']);
  assert.equal(t.tier, 'shoestring');
  assert.deepEqual(t.tags, ['food']);
  assert.equal(t.createdBy, 'u1');
  assert.match(t.createdAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(t.draft, undefined);
  assert.deepEqual(ctl.writes.map((x) => x.path), [`plans/u1/trips/${id}`]);
  const id2 = await store.addTrip({ destId: 'melbourne' });
  assert.equal(w.get().trips[id2].start, null);
  assert.equal(w.get().trips[id2].end, null);
  w.unsub();
});

test('addTrip uses the settings default tier', async () => {
  const { ctl, store } = setup('u1');
  ctl.remoteSet('settings/main', { ...DEFAULT_SETTINGS, defaultTier: 'mid' });
  const w = await watching(store);
  const id = await store.addTrip({ destId: 'melbourne' });
  assert.equal(w.get().trips[id].tier, 'mid');
  w.unsub();
});

test('addTrip validates its input', async () => {
  const { store } = setup('u1');
  await assert.rejects(store.addTrip({ destId: 'melbourne', start: '2027-03-23', end: '2027-03-20' }), RangeError);
  await assert.rejects(store.addTrip({ destId: '' }), TypeError);
  await assert.rejects(store.addTrip({ destId: 'melbourne', start: '2027-03-23' }), TypeError);
});

test('updateTrip allows only the editable keys', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  const id = await store.addTrip({ destId: 'melbourne' });
  await assert.rejects(store.updateTrip(id, { draft: { kind: 'draft' } }), TypeError);
  await assert.rejects(store.updateTrip(id, { createdBy: 'u2' }), TypeError);
  await assert.rejects(store.updateTrip(id, { status: 'cancelled' }), TypeError);
  await assert.rejects(store.updateTrip(id, { tier: 'luxury' }), TypeError);
  await assert.rejects(store.updateTrip(id, { start: '2027-03-23', end: '2027-03-20' }), RangeError);
  await assert.rejects(store.updateTrip('nope', { status: 'planned' }), Error);
  const before = ctl.writes.length;
  await assert.rejects(store.updateTrip(id, { travellers: ['u1', 'u2'] }), TypeError);
  await store.updateTrip(id, { status: 'planned', start: '2027-03-20', end: '2027-03-22', tier: 'mid', tags: ['beach'], destId: 'melbourne' });
  const t = w.get().trips[id];
  assert.equal(t.status, 'planned');
  assert.deepEqual(t.travellers, ['u1']);
  assert.equal(t.createdBy, 'u1');
  assert.equal(ctl.writes.length, before + 1);
  await store.updateTrip(id, { status: 'planned' });
  assert.equal(ctl.writes.length, before + 1, 'no write when nothing changed');
  w.unsub();
});

test('saveDraft stores a valid draft on the trip only', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  const id = await store.addTrip({ destId: 'melbourne', start: '2027-03-20', end: '2027-03-23' });
  const draft = load('guide-draft');
  await store.saveDraft(id, draft);
  assert.deepEqual(w.get().trips[id].draft, draft);
  assert.equal(w.get().trips[id].status, 'idea');
  await assert.rejects(store.saveDraft(id, load('guide-researched')), TypeError);
  await assert.rejects(store.saveDraft(id, { kind: 'draft' }), TypeError);
  assert.ok(ctl.writes.every((x) => x.path.startsWith('plans/u1/trips/')));
  w.unsub();
});

test('requestResearch: already-open while queued/researching, queued again after done/failed', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  const id = await store.addTrip({ destId: 'melbourne' });
  assert.equal(await store.requestResearch(id), 'queued');
  assert.equal(w.get().research[id].state, 'queued');
  assert.equal(await store.requestResearch(id), 'already-open');
  ctl.remoteSet(`research/${id}`, { state: 'researching' });
  assert.equal(await store.requestResearch(id), 'already-open');
  ctl.remoteSet(`research/${id}`, { state: 'done' });
  assert.equal(await store.requestResearch(id), 'queued');
  ctl.remoteSet(`research/${id}`, { state: 'failed', reason: 'x' });
  assert.equal(await store.requestResearch(id), 'queued');
  assert.equal(w.get().research[id].reason, undefined);
  assert.ok(ctl.writes.every((x) => !x.path.startsWith('guides')));
  w.unsub();
});

test('updateSettings merges allowed keys into settings/main', async () => {
  const { ctl, store } = setup('u1');
  await assert.rejects(store.updateSettings({ start: '2027-02-01' }), { message: 'settings-missing' });
  ctl.remoteSet('settings/main', { ...DEFAULT_SETTINGS });
  const w = await watching(store);
  await store.updateSettings({ start: '2027-02-01' });
  assert.equal(w.get().settings.start, '2027-02-01');
  assert.deepEqual(ctl.writes.map((x) => x.path), ['settings/main']);
  await assert.rejects(store.updateSettings({ owner: 'me' }), TypeError);
  await assert.rejects(store.updateSettings({ end: '2027-01-01' }), RangeError);
  await assert.rejects(store.updateSettings({ defaultTier: 'luxury' }), TypeError);
  w.unsub();
});

test('freeCountByDate: 3 members, one busy override on 2027-03-24 counts 2', () => {
  const state = {
    settings: DEFAULT_SETTINGS,
    members: { a: {}, b: {}, c: {} },
    availability: { b: { overrides: { '2027-03-24': 'busy' } }, c: { overrides: { '2027-03-02': 'free' } } },
  };
  const counts = freeCountByDate(state, UNSW_2027, ['a', 'b', 'c']);
  assert.equal(counts['2027-03-24'], 2);
  assert.equal(counts['2027-03-25'], 3);
  assert.equal(counts['2027-03-02'], 1, 'weekday in term: only the free override');
  assert.equal(Object.keys(counts).length, 151);
  assert.equal(freeCountByDate(state, UNSW_2027)['2027-03-24'], 2, 'defaults to every member');
});

test('src/store.js never writes guides/', () => {
  const src = readFileSync(new URL('../src/store.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /['"`]guides\//);
  assert.doesNotMatch(src, /doc\(\s*['"`]guides/);
});

test('no store method writes under guides/', async () => {
  const { ctl, store } = setup('u1');
  ctl.remoteSet('settings/main', { ...DEFAULT_SETTINGS });
  const w = await watching(store);
  const id = await store.addTrip({ destId: 'melbourne', start: '2027-03-20', end: '2027-03-23' });
  await store.joinGroup();
  await store.setDay('2027-03-24', 'busy');
  await store.vote(id, 'up');
  await store.updateTrip(id, { status: 'planned' });
  await store.saveDraft(id, load('guide-draft'));
  await store.requestResearch(id);
  await store.updateSettings({ home: 'SYD', end: '2027-05-30' });
  assert.ok(ctl.writes.length >= 8);
  assert.ok(ctl.writes.every((x) => !x.path.startsWith('guides')));
  w.unsub();
});

test('writes are not based on a fromCache snapshot', async () => {
  const { ctl, store } = setup('u1');
  ctl.remoteSet('votes/u1', { t0: 'down' });
  ctl.fromCache = true;
  const w = await watching(store);
  assert.equal(w.get().loading, true);
  ctl.hiddenSet('votes/u1', { t0: 'down', t5: 'up' }); // voted on another device, not yet delivered
  await store.vote('t1', 'up');
  assert.deepEqual(ctl.docs.get('votes/u1'), { t0: 'down', t5: 'up', t1: 'up' });
  ctl.hiddenSet('availability/u1', { overrides: { '2027-03-25': 'busy' } });
  await store.setDay('2027-03-24', 'busy');
  assert.deepEqual(ctl.docs.get('availability/u1').overrides, { '2027-03-24': 'busy', '2027-03-25': 'busy' });
  w.unsub();
});

test('writes are not based on a dead listener snapshot', async () => {
  const { ctl, store } = setup('u1');
  ctl.remoteSet('votes/u1', { t0: 'down' });
  const w = await watching(store);
  ctl.killCollection('votes', 'unavailable');
  assert.equal(w.get().couldntLoad, true);
  ctl.hiddenSet('votes/u1', { t0: 'down', t5: 'up' });
  await store.vote('t1', 'up');
  assert.deepEqual(ctl.docs.get('votes/u1'), { t0: 'down', t5: 'up', t1: 'up' });
  w.unsub();
});

test('saveDraft touches only draft and leaves no stale draft keys', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  const id = await store.addTrip({ destId: 'melbourne', start: '2027-03-20', end: '2027-03-23' });
  const draft = load('guide-draft');
  // A teammate's edit that this page has not received yet.
  ctl.hiddenSet(`plans/u1/trips/${id}`, { ...ctl.docs.get(`plans/u1/trips/${id}`), status: 'planned', travellers: ['u1', 'u2'], tier: 'mid',
    draft: { ...draft, stale: { a: 1 } } });
  const before = ctl.writes.length;
  await store.saveDraft(id, draft);
  const t = ctl.docs.get(`plans/u1/trips/${id}`);
  assert.equal(t.status, 'planned');
  assert.deepEqual(t.travellers, ['u1', 'u2']);
  assert.equal(t.tier, 'mid');
  assert.deepEqual(t.draft, draft, 'no stale nested keys');
  const mine = ctl.writes.slice(before);
  assert.ok(mine.every((x) => x.op === 'update' && Object.keys(x.data).join() === 'draft'));
  w.unsub();
});

test('tags must be a real array', async () => {
  const { store } = setup('u1');
  await assert.rejects(store.addTrip({ destId: 'melbourne', tags: 'food' }), TypeError);
  const id = await store.addTrip({ destId: 'melbourne' });
  await assert.rejects(store.updateTrip(id, { tags: 'food' }), TypeError);
});

test('freeCountByDate accepts a members Record', () => {
  const state = {
    settings: DEFAULT_SETTINGS,
    members: { a: {}, b: {}, c: {} },
    availability: { b: { overrides: { '2027-03-24': 'busy' } } },
  };
  assert.equal(freeCountByDate(state, UNSW_2027, state.members)['2027-03-24'], 2);
  assert.equal(freeCountByDate(state, UNSW_2027, { a: {} })['2027-03-24'], 1);
});

test('one throwing listener does not block the others', async () => {
  const { ctl, store } = setup('u1');
  const errs = [];
  const orig = console.error;
  const origReport = globalThis.reportError;
  globalThis.reportError = (e) => errs.push(e);
  console.error = (e) => errs.push(e);
  try {
    let got;
    const a = store.watchAll(() => { throw new Error('boom'); });
    const b = store.watchAll((s) => { got = s; });
    await tick();
    ctl.remoteSet('trips/t1', { destId: 'melbourne' });
    assert.equal(got.trips.t1.destId, 'melbourne');
    assert.ok(errs.length > 0);
    a(); b();
  } finally { console.error = orig; globalThis.reportError = origReport; }
});

test('deleteTrip deletes only the trip itself', async () => {
  const { ctl, store } = setup('u1');
  const w = await watching(store);
  const id = await store.addTrip({ destId: 'melbourne' });
  await store.deleteTrip(id);
  assert.equal(w.get().trips[id], undefined);
  assert.deepEqual(ctl.writes.map((x) => [x.op, x.path]), [['set', `plans/u1/trips/${id}`], ['delete', `plans/u1/trips/${id}`]]);
  await assert.rejects(store.deleteTrip(''), TypeError);
  w.unsub();
});

test('completeSetup sets the settings doc when absent, validating fields', async () => {
  const { ctl, store } = setup();
  const good = { plannerName: " Maya's Side Trips ", ownerName: 'Maya', homeCity: 'Boston', homeAirport: 'bos', currency: 'usd', researchEnabled: false };
  await assert.rejects(store.completeSetup({ ...good, homeAirport: 'Boston' }), TypeError);
  await assert.rejects(store.completeSetup({ ...good, currency: 'usd1' }), TypeError);
  await assert.rejects(store.completeSetup({ ...good, plannerName: 'x'.repeat(41) }), TypeError);
  await assert.rejects(store.completeSetup({ ...good, researchEnabled: 'yes' }), TypeError);
  assert.equal(ctl.writes.length, 0);
  await store.completeSetup(good);
  assert.equal(ctl.writes.length, 1);
  assert.equal(ctl.writes[0].op, 'set');
  assert.equal(ctl.writes[0].path, 'settings/main');
  assert.equal(ctl.writes[0].data.setupDone, true);
  assert.equal(ctl.writes[0].data.plannerName, "Maya's Side Trips");
  assert.equal(ctl.writes[0].data.homeAirport, 'BOS');
  assert.equal(ctl.writes[0].data.currency, 'USD');
});

test('completeSetup updates an existing settings doc', async () => {
  const { db, ctl, store } = setup();
  await db.doc('settings/main').set({ start: '2027-01-01', end: '2027-05-31', periods: [], defaultTier: 'shoestring', home: 'BOS' });
  ctl.writes.length = 0;
  await store.completeSetup({ plannerName: 'P', ownerName: 'M', homeCity: 'Boston', homeAirport: null, currency: 'USD', researchEnabled: false });
  assert.equal(ctl.writes.at(-1).op, 'update');
  assert.equal(ctl.writes.at(-1).data.setupDone, true);
});

test('completeSetup without an airport leaves updateSettings working', async () => {
  const { ctl, store } = setup();
  await store.completeSetup({ plannerName: 'P', ownerName: 'M', homeCity: 'Boston', homeAirport: null, currency: 'USD', researchEnabled: false });
  assert.equal(ctl.writes.at(-1).data.home, '');
  await store.updateSettings({ defaultTier: 'mid' });
  assert.equal(ctl.writes.at(-1).op, 'update');
});

test('completeSetup on an existing doc refreshes home', async () => {
  const { db, ctl, store } = setup();
  await db.doc('settings/main').set({ start: '2027-01-01', end: '2027-05-31', periods: [], defaultTier: 'shoestring', home: 'SYD' });
  await store.completeSetup({ plannerName: 'P', ownerName: 'M', homeCity: 'Boston', homeAirport: 'bos', currency: 'USD', researchEnabled: false });
  assert.equal(ctl.writes.at(-1).data.home, 'BOS');
});

test('settingsStatus: unknown until settings confirm, then found or absent', async () => {
  let s0;
  createStore(null, null).watchAll((s) => { s0 = s; });
  assert.equal(s0.settingsStatus, 'unknown');

  const a = setup();
  a.ctl.fromCache = true;
  const wa = await watching(a.store);
  assert.equal(wa.get().settingsStatus, 'unknown');
  a.ctl.flush();
  assert.equal(wa.get().settingsStatus, 'absent');
  wa.unsub();

  const b = setup();
  b.ctl.hiddenSet('settings/main', { home: 'SYD' });
  const wb = await watching(b.store);
  assert.equal(wb.get().settingsStatus, 'found');
  wb.unsub();

  const c = setup();
  c.ctl.failCollection.set('settings', 'revoked');
  const wc = await watching(c.store);
  assert.equal(wc.get().settingsStatus, 'unknown');
  wc.unsub();
});

test('completeSetup writes start, end and periods in the same single write', async () => {
  const { ctl, store } = setup();
  const periods = [{ name: 'Spring break', start: '2027-03-13', end: '2027-03-21', kind: 'break' }];
  await store.completeSetup({ plannerName: 'P', ownerName: 'M', homeCity: 'Boston', homeAirport: 'BOS', currency: 'USD', researchEnabled: false,
    start: '2027-01-10', end: '2027-05-20', periods });
  assert.equal(ctl.writes.length, 1);
  assert.equal(ctl.writes[0].op, 'set');
  assert.equal(ctl.writes[0].data.start, '2027-01-10');
  assert.equal(ctl.writes[0].data.end, '2027-05-20');
  assert.deepEqual(ctl.writes[0].data.periods, periods);
  assert.equal(ctl.writes[0].data.setupDone, true);
});

test('completeSetup on an existing doc includes given dates in its one update', async () => {
  const { db, ctl, store } = setup();
  await db.doc('settings/main').set({ start: '2027-01-01', end: '2027-05-31', periods: [], defaultTier: 'shoestring', home: 'BOS' });
  ctl.writes.length = 0;
  await store.completeSetup({ plannerName: 'P', ownerName: 'M', homeCity: 'Boston', homeAirport: null, currency: 'USD', researchEnabled: false,
    start: '2027-02-01', end: '2027-06-01', periods: [] });
  assert.equal(ctl.writes.length, 1);
  assert.equal(ctl.writes[0].op, 'update');
  assert.equal(ctl.writes[0].data.start, '2027-02-01');
  assert.deepEqual(ctl.writes[0].data.periods, []);
});

test('completeSetup rejects bad dates or periods before writing', async () => {
  const { ctl, store } = setup();
  const base = { plannerName: 'P', ownerName: 'M', homeCity: 'Boston', homeAirport: 'BOS', currency: 'USD', researchEnabled: false, start: '2027-01-10', end: '2027-05-20' };
  const p = { name: 'X', start: '2027-03-01', end: '2027-03-02', kind: 'break' };
  for (const bad of [
    { periods: [{ ...p, kind: 'party' }] },
    { periods: [{ ...p, name: '' }] },
    { periods: [{ ...p, name: 'x'.repeat(61) }] },
    { periods: [{ ...p, end: '2027-02-01' }] },
    { periods: [{ ...p, start: '2027-02-30' }] },
    { periods: 'nope' },
    { start: '2027-06-01' },
    { end: '2028-02-20' },
    { start: undefined },
  ]) {
    await assert.rejects(store.completeSetup({ ...base, ...bad }), TypeError, JSON.stringify(bad));
  }
  assert.equal(ctl.writes.length, 0);
  for (const kind of ['break', 'holiday', 'exams', 'busy', 'study', 'teaching', 'orientation']) {
    await store.completeSetup({ ...base, periods: [{ ...p, kind }] });
  }
});

test('updateSettings checks breaks, dates and planner fields before writing', async () => {
  const { ctl, store } = setup('u1');
  ctl.remoteSet('settings/main', { ...DEFAULT_SETTINGS, periods: [], setupDone: true, plannerName: 'P', homeCity: 'Boston', homeAirport: 'BOS', currency: 'AUD' });
  const w = await watching(store);
  const before = ctl.writes.length;
  await assert.rejects(store.updateSettings({ periods: [{ name: '', start: '2027-02-01', end: '2027-02-02', kind: 'break' }] }), TypeError);
  await assert.rejects(store.updateSettings({ periods: [{ name: 'X', start: '2027-02-03', end: '2027-02-02', kind: 'break' }] }), TypeError);
  await assert.rejects(store.updateSettings({ periods: [{ name: 'X', start: '2027-02-01', end: '2027-02-02', kind: 'party' }] }), TypeError);
  await assert.rejects(store.updateSettings({ start: '2026-01-01', end: '2027-06-30' }), TypeError, 'more than 400 days');
  await assert.rejects(store.updateSettings({ homeAirport: 'BOSTON' }), TypeError);
  await assert.rejects(store.updateSettings({ currency: 'dollars' }), TypeError);
  await assert.rejects(store.updateSettings({ plannerName: '   ' }), TypeError);
  await assert.rejects(store.updateSettings({ homeCity: 'x'.repeat(81) }), TypeError);
  assert.equal(ctl.writes.length, before);
  await store.updateSettings({
    start: '2027-01-05', periods: [{ name: ' Spring break ', start: '2027-03-13', end: '2027-03-21', kind: 'busy', extra: 1 }],
    homeAirport: ' jfk ', currency: 'usd', plannerName: ' Trips ',
  });
  const last = ctl.writes.at(-1).data;
  assert.deepEqual(last.periods, [{ name: 'Spring break', start: '2027-03-13', end: '2027-03-21', kind: 'busy' }]);
  assert.equal(last.homeAirport, 'JFK');
  assert.equal(last.currency, 'USD');
  assert.equal(last.plannerName, 'Trips');
  await store.updateSettings({ homeAirport: null });
  assert.equal(w.get().settings.homeAirport, null);
  await assert.rejects(store.updateSettings({ builtInPlaces: 'yes' }), TypeError);
  await store.updateSettings({ builtInPlaces: true });
  assert.equal(w.get().settings.builtInPlaces, true);
  w.unsub();
});

test('setSchedule writes only schedules/<self>, validated, sorted, with updatedAt', async () => {
  const { ctl, store } = setup('u1');
  await store.setSchedule({ classes: [{ day: 'wed', start: '09:00', end: '10:00' }, { day: 'mon', start: '13:00', end: '15:00' }], source: 'ics' });
  assert.deepEqual(ctl.writes.map((x) => x.path), ['schedules/u1']);
  const body = ctl.docs.get('schedules/u1');
  assert.deepEqual(body.classes, [{ day: 'mon', start: '13:00', end: '15:00' }, { day: 'wed', start: '09:00', end: '10:00' }]);
  assert.equal(body.source, 'ics');
  assert.match(body.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(Object.keys(body).sort(), ['classes', 'source', 'updatedAt']);
  await assert.rejects(store.setSchedule({ classes: [{ day: 'mon', start: '10:00', end: '09:00' }], source: 'ics' }), TypeError);
  await assert.rejects(store.setSchedule({ classes: [{ day: 'mon', start: '09:00', end: '10:00' }], source: 'pdf' }), TypeError);
  await assert.rejects(store.setSchedule({ classes: [{ day: 'mon', start: '09:00', end: '10:00', room: 'K17' }], source: 'manual' }), TypeError);
  assert.equal(ctl.writes.length, 1, 'invalid schedules write nothing');
  await store.removeSchedule();
  assert.deepEqual(ctl.writes.map((x) => [x.op, x.path]), [['set', 'schedules/u1'], ['delete', 'schedules/u1']]);
  assert.equal(ctl.docs.has('schedules/u1'), false);
});

test('freeCountByDate uses each member schedule; overrides still win', () => {
  const state = {
    settings: DEFAULT_SETTINGS,
    members: { a: {}, b: {}, c: {} },
    schedules: {
      a: { classes: [{ day: 'mon', start: '10:00', end: '12:00' }], source: 'ics' },
      b: { classes: [{ day: 'mon', start: '10:00', end: '12:00' }], source: 'manual' },
    },
    availability: { b: { overrides: { '2027-03-05': 'busy' } } },
  };
  const counts = freeCountByDate(state, UNSW_2027, ['a', 'b', 'c']);
  assert.equal(counts['2027-03-05'], 1, 'Fri: a free by timetable, b busy by override, c has no schedule');
  assert.equal(counts['2027-03-01'], 0, 'Mon: classes and no schedule are all busy');
  assert.equal(counts['2027-03-22'], 3, 'break Monday stays free');
});

test('completeSetup stores home coordinates when given, and updateSettings can clear them', async () => {
  const { store, db } = setup();
  const good = { plannerName: 'Trips', ownerName: 'Maya', homeCity: 'Lisbon', homeAirport: 'lis', currency: 'eur', researchEnabled: false };
  await assert.rejects(store.completeSetup({ ...good, homeLat: 'x', homeLng: 1 }), TypeError);
  await store.completeSetup({ ...good, homeLat: 38.72, homeLng: -9.14 });
  let s = (await db.doc('settings/main').get()).data();
  assert.equal(s.homeLat, 38.72); assert.equal(s.homeLng, -9.14);
  await store.updateSettings({ homeLat: null, homeLng: null });
  s = (await db.doc('settings/main').get()).data();
  assert.equal(s.homeLat, null);
});
