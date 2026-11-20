import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarSettings, monthsBetween, barsForWeek, kindOn, isDate } from '../src/ui/calendar.js';
import { UNSW_2027, DEFAULT_RANGE } from '../src/dates.js';

test('calendarSettings falls back to defaults for malformed or huge ranges', () => {
  assert.deepEqual(calendarSettings({ start: 'x', end: '2027-05-31' }).start, DEFAULT_RANGE.start);
  assert.equal(calendarSettings({ start: '2000-01-01', end: '2030-01-01' }).end, DEFAULT_RANGE.end);
  assert.equal(calendarSettings(null).periods.length, UNSW_2027.length);
  assert.equal(calendarSettings({ ...DEFAULT_RANGE, periods: [{ start: 'bad', end: '2027-01-02', kind: 'break' }] }).periods.length, 0);
});

test('monthsBetween gives Jan–May 2027 in Monday-first weeks', () => {
  const ms = monthsBetween('2027-01-01', '2027-05-31');
  assert.deepEqual(ms.map((m) => m.key), ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05']);
  // 1 Jan 2027 is a Friday: four pads first.
  assert.deepEqual(ms[0].weeks[0].slice(0, 5), [null, null, null, null, '2027-01-01']);
  for (const m of ms) for (const w of m.weeks) assert.equal(w.length, 7);
});

test('barsForWeek clips a trip to the week', () => {
  const week = ['2027-03-15', '2027-03-16', '2027-03-17', '2027-03-18', '2027-03-19', '2027-03-20', '2027-03-21'];
  const bars = barsForWeek(week, { t1: { destId: 'melbourne', start: '2027-03-19', end: '2027-03-25', status: 'planned' }, t2: { destId: 'x', start: null, end: null } });
  assert.equal(bars.length, 1);
  assert.deepEqual([bars[0].col, bars[0].span], [5, 3]);
});

test('kindOn prefers holiday over teaching', () => {
  assert.equal(kindOn('2027-01-26', UNSW_2027), 'holiday');
  assert.equal(kindOn('2027-03-02', UNSW_2027), 'teaching');
  assert.equal(isDate('2027-02-30'), false);
});
