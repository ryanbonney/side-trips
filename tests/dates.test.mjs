import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  UNSW_2027, DEFAULT_RANGE, nightsBetween, daysIn, periodsOn, isFreeByDefault,
} from '../src/dates.js';

test('DEFAULT_RANGE', () => {
  assert.deepEqual(DEFAULT_RANGE, { start: '2027-01-01', end: '2027-05-31' });
});

test('nightsBetween', () => {
  assert.equal(nightsBetween('2027-03-20', '2027-03-29'), 9);
  assert.equal(nightsBetween('2027-02-06', '2027-02-06'), 0);
  assert.throws(() => nightsBetween('2027-03-02', '2027-03-01'), RangeError);
  assert.throws(() => nightsBetween('2027-03-02', '2027-03-01'), { message: 'end before start' });
});

test('daysIn is inclusive', () => {
  assert.deepEqual(daysIn('2027-01-30', '2027-02-02'),
    ['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-02']);
});

test('periodsOn', () => {
  const names = periodsOn('2027-02-08', UNSW_2027).map(p => p.name);
  assert.deepEqual(names, ['Summer Term', 'Term 1 O-Week']);
  assert.deepEqual(periodsOn('2027-01-26', UNSW_2027).map(p => p.name), ['Summer Term', 'Australia Day']);
});

test('free by default', () => {
  for (const d of ['2027-01-26', '2027-03-24', '2027-05-18', '2027-05-27', '2027-01-02']) {
    assert.equal(isFreeByDefault(d, UNSW_2027), true, d);
  }
});

test('busy by default', () => {
  for (const d of ['2027-03-03', '2027-05-08', '2027-04-27', '2027-02-10']) {
    assert.equal(isFreeByDefault(d, UNSW_2027), false, d);
  }
});

test('weekends inside a busy period are not free', () => {
  assert.equal(isFreeByDefault('2027-03-06', [{ name: 'x', kind: 'busy', start: '2027-03-01', end: '2027-03-07' }]), false);
  assert.equal(isFreeByDefault('2027-03-06', []), true);
});
