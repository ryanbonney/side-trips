import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankDestinations } from '../src/finder.js';
import { DESTINATIONS, byId } from '../src/destinations.js';

const base = (o = {}) => ({
  destinations: DESTINATIONS, start: '2027-03-20', end: '2027-03-22', tier: 'mid', travellers: 3,
  freeCountByDate: { '2027-03-20': 5, '2027-03-21': 3, '2027-03-22': 4 }, votesByDest: {}, sort: 'group', ...o,
});

test('excludes destinations needing more nights', () => {
  const ids = rankDestinations(base()).map((r) => r.dest.id);
  assert.ok(!ids.includes('bali') && !ids.includes('queenstown'));
  assert.ok(ids.includes('blue-mountains'));
  assert.ok(DESTINATIONS.every((d) => d.minNights > 2 || ids.includes(d.id)));
});

test('freeCount is the minimum over the window; missing date counts 0', () => {
  assert.equal(rankDestinations(base())[0].freeCount, 3);
  assert.equal(rankDestinations(base({ freeCountByDate: { '2027-03-20': 5 } }))[0].freeCount, 0);
});

test('nights and total come from the destination band', () => {
  const r = rankDestinations(base({ destinations: [byId('melbourne')] }))[0];
  assert.equal(r.nights, 2);
  assert.equal(r.total.length, 2);
  assert.ok(r.total[0] > 0 && r.total[1] >= r.total[0]);
});

test('sort group: free, then votes, then cheaper', () => {
  const [a, b, c] = ['blue-mountains', 'canberra', 'melbourne'].map(byId);
  const mk = (sort, votes) => rankDestinations(base({ destinations: [a, b, c], sort, votesByDest: votes })).map((r) => r.dest.id);
  assert.deepEqual(mk('group', { melbourne: 2, canberra: 1 }), ['melbourne', 'canberra', 'blue-mountains']);
  assert.deepEqual(mk('group', {}), mk('cheapest', {}));
  const r = rankDestinations(base({ sort: 'group', votesByDest: { melbourne: 3 } }));
  for (let i = 1; i < r.length; i++) {
    const p = r[i - 1], q = r[i];
    assert.ok(p.freeCount > q.freeCount || (p.freeCount === q.freeCount && (p.votes > q.votes || (p.votes === q.votes && p.total[0] <= q.total[0]))));
  }
});

test('sort cheapest and closest', () => {
  const ch = rankDestinations(base({ sort: 'cheapest' }));
  for (let i = 1; i < ch.length; i++) assert.ok(ch[i - 1].total[0] <= ch[i].total[0]);
  const cl = rankDestinations(base({ sort: 'closest' }));
  for (let i = 1; i < cl.length; i++) assert.ok(cl[i - 1].dest.travelMins <= cl[i].dest.travelMins);
});

test('end before start throws RangeError', () => {
  assert.throws(() => rankDestinations(base({ start: '2027-03-22', end: '2027-03-20' })), RangeError);
});

test('never writes inputs', () => {
  const input = base({ votesByDest: { melbourne: 1 } });
  const before = structuredClone(input);
  const out = rankDestinations(input);
  assert.deepEqual(input, before);
  assert.notEqual(out, input.destinations);
});
