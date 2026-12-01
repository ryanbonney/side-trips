import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayNames, airportOf } from '../src/ui/me.js';
import { normaliseAirport } from '../src/config.js';

const stub = (profiles) => ({ profiles: async () => profiles });

test('normaliseAirport upper-cases valid codes, rejects the rest', () => {
  assert.equal(normaliseAirport(' jfk '), 'JFK');
  assert.equal(normaliseAirport('Boston'), null);
  assert.equal(normaliseAirport(''), null);
  assert.equal(normaliseAirport(null), null);
});

test('displayNames prefers displayName, then profile, then Someone', async () => {
  const user = stub({ a: { name: 'Profile A', isMe: true }, b: { name: 'Profile B' } });
  const names = await displayNames(user, ['a', 'b', 'c'], { a: { displayName: 'Maya' }, b: {}, c: { displayName: '  ' } });
  assert.deepEqual(names, { a: { name: 'Maya', isMe: true }, b: { name: 'Profile B', isMe: false }, c: { name: 'Someone', isMe: false } });
});

test('displayNames never rejects and works without members', async () => {
  const user = { profiles: async () => { throw new Error('x'); } };
  assert.deepEqual(await displayNames(user, ['a'], undefined), { a: { name: 'Someone', isMe: false } });
  assert.deepEqual(await displayNames(null, ['a'], { a: { displayName: 'Zed' } }), { a: { name: 'Zed', isMe: false } });
});

test('airportOf uses the member airport, else the planner home', () => {
  assert.equal(airportOf({}, { homeAirport: 'BOS' }), 'BOS');
  assert.equal(airportOf({ homeAirport: 'jfk' }, { homeAirport: 'BOS' }), 'JFK');
  assert.equal(airportOf(undefined, {}), '');
});
