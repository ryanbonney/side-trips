import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plannerConfig, SYDNEY_DEFAULTS, CURRENCIES } from '../src/config.js';

test('legacy Sydney doc is done with Sydney defaults', () => {
  const c = plannerConfig({ home: 'SYD', start: '2027-01-01', end: '2027-05-31', periods: [] });
  assert.equal(c.setup, 'done');
  assert.equal(c.isSydney, true);
  const { setup, isSydney, home, ...rest } = c;
  assert.deepEqual(rest, SYDNEY_DEFAULTS);
  assert.deepEqual(home, { lat: -33.87, lng: 151.21 });
});

test('missing or non-Sydney legacy doc needs setup', () => {
  assert.equal(plannerConfig(undefined).setup, 'needed');
  assert.equal(plannerConfig({ home: 'BOS' }).setup, 'needed');
});

test('set-up non-Sydney planner', () => {
  const c = plannerConfig({ setupDone: true, plannerName: "Maya's Side Trips", homeCity: 'Boston', homeAirport: 'BOS', currency: 'USD' });
  assert.deepEqual(c, {
    setup: 'done', plannerName: "Maya's Side Trips", ownerName: '', homeCity: 'Boston', homeAirport: 'BOS',
    currency: 'USD', researchEnabled: false, isSydney: false, home: null,
  });
});

test('CURRENCIES', () => assert.deepEqual([...CURRENCIES], ['AUD', 'USD', 'EUR', 'GBP', 'NZD', 'CAD']));

test('needed result is neutral, not Sydney', () => {
  for (const c of [plannerConfig(undefined), plannerConfig({ home: 'BOS' })]) {
    assert.deepEqual(c, {
      setup: 'needed', plannerName: 'Side Trips', ownerName: '', homeCity: '', homeAirport: null,
      currency: 'AUD', researchEnabled: false, isSydney: false, home: null,
    });
  }
});

import { gateFor, subtitleFor } from '../src/config.js';

test('gateFor: set up -> app for everyone', () => {
  const done = plannerConfig({ home: 'SYD' });
  assert.equal(gateFor(done, true), 'app');
  assert.equal(gateFor(done, false), 'app');
  assert.equal(gateFor(done, null), 'app');
});

test('gateFor: needs setup -> owner sees setup, others (or unknown) the not-set-up note', () => {
  const needed = plannerConfig(undefined);
  assert.equal(gateFor(needed, true), 'setup');
  assert.equal(gateFor(needed, false), 'not-set-up');
  assert.equal(gateFor(needed, null), 'not-set-up');
  assert.equal(gateFor(undefined, true), 'not-set-up');
});

test('subtitleFor: airport code (else city) and month span, in caps', () => {
  const syd = plannerConfig({ home: 'SYD' });
  assert.equal(subtitleFor(syd, '2027-01-01', '2027-05-31'), 'SYD · JAN–MAY 2027');
  const bos = plannerConfig({ setupDone: true, homeCity: 'Boston', homeAirport: 'BOS', currency: 'USD' });
  assert.equal(subtitleFor(bos, '2026-09-01', '2027-01-15'), 'BOS · SEP 2026–JAN 2027');
  assert.equal(subtitleFor(bos, '2027-03-01', '2027-03-20'), 'BOS · MAR 2027');
  assert.equal(subtitleFor(bos, 'bad', '2027-03-20'), 'BOS');
  assert.equal(subtitleFor({ homeCity: 'Lisbon', homeAirport: null }, '2027-01-05', '2027-01-30'), 'LISBON · JAN 2027');
  assert.equal(subtitleFor(plannerConfig(undefined), '2027-01-01', '2027-05-31'), '');
});

test('built-in Sydney places follow the builtInPlaces flag, not the airport', () => {
  const flagged = plannerConfig({ setupDone: true, builtInPlaces: true, homeAirport: null, homeCity: 'Sydney', home: '' });
  assert.equal(flagged.isSydney, true);
  assert.equal(flagged.homeAirport, null);
  const noFlag = plannerConfig({ setupDone: true, homeAirport: 'SYD', homeCity: 'Sydney', home: 'SYD' });
  assert.equal(noFlag.isSydney, false);
  assert.equal(plannerConfig({ home: 'SYD' }).isSydney, true);
  assert.equal(plannerConfig({ home: 'SYD', builtInPlaces: 'yes', setupDone: true }).isSydney, false);
});

import { capsGate, NO_DB_MESSAGE } from '../src/config.js';

test('capsGate: loading until caps and state are known; no-db card when the db capability is missing', () => {
  assert.equal(capsGate(false, true, true), 'loading');
  assert.equal(capsGate(true, false, false), 'loading');
  assert.equal(capsGate(true, true, false), 'no-db');
  assert.equal(capsGate(true, true, true), null);
  assert.equal(NO_DB_MESSAGE, "This copy is missing its database, so it can't be set up. Ask Claude to republish side-trips.html with the capabilities in HANDOFF.md.");
});

test('plannerConfig home coordinates', () => {
  assert.deepEqual(plannerConfig({ setupDone: true, homeCity: 'Lisbon', homeLat: 38.72, homeLng: -9.14 }).home, { lat: 38.72, lng: -9.14 });
  assert.equal(plannerConfig({ setupDone: true, homeCity: 'Lisbon' }).home, null);
  assert.equal(plannerConfig({ setupDone: true, homeCity: 'Lisbon', homeLat: null, homeLng: null }).home, null);
  assert.deepEqual(plannerConfig({ home: 'SYD' }).home, { lat: -33.87, lng: 151.21 });
});

test('headerStatus adds friends and the next free stretch', async () => {
  const { headerStatus } = await import('../src/config.js');
  const config = { homeAirport: 'SYD', homeCity: 'Sydney' };
  assert.equal(headerStatus({ config, start: '2027-01-05', end: '2027-05-30', friendCount: 6, nextRun: { start: '2027-03-26', end: '2027-03-29' } }),
    'SYD · JAN–MAY 2027 · 6 FRIENDS · YOU’RE FREE 26–29 MAR');
  assert.equal(headerStatus({ config, start: '2027-01-05', end: '2027-05-30', friendCount: 1, nextRun: { start: '2027-03-30', end: '2027-04-02' } }),
    'SYD · JAN–MAY 2027 · 1 FRIEND · YOU’RE FREE 30 MAR–2 APR');
  assert.equal(headerStatus({ config, start: '2027-01-05', end: '2027-05-30', friendCount: 0, nextRun: null }), 'SYD · JAN–MAY 2027');
  assert.equal(headerStatus({ config: {}, start: '2027-01-05', end: '2027-05-30', friendCount: 3, nextRun: null }), '');
});
