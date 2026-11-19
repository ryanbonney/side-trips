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
