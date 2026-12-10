import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './fake-db.mjs';
import { createStore, DB_RULES } from '../src/store.js';
import { VOTES, tally, altsFor, voteSummary, myVote } from '../src/ui/trip-logic.js';

const tick = () => new Promise((r) => setImmediate(r));

async function setup(uid = 'u1') {
  const { db, ctl } = createFakeDb();
  const store = createStore(db, uid);
  let state;
  const unsub = store.watchAll((s) => { state = s; });
  await tick();
  return { db, ctl, store, get: () => state, unsub };
}

const trip = (over = {}) => ({
  destId: 'melbourne', start: '2027-03-20', end: '2027-03-23', status: 'idea', travellers: ['u2'],
  tier: 'shoestring', tags: [], createdBy: 'u2', createdAt: '2026-11-01T00:00:00Z', ...over,
});

test('vote up marks me going once, in my own record, never on the trip', async () => {
  const s = await setup('u1');
  s.ctl.remoteSet('trips/t1', trip());
  await s.store.vote('t1', 'up');
  assert.deepEqual(s.get().trips.t1.travellers, ['u2', 'u1']);
  assert.deepEqual(s.ctl.writes.filter((w) => w.path === 'going/u1'), [{ op: 'set', path: 'going/u1', data: { t1: true } }]);
  await s.store.vote('t1', 'alt');
  await s.store.vote('t1', 'up');
  assert.deepEqual(s.get().trips.t1.travellers, ['u2', 'u1'], 'never added twice');
  assert.equal(s.ctl.writes.filter((w) => w.path === 'going/u1').length, 1);
  assert.equal(s.ctl.writes.some((w) => w.path.startsWith('trips/')), false);
  s.unsub();
});

test('vote down removes me, but never the last traveller', async () => {
  const s = await setup('u1');
  s.ctl.remoteSet('trips/t1', trip({ travellers: ['u2', 'u1'] }));
  s.ctl.remoteSet('trips/t2', trip({ travellers: ['u1'] }));
  await s.store.vote('t1', 'down');
  assert.deepEqual(s.get().trips.t1.travellers, ['u2']);
  await s.store.vote('t2', 'down');
  assert.deepEqual(s.get().trips.t2.travellers, ['u1']);
  assert.equal(s.ctl.writes.some((w) => w.path.startsWith('trips/')), false);
  assert.equal(s.get().votes.u1.t2, 'down');
  s.unsub();
});

test('vote on a missing trip writes only my own records; meh can no longer be written', async () => {
  const s = await setup('u1');
  await s.store.vote('gone', 'up');
  assert.deepEqual(s.ctl.writes.map((w) => w.path), ['votes/u1', 'going/u1']);
  await assert.rejects(s.store.vote('gone', 'meh'), TypeError);
  s.unsub();
});

test('legacy meh is counted in meh, not up', () => {
  const votes = { a: { t1: 'meh' }, b: { t1: 'up' }, c: { t1: 'alt' }, d: { t1: 'down' } };
  assert.deepEqual(tally(votes, 't1'), { up: 1, down: 1, alt: 1, meh: 1, net: 0 });
  assert.equal(myVote(votes, 'a', 't1'), null);
  assert.equal(myVote(votes, 'c', 't1'), 'alt');
});

test('VOTES labels are exact', () => {
  assert.deepEqual(VOTES, [['up', 'I\'m down'], ['down', 'Not down'], ['alt', 'Suggest something else']]);
});

test('voteSummary omits zero parts', () => {
  assert.equal(voteSummary({ up: 4, down: 1, alt: 0, meh: 0 }, 2), '4 down · 1 not down · 2 alternatives');
  assert.equal(voteSummary({ up: 0, down: 0, alt: 0, meh: 0 }, 0), '');
  assert.equal(voteSummary({ up: 0, down: 2, alt: 1, meh: 3 }, 1), '2 not down · 1 alternative');
});

