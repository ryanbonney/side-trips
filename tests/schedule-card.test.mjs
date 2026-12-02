import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIcs } from '../src/schedule.js';
import {
  SCREENSHOT_PROMPT, readImageAnswer, importNotes, reviewToClasses, sampleErrorAction, PDF_NOTE,
} from '../src/ui/schedule-card.js';

test('screenshot prompt asks only for day/start/end as a JSON array', () => {
  assert.match(SCREENSHOT_PROMPT, /JSON array/);
  assert.match(SCREENSHOT_PROMPT, /"day"/);
  assert.match(SCREENSHOT_PROMPT, /"start"/);
  assert.match(SCREENSHOT_PROMPT, /"end"/);
  assert.match(SCREENSHOT_PROMPT, /additionalProperties/);
  assert.match(SCREENSHOT_PROMPT, /no class names/i);
});

test('PDF note text is exact', () => {
  assert.equal(PDF_NOTE, 'PDF? Take a screenshot of it and use Read a screenshot.');
});

test('readImageAnswer cleans rows, strips extra fields and counts dropped ones', () => {
  const r = readImageAnswer([
    { day: 'Wednesday', start: '9:00', end: '10:30', name: 'Chem 101', room: 'B2' },
    { day: 'mon', start: '14:00', end: '13:00' },
    'junk',
    { day: 'mon', start: '08:00', end: '09:00' },
  ]);
  assert.deepEqual(r.classes, [{ day: 'mon', start: '08:00', end: '09:00' }, { day: 'wed', start: '09:00', end: '10:30' }]);
  assert.equal(r.dropped, 2);
});

test('readImageAnswer accepts {classes: [...]} and rejects other shapes', () => {
  assert.equal(readImageAnswer({ classes: [{ day: 'tue', start: '10:00', end: '11:00' }] }).classes.length, 1);
  assert.deepEqual(readImageAnswer('nope'), { classes: [], dropped: 0 });
  assert.deepEqual(readImageAnswer(null), { classes: [], dropped: 0 });
});

test('importNotes uses the exact wording', () => {
  assert.deepEqual(importNotes({ dropped: 0 }), []);
  assert.deepEqual(importNotes({ dropped: 1 }), ['1 row couldn’t be read']);
  assert.deepEqual(importNotes({ dropped: 2, capped: 3 }), ['2 rows couldn’t be read', 'Only the first 40 classes were kept.']);
  assert.deepEqual(importNotes({ tooBig: true }), ['That file is too big (max 2 MB).']);
});

test('reviewToClasses validates each row and merges duplicates', () => {
  const ok = reviewToClasses([
    { day: 'tue', start: '10:00', end: '11:00' },
    { day: 'mon', start: '09:00', end: '10:00' },
    { day: 'mon', start: '09:00', end: '10:00' },
  ]);
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(ok.classes, [{ day: 'mon', start: '09:00', end: '10:00' }, { day: 'tue', start: '10:00', end: '11:00' }]);

  const bad = reviewToClasses([{ day: 'mon', start: '', end: '10:00' }, { day: 'tue', start: '12:00', end: '11:00' }, { day: 'xyz', start: '09:00', end: '10:00' }]);
  assert.deepEqual(bad.problems, ['Row 1: add a start and end time.', 'Row 2: the end must be after the start.', 'Row 3: pick a day.']);
  assert.deepEqual(bad.classes, []);

  assert.deepEqual(reviewToClasses([]).problems, ['Add at least one class, or Cancel and use Remove schedule.']);
  const many = Array.from({ length: 41 }, (_, i) => ({ day: 'mon', start: `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`, end: '23:59' }));
  assert.deepEqual(reviewToClasses(many).problems, ['Keep it to 40 classes.']);
});

test('sampleErrorAction maps codes to hide / toast / inline / nothing', () => {
  assert.equal(sampleErrorAction('not_granted').hide, true);
  assert.equal(sampleErrorAction('images_unavailable').hide, true);
  assert.ok(sampleErrorAction('not_granted').toast);
  const rl = sampleErrorAction('rate_limited');
  assert.equal(rl.hide, false);
  assert.ok(rl.toast);
  assert.ok(sampleErrorAction('image_rejected').inline);
  assert.ok(sampleErrorAction('invalid_json').inline);
  assert.ok(sampleErrorAction('something_new').inline);
  assert.deepEqual(sampleErrorAction('cancelled'), { hide: false, toast: null, inline: null });
});

test('the committed .ics fixture reads as a weekly pattern', () => {
  const text = readFileSync(new URL('./fixtures/class-timetable.ics', import.meta.url), 'utf8');
  const r = parseIcs(text);
  assert.deepEqual(r.classes, [
    { day: 'mon', start: '09:00', end: '10:30' },
    { day: 'tue', start: '13:00', end: '15:00' },
    { day: 'wed', start: '09:00', end: '10:30' },
  ]);
});
