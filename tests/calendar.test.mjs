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

// ---- Free stretches (my free days joined into runs) ----
import { freeRuns, pillEnds, stretchFriendsText } from '../src/ui/calendar.js';
import { daysIn as daysIn2 } from '../src/dates.js';

const FREE_RUN = new Set(['2027-03-27', '2027-03-28', '2027-03-29', '2027-03-30', '2027-03-31', '2027-04-01', '2027-04-02']);
const freeD = (d) => FREE_RUN.has(d);

test('freeRuns joins free days across week and month edges', () => {
  assert.deepEqual(freeRuns(daysIn2('2027-03-25', '2027-04-03'), freeD), [{ start: '2027-03-27', end: '2027-04-02', days: 7 }]);
});

test('freeRuns keeps single free days as one-day runs', () => {
  assert.deepEqual(freeRuns(['2027-03-01', '2027-03-02', '2027-03-03'], (d) => d !== '2027-03-02'),
    [{ start: '2027-03-01', end: '2027-03-01', days: 1 }, { start: '2027-03-03', end: '2027-03-03', days: 1 }]);
});

test('pillEnds breaks a run at the week edge', () => {
  const wk = ['2027-03-22', '2027-03-23', '2027-03-24', '2027-03-25', '2027-03-26', '2027-03-27', '2027-03-28'];
  const ends = pillEnds(wk, freeD);
  assert.equal(ends[4], null);
  assert.deepEqual(ends[5], { s: true, e: false });
  assert.deepEqual(ends[6], { s: false, e: true });
  const next = pillEnds(['2027-03-29', '2027-03-30', '2027-03-31', '2027-04-01', '2027-04-02', '2027-04-03', null], freeD);
  assert.deepEqual(next[0], { s: true, e: false });
  assert.deepEqual(next[4], { s: false, e: true });
  assert.equal(next[6], null);
});

test('stretchFriendsText reads naturally with no or few friends', () => {
  assert.equal(stretchFriendsText(0, 0), 'just you');
  assert.equal(stretchFriendsText(0, 4), 'no friends free the whole time');
  assert.equal(stretchFriendsText(1, 4), '1 friend free the whole time');
  assert.equal(stretchFriendsText(3, 4), '3 friends free the whole time');
});

test('nextFreeRun finds my next 2+ day stretch from today', async () => {
  const { nextFreeRun } = await import('../src/ui/calendar.js');
  const state = {
    settings: { start: '2027-03-01', end: '2027-03-31', periods: [] },
    availability: { u1: { overrides: { '2027-03-06': 'busy', '2027-03-07': 'busy' } } },
  };
  // Weekends are free by default; the first weekend is marked busy, so the next stretch is 13–14 Mar.
  assert.deepEqual(nextFreeRun(state, 'u1', '2027-03-02'), { start: '2027-03-13', end: '2027-03-14', days: 2 });
  assert.equal(nextFreeRun(state, 'u1', '2027-04-02'), null);
});