test('suggestAlt validates and writes only alts/<self>', async () => {
  const s = await setup('u1');
  s.ctl.remoteSet('trips/t1', trip());
  await assert.rejects(s.store.suggestAlt('t1', { start: '2027-04-05', end: '2027-04-01' }), RangeError);
  await assert.rejects(s.store.suggestAlt('t1', { note: 'hmm' }), TypeError);
  await assert.rejects(s.store.suggestAlt('t1', {}), TypeError);
  await assert.rejects(s.store.suggestAlt('t1', { start: '2027-04-05' }), TypeError);
  await assert.rejects(s.store.suggestAlt('t1', { destId: 'bali', note: 'x'.repeat(281) }), TypeError);
  await assert.rejects(s.store.suggestAlt('nope', { destId: 'bali' }), { message: 'no-such-trip' });
  assert.equal(s.ctl.writes.length, 0);
  await s.store.suggestAlt('t1', { start: '2027-04-01', end: '2027-04-03', note: '  long weekend  ' });
  await s.store.suggestAlt('t1', { destId: 'bali' });
  assert.ok(s.ctl.writes.every((w) => w.path === 'alts/u1'));
  const alt = s.get().alts.u1.t1;
  assert.equal(alt.start, null);
  assert.equal(alt.destId, 'bali');
  assert.equal(alt.note, '');
  assert.match(alt.createdAt, /^\d{4}-/);
  await s.store.suggestAlt('t1', { start: '2027-04-01', end: '2027-04-03', note: '  long weekend  ' });
  assert.deepEqual({ ...s.get().alts.u1.t1, createdAt: 0 }, { start: '2027-04-01', end: '2027-04-03', destId: null, note: 'long weekend', createdAt: 0 });
  await s.store.withdrawAlt('t1');
  assert.deepEqual(s.get().alts.u1, {});
  const n = s.ctl.writes.length;
  await s.store.withdrawAlt('t1');
  assert.equal(s.ctl.writes.length, n, 'no write when nothing to withdraw');
  s.unsub();
});

test('backAlt writes only my own backs doc; backing a missing alt is a TypeError', async () => {
  const s = await setup('u1');
  s.ctl.remoteSet('alts/u2', { t1: { start: null, end: null, destId: 'bali', note: '', createdAt: '2026-11-30T00:00:00Z' } });
  await assert.rejects(s.store.backAlt('t1', 'u3', true), TypeError);
  await assert.rejects(s.store.backAlt('t1', 'u2', 'yes'), TypeError);
  await s.store.backAlt('t1', 'u2', true);
  await s.store.backAlt('t1', 'u2', true);
  assert.deepEqual(s.ctl.writes.map((w) => w.path), ['backs/u1']);
  assert.deepEqual(s.get().backs.u1, { 't1:u2': true });
  await s.store.backAlt('t1', 'u2', false);
  assert.deepEqual(s.get().backs.u1, {});
  assert.ok(s.ctl.writes.every((w) => w.path === 'backs/u1'));
  s.unsub();
});

test('altsFor lists alternatives with backers, most backed first', () => {
  const state = {
    alts: {
      u2: { t1: { start: null, end: null, destId: 'bali', note: '', createdAt: 'a' } },
      u3: { t1: { start: '2027-04-01', end: '2027-04-03', destId: null, note: 'x', createdAt: 'b' }, t2: { destId: 'x' } },
      u4: { t9: { destId: 'y' } },
    },
    backs: { u1: { 't1:u3': true }, u5: { 't1:u3': true, 't1:u2': true }, u6: { 't1:u2': false } },
  };
  const out = altsFor(state, 't1');
  assert.deepEqual(out.map((x) => [x.author, x.backers.sort()]), [['u3', ['u1', 'u5']], ['u2', ['u5']]]);
  assert.equal(out[0].alt.note, 'x');
  assert.deepEqual(altsFor({}, 't1'), []);
});

