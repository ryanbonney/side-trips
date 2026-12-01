import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plannerConfig, SYDNEY_DEFAULTS, CURRENCIES } from '../src/config.js';

test('legacy Sydney doc is done with Sydney defaults', () => {
  const c = plannerConfig({ home: 'SYD', start: '2027-01-01', end: '2027-05-31', periods: [] });
  assert.equal(c.setup, 'done');
  assert.equal(c.isSydney, true);
  const { setup, isSydney, ...rest } = c;
  assert.deepEqual(rest, SYDNEY_DEFAULTS);
});

test('missing or non-Sydney legacy doc needs setup', () => {
  assert.equal(plannerConfig(undefined).setup, 'needed');
  assert.equal(plannerConfig({ home: 'BOS' }).setup, 'needed');
});

test('set-up non-Sydney planner', () => {
  const c = plannerConfig({ setupDone: true, plannerName: "Maya's Side Trips", homeCity: 'Boston', homeAirport: 'BOS', currency: 'USD' });
  assert.deepEqual(c, {
    setup: 'done', plannerName: "Maya's Side Trips", ownerName: '', homeCity: 'Boston', homeAirport: 'BOS',
    currency: 'USD', researchEnabled: false, isSydney: false,
  });
});

test('CURRENCIES', () => assert.deepEqual([...CURRENCIES], ['AUD', 'USD', 'EUR', 'GBP', 'NZD', 'CAD']));

test('needed result is neutral, not Sydney', () => {
  for (const c of [plannerConfig(undefined), plannerConfig({ home: 'BOS' })]) {
    assert.deepEqual(c, {
      setup: 'needed', plannerName: 'Side Trips', ownerName: '', homeCity: '', homeAirport: null,
      currency: 'AUD', researchEnabled: false, isSydney: false,
    });
  }
});
