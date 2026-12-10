import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESTINATIONS, byId } from '../src/destinations.js';

const SPEC = ['Blue Mountains','Hunter Valley','Jervis Bay','Port Stephens','Newcastle','Canberra','Byron Bay','Gold Coast','Brisbane','Noosa','Melbourne','Great Ocean Road','Hobart / Tasmania','Adelaide','Cairns / Great Barrier Reef','Whitsundays','Uluru','Perth','Auckland','Queenstown','Rotorua','Wellington','Fiji','Bali'];
const KEYS = ['transport', 'stayNight', 'food', 'activities', 'nightlife'];

test('at least 24 entries with unique ids', () => {
  assert.ok(DESTINATIONS.length >= 24);
  assert.equal(new Set(DESTINATIONS.map((d) => d.id)).size, DESTINATIONS.length);
});

test('all spec destinations present', () => {
  const names = DESTINATIONS.map((d) => d.name);
  for (const n of SPEC) assert.ok(names.includes(n), n);
});

test('every entry is well formed', () => {
  for (const d of DESTINATIONS) {
    assert.ok(d.minNights >= 0, d.id);
    assert.ok(d.travelMins > 0, d.id);
    assert.ok(d.iata || d.ground, d.id);
    assert.ok(d.searchName, d.id);
    for (const tier of ['shoestring', 'mid', 'comfort']) {
      assert.ok(d.bands[tier], `${d.id} ${tier}`);
      for (const k of KEYS) {
        const [lo, hi] = d.bands[tier][k];
        assert.ok(lo >= 0 && lo <= hi, `${d.id} ${tier} ${k}`);
      }
    }
  }
});

test('byId lookups', () => {
  assert.equal(byId('blue-mountains').minNights, 0);
  assert.equal(byId('blue-mountains').ground, 'train');
  assert.ok(byId('queenstown').minNights >= 4);
  assert.ok(byId('bali').minNights >= 6);
  assert.equal(byId('nope'), undefined);
});

test('tiers are monotonic on lo and hi', () => {
  for (const d of DESTINATIONS) {
    for (const k of ['transport', 'food', 'activities', 'nightlife']) {
      const { shoestring: s, mid: m, comfort: c } = d.bands;
      for (const i of [0, 1]) {
        assert.ok(s[k][i] <= m[k][i] && m[k][i] <= c[k][i], `${d.id} ${k}[${i}]`);
      }
    }
  }
});

test('tags non-empty and ground valid', () => {
  for (const d of DESTINATIONS) {
    assert.ok(d.tags.length > 0, d.id);
    assert.ok(['train', 'bus', 'car', null].includes(d.ground), d.id);
  }
});

test('ground-only trips keep the same transport across tiers', () => {
  for (const d of DESTINATIONS.filter((x) => x.iata === null)) {
    assert.deepEqual(d.bands.mid.transport, d.bands.shoestring.transport, d.id);
    assert.deepEqual(d.bands.comfort.transport, d.bands.shoestring.transport, d.id);
  }
});

test('every built-in place has map coordinates', async () => {
  const { cleanCoords } = await import('../src/places.js');
  for (const d of DESTINATIONS) assert.ok(cleanCoords(d), d.id);
});