test('useAlt re-validates and updates only the trip dates/destId', async () => {
  const s = await setup('u1');
  s.ctl.remoteSet('trips/t1', trip());
  s.ctl.remoteSet('alts/u2', {
    t1: { start: '2027-04-01', end: '2027-04-03', destId: null, note: '', createdAt: 'a' },
  });
  s.ctl.remoteSet('alts/u3', { t1: { start: null, end: null, destId: 'hidden-place', note: '', createdAt: 'a' } });
  const exists = (id) => id === 'melbourne' || id === 'bali';
  await assert.rejects(s.store.useAlt('t1', 'u3', exists), TypeError);
  await assert.rejects(s.store.useAlt('t1', 'u9', exists), { message: 'alt-gone' });
  await assert.rejects(s.store.useAlt('t1', 'u2'), TypeError);
  assert.equal(s.ctl.writes.length, 0);
  await s.store.useAlt('t1', 'u2', exists);
  const w = s.ctl.writes;
  assert.deepEqual(w, [{ op: 'update', path: 'trips/t1', data: { start: '2027-04-01', end: '2027-04-03' } }]);
  const t = s.get().trips.t1;
  assert.deepEqual({ ...t, start: 0, end: 0 }, { ...trip(), start: 0, end: 0, legacy: true });
  s.unsub();
});

test('useAlt after the alt is withdrawn is alt-gone', async () => {
  const s = await setup('u2');
  s.ctl.remoteSet('trips/t1', trip());
  await s.store.suggestAlt('t1', { destId: 'bali' });
  await s.store.withdrawAlt('t1');
  await assert.rejects(s.store.useAlt('t1', 'u2', () => true), { message: 'alt-gone' });
  s.unsub();
});

test('trip note: addTrip stores it trimmed, at most 280 chars, editable via updateTrip', async () => {
  const s = await setup('u1');
  const id = await s.store.addTrip({ destId: 'melbourne', note: '  bring snacks ' });
  assert.equal(s.get().trips[id].note, 'bring snacks');
  await assert.rejects(s.store.addTrip({ destId: 'melbourne', note: 'x'.repeat(281) }), TypeError);
  await s.store.updateTrip(id, { note: 'new' });
  assert.equal(s.get().trips[id].note, 'new');
  await assert.rejects(s.store.updateTrip(id, { note: 'y'.repeat(281) }), TypeError);
  s.unsub();
});

test('DB_RULES include alts and backs', () => {
  for (const r of [
    { path: 'alts', read: 'view', write: 'owner' }, { path: 'alts/{self}', read: 'view', write: 'interact' },
    { path: 'backs', read: 'view', write: 'owner' }, { path: 'backs/{self}', read: 'view', write: 'interact' },
  ]) assert.ok(DB_RULES.some((x) => JSON.stringify(x) === JSON.stringify(r)), r.path);
});

test('voteRow: labelled buttons with counts; legacy Not fussed shown read-only only when > 0', async () => {
  const realDoc = globalThis.document;
  const make = (tag) => ({
    tagName: tag.toUpperCase(), attrs: {}, children: [], listeners: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(t, fn) { this.listeners[t] = fn; },
  });
  globalThis.document = { createElement: make, createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }) };
  try {
    const { voteRow } = await import('../src/ui/trip-parts.js');
    const text = (n) => n.children.map((c) => c.textContent ?? text(c)).join('');
    const calls = [];
    const store = { vote: (...a) => { calls.push(a); return Promise.resolve(); } };
    const ctx = { viewOnly: false, reportError: (e) => { throw e; } };
    const row = voteRow('t1', { votes: { u1: { t1: 'up' }, u2: { t1: 'up' } } }, store, ctx, 'u1');
    assert.deepEqual(row.children.map(text), ['I\'m down 2', 'Not down 0', 'Suggest something else 0']);
    assert.equal(row.children[0].attrs['aria-pressed'], 'true');
    row.children[2].listeners.click({ currentTarget: {} });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(calls, [['t1', 'alt']]);
    const legacy = voteRow('t1', { votes: { u2: { t1: 'meh' } } }, store, { viewOnly: true }, 'u1');
    assert.deepEqual(legacy.children.map(text), ['I\'m down 0', 'Not down 0', 'Suggest something else 0', 'Not fussed 1']);
    assert.ok(legacy.children.every((c) => c.tagName === 'SPAN'));
  } finally { globalThis.document = realDoc; }
});
