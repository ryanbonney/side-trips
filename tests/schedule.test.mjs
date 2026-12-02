import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { DAYS, validateSchedule, cleanClasses, parseIcs, scheduleSummary, freeByDefault } from '../src/schedule.js';
import { UNSW_2027, daysIn, isFreeByDefault } from '../src/dates.js';

const ics = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flat(), 'END:VCALENDAR'].join('\r\n');
const ev = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];

test('DAYS is mon..sun', () => {
  assert.deepEqual(DAYS, ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
});

test('parseIcs: folded lines and a weekly BYDAY rule give mon and wed 10:00-12:00', () => {
  const text = ics(ev(
    'SUMMARY:COMP1511 Lecture with a very long title that the exporter folds onto the',
    '  next line',
    'DTSTART:20270215T100000',
    'DTEND:20270215T120000',
    'RRULE:FREQ=WEEKLY;COUNT=10;',
    ' BYDAY=MO,WE',
  ));
  assert.deepEqual(parseIcs(text), {
    classes: [{ day: 'mon', start: '10:00', end: '12:00' }, { day: 'wed', start: '10:00', end: '12:00' }],
    dropped: 0,
  });
});

test('parseIcs: TZID start keeps the wall clock', () => {
  const text = ics(ev('DTSTART;TZID=Australia/Sydney:20270215T140000', 'DTEND;TZID=Australia/Sydney:20270215T160000'));
  assert.deepEqual(parseIcs(text).classes, [{ day: 'mon', start: '14:00', end: '16:00' }]);
});

test('parseIcs: DURATION is used when DTEND is missing; duplicates merge', () => {
  const text = ics(
    ev('DTSTART:20270216T090000', 'DURATION:PT1H30M'),
    ev('DTSTART:20270223T090000', 'DTEND:20270223T103000'),
  );
  assert.deepEqual(parseIcs(text).classes, [{ day: 'tue', start: '09:00', end: '10:30' }]);
});

test('parseIcs: all-day and over-12-hour events are skipped', () => {
  const text = ics(
    ev('DTSTART;VALUE=DATE:20270215', 'DTEND;VALUE=DATE:20270216'),
    ev('DTSTART:20270217T080000', 'DTEND:20270217T210000'),
    ev('DTSTART:20270218T090000', 'DTEND:20270218T100000'),
  );
  assert.deepEqual(parseIcs(text).classes, [{ day: 'thu', start: '09:00', end: '10:00' }]);
});

test('parseIcs: 300 events are capped at 40 classes', () => {
  const events = [];
  for (let i = 0; i < 300; i += 1) {
    const day = String(15 + (i % 5)).padStart(2, '0');
    const h = String(7 + Math.floor(i / 5) % 12).padStart(2, '0');
    const m = String((Math.floor(i / 60) * 10) % 60).padStart(2, '0');
    events.push(ev(`DTSTART:202702${day}T${h}${m}00`, `DTEND:202702${day}T${h}${m === '50' ? '55' : '59'}00`));
  }
  const out = parseIcs(ics(...events));
  assert.equal(out.classes.length, 40);
  assert.equal(out.capped, 260, 'rows past the cap are counted, not dropped');
  assert.equal(out.dropped, 0);
  assert.equal(validateSchedule({ classes: out.classes, source: 'ics' }).ok, true);
});

test('parseIcs: garbage never throws and gives no classes', () => {
  for (const g of ['hello', '', null, undefined, 42, 'BEGIN:VEVENT\nDTSTART:zzz\nEND:VEVENT', 'BEGIN:VEVENT\nDTSTART:20271399T250000\nDTEND:x', '::::;;;;']) {
    const out = parseIcs(g);
    assert.deepEqual(out.classes, [], String(g));
  }
});

test('parseIcs: input over 2 MB is refused', () => {
  assert.deepEqual(parseIcs('x'.repeat(2 * 1024 * 1024 + 1)), { classes: [], dropped: 0, tooBig: true });
});

test('validateSchedule rejects end <= start, a bad day, 41 classes, a bad source, extra keys', () => {
  const ok = { classes: [{ day: 'mon', start: '09:00', end: '10:00' }], source: 'manual' };
  assert.deepEqual(validateSchedule(ok), { ok: true, errors: [] });
  assert.equal(validateSchedule({ ...ok, classes: [{ day: 'mon', start: '10:00', end: '10:00' }] }).ok, false);
  assert.equal(validateSchedule({ ...ok, classes: [{ day: 'mon', start: '11:00', end: '10:00' }] }).ok, false);
  assert.equal(validateSchedule({ ...ok, classes: [{ day: 'monday', start: '09:00', end: '10:00' }] }).ok, false);
  assert.equal(validateSchedule({ ...ok, classes: [{ day: 'mon', start: '9:00', end: '24:00' }] }).ok, false);
  const many = Array.from({ length: 41 }, (_, i) => ({ day: DAYS[i % 7], start: `${String(i % 20).padStart(2, '0')}:00`, end: '23:00' }));
  assert.equal(validateSchedule({ ...ok, classes: many }).ok, false);
  assert.equal(validateSchedule({ ...ok, source: 'pdf' }).ok, false);
  assert.equal(validateSchedule({ ...ok, classes: [{ day: 'mon', start: '09:00', end: '10:00', name: 'COMP1511' }] }).ok, false);
  assert.equal(validateSchedule(null).ok, false);
});

test('cleanClasses drops and counts bad rows, dedupes and sorts', () => {
  const out = cleanClasses([
    { day: 'Wed', start: '9:00', end: '10:00' },
    { day: 'mon', start: '13:00', end: '14:00' },
    { day: 'mon', start: '13:00', end: '14:00' },
    { day: 'mon', start: '08:00', end: '09:00' },
    { day: 'xyz', start: '08:00', end: '09:00' },
    { day: 'tue', start: '12:00', end: '11:00' },
    'nonsense',
  ]);
  assert.deepEqual(out, {
    classes: [
      { day: 'mon', start: '08:00', end: '09:00' },
      { day: 'mon', start: '13:00', end: '14:00' },
      { day: 'wed', start: '09:00', end: '10:00' },
    ],
    dropped: 3,
  });
  assert.deepEqual(cleanClasses('nope'), { classes: [], dropped: 0 });
});

test('scheduleSummary names class days and free weekdays', () => {
  const c = (day) => ({ day, start: '09:00', end: '10:00' });
  assert.equal(scheduleSummary([c('mon'), c('tue'), c('thu'), c('wed')]), 'Classes Mon, Tue, Wed, Thu · Fri free');
  assert.equal(scheduleSummary([c('mon'), c('tue'), c('thu')]), 'Classes Mon, Tue, Thu · Wed, Fri free');
  assert.equal(scheduleSummary([c('mon'), c('tue'), c('wed'), c('thu'), c('fri')]), 'Classes Mon, Tue, Wed, Thu, Fri');
  assert.equal(scheduleSummary([c('sat')]), 'Classes Sat · Mon, Tue, Wed, Thu, Fri free');
  assert.equal(scheduleSummary([]), '');
});

const monClass = { classes: [{ day: 'mon', start: '10:00', end: '12:00' }], source: 'ics' };

test('freeByDefault: a class-free teaching Friday is free, a class Monday is busy', () => {
  assert.equal(freeByDefault('2027-03-05', UNSW_2027, monClass), true);
  assert.equal(freeByDefault('2027-03-01', UNSW_2027, monClass), false);
  assert.equal(freeByDefault('2027-03-06', UNSW_2027, monClass), true, 'weekend');
});

test('freeByDefault: breaks stay free with classes; exams stay busy', () => {
  assert.equal(freeByDefault('2027-03-22', UNSW_2027, monClass), true, 'flexibility week Monday');
  assert.equal(freeByDefault('2027-05-07', UNSW_2027, monClass), false, 'exams Friday');
  assert.equal(freeByDefault('2027-05-08', UNSW_2027, monClass), false, 'exams Saturday');
  assert.equal(freeByDefault('2027-02-12', UNSW_2027, monClass), false, 'O-week Friday is not a teaching day');
});

test('freeByDefault: with no teaching periods, a class-free Friday is free', () => {
  const periods = [{ name: 'Break', kind: 'break', start: '2027-04-01', end: '2027-04-10' },
    { name: 'Exams', kind: 'exams', start: '2027-06-01', end: '2027-06-10' }];
  assert.equal(freeByDefault('2027-03-05', periods, monClass), true);
  assert.equal(freeByDefault('2027-03-01', periods, monClass), false);
  assert.equal(freeByDefault('2027-06-04', periods, monClass), false, 'exams');
  assert.equal(freeByDefault('2027-03-05', [], monClass), true);
});

test('freeByDefault without a schedule equals isFreeByDefault', () => {
  for (const d of daysIn('2027-01-01', '2027-05-31')) {
    assert.equal(freeByDefault(d, UNSW_2027, undefined), isFreeByDefault(d, UNSW_2027), d);
    assert.equal(freeByDefault(d, UNSW_2027, null), isFreeByDefault(d, UNSW_2027), d);
  }
});

test('parseIcs: UTC times move to the local day, and BYDAY moves with them', () => {
  const code = `
    const { parseIcs } = await import(${JSON.stringify(new URL('../src/schedule.js', import.meta.url).href)});
    const text = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART:20270214T220000Z', 'DTEND:20270214T230000Z',
      'RRULE:FREQ=WEEKLY;BYDAY=SU,TU', 'END:VEVENT', 'BEGIN:VEVENT', 'DTSTART:20270215T010000Z',
      'DTEND:20270215T020000Z', 'END:VEVENT', 'END:VCALENDAR'].join('\\r\\n');
    process.stdout.write(JSON.stringify(parseIcs(text)));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: 'Australia/Sydney' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  // Sydney is UTC+11 in February: Sun 22:00Z = Mon 09:00, Tue 22:00Z = Wed 09:00; Mon 01:00Z = Mon 12:00.
  assert.deepEqual(JSON.parse(r.stdout).classes, [
    { day: 'mon', start: '09:00', end: '10:00' },
    { day: 'mon', start: '12:00', end: '13:00' },
    { day: 'wed', start: '09:00', end: '10:00' },
  ]);
});

test('cleanClasses counts rows cut by the 40 cap as capped', () => {
  const rows = Array.from({ length: 45 }, (_, i) => ({ day: DAYS[i % 5], start: `${String(6 + Math.floor(i / 5)).padStart(2, '0')}:00`, end: '23:00' }));
  const out = cleanClasses(rows);
  assert.equal(out.classes.length, 40);
  assert.equal(out.capped, 5);
  assert.equal(out.dropped, 0);
});
