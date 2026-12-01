import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBudget, formatRange } from '../src/budget.js';

const bands = { transport: [100, 200], stayNight: [40, 60], food: [30, 50], activities: [20, 40], nightlife: [10, 30] };
const withStay = (stayNight) => ({ ...bands, stayNight });

test('shoestring: hostel bed per person', () => {
  const b = computeBudget({ bands, tier: 'shoestring', nights: 2, travellers: 4 });
  assert.deepEqual(b.lines.stay, [80, 120]);
  assert.deepEqual(b.lines.food, [90, 150]);
  assert.equal(b.stayModel, 'hostel bed');
});

test('mid: apartment split between travellers', () => {
  const b = computeBudget({ bands: withStay([200, 300]), tier: 'mid', nights: 2, travellers: 4 });
  assert.deepEqual(b.lines.stay, [100, 150]);
  assert.equal(b.stayModel, 'shared apartment for 4');
});

test('mid: solo traveller pays the whole apartment', () => {
  const b = computeBudget({ bands: withStay([200, 300]), tier: 'mid', nights: 2, travellers: 1 });
  assert.deepEqual(b.lines.stay, [400, 600]);
  assert.equal(b.stayModel, 'shared apartment for 1');
});

test('comfort: two per room', () => {
  const b = computeBudget({ bands: withStay([180, 240]), tier: 'comfort', nights: 2, travellers: 3 });
  assert.deepEqual(b.lines.stay, [240, 320]);
  assert.equal(b.stayModel, 'hotel, 2 per room');
});

test('zero nights: no stay, one day of food', () => {
  const b = computeBudget({ bands, tier: 'shoestring', nights: 0, travellers: 2 });
  assert.deepEqual(b.lines.stay, [0, 0]);
  assert.deepEqual(b.lines.food, [30, 50]);
});

test('total is the sum of lines and everything is a multiple of 5', () => {
  const b = computeBudget({ bands: withStay([187, 233]), tier: 'comfort', nights: 3, travellers: 3 });
  const sum = [0, 1].map((i) => Object.values(b.lines).reduce((s, l) => s + l[i], 0));
  assert.deepEqual(b.total, sum);
  for (const r of [...Object.values(b.lines), b.total]) for (const n of r) assert.equal(n % 5, 0);
});

test('invalid travellers or nights throw RangeError', () => {
  for (const travellers of [0, -1, 1.5, NaN, undefined]) {
    assert.throws(() => computeBudget({ bands, tier: 'mid', nights: 2, travellers }), RangeError);
  }
  for (const nights of [-1, 1.5, NaN, undefined]) {
    assert.throws(() => computeBudget({ bands, tier: 'mid', nights, travellers: 2 }), RangeError);
  }
});

test('formatRange', () => {
  assert.equal(formatRange([40, 40]), 'about $40');
  assert.equal(formatRange([40, 90]), '$40–90');
});

test('formatRange is currency-aware', () => {
  assert.equal(formatRange([40, 90], 'EUR'), '€40–90');
  assert.equal(formatRange([40, 40], 'GBP'), 'about £40');
  assert.equal(formatRange([40, 90], 'USD'), '$40–90');
});

test('formatRange falls back to AUD for an invalid currency code', () => {
  assert.doesNotThrow(() => formatRange([40, 90], 'nope'));
  assert.equal(formatRange([40, 90], 'nope'), '$40–90');
  assert.equal(formatRange([40, 40], 'no'), 'about $40');
});
