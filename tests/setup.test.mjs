import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupProblems, plannerTitle, manualPlace, suggestionsFrom } from '../src/ui/setup.js';
import { validateDestination } from '../src/places.js';

const good = () => ({
  name: 'Maya', title: '', city: 'Boston', airport: 'bos', start: '2027-01-10', end: '2027-05-20', currency: 'USD',
  breaks: [{ name: 'Spring break', start: '2027-03-13', end: '2027-03-21', kind: 'break' }],
});

test('a valid form has no problems', () => {
  assert.deepEqual(setupProblems(good()), []);
  assert.deepEqual(setupProblems({ ...good(), airport: '', breaks: [] }), []);
  for (const kind of ['break', 'holiday', 'exams', 'busy']) {
    assert.deepEqual(setupProblems({ ...good(), breaks: [{ name: 'X', start: '2027-02-01', end: '2027-02-01', kind }] }), []);
  }
});

test('name is required and at most 40 characters', () => {
  assert.equal(setupProblems({ ...good(), name: '  ' }).length, 1);
  assert.equal(setupProblems({ ...good(), name: 'x'.repeat(41) }).length, 1);
  assert.match(setupProblems({ ...good(), name: '' })[0], /name/i);
});

test('city is required', () => {
  assert.match(setupProblems({ ...good(), city: '' })[0], /city/i);
});

test('airport must be three letters or blank', () => {
  assert.match(setupProblems({ ...good(), airport: 'Boston' })[0], /airport/i);
  assert.equal(setupProblems({ ...good(), airport: 'BO' }).length, 1);
});

test('dates: valid, start <= end <= start + 400 days', () => {
  assert.match(setupProblems({ ...good(), start: '2027-05-01', end: '2027-04-01' })[0], /end/i);
  assert.equal(setupProblems({ ...good(), start: '', end: '' }).length, 1);
  assert.equal(setupProblems({ ...good(), start: '2027-02-30' }).length, 1);
  assert.equal(setupProblems({ ...good(), start: '2027-01-01', end: '2028-02-05' }).length, 0);
  assert.equal(setupProblems({ ...good(), start: '2027-01-01', end: '2028-02-06' }).length, 1);
});

test('currency must be a 3-letter code', () => {
  assert.equal(setupProblems({ ...good(), currency: 'usd' }).length, 0);
  assert.equal(setupProblems({ ...good(), currency: 'US' }).length, 1);
  assert.equal(setupProblems({ ...good(), currency: '' }).length, 1);
});

test('each break row is checked', () => {
  const row = good().breaks[0];
  assert.match(setupProblems({ ...good(), breaks: [{ ...row, kind: 'party' }] })[0], /Break 1/);
  assert.equal(setupProblems({ ...good(), breaks: [{ ...row, kind: 'teaching' }] }).length, 1);
  assert.equal(setupProblems({ ...good(), breaks: [{ ...row, name: '' }] }).length, 1);
  assert.equal(setupProblems({ ...good(), breaks: [{ ...row, end: '2027-03-01' }] }).length, 1);
  assert.equal(setupProblems({ ...good(), breaks: [row, { ...row, start: 'x' }] }).length, 1);
  assert.match(setupProblems({ ...good(), breaks: [row, { ...row, start: 'x' }] })[0], /Break 2/);
});

test('planner title defaults from the name and is at most 40 characters', () => {
  assert.equal(plannerTitle(good()), "Maya's Side Trips");
  assert.equal(plannerTitle({ ...good(), title: ' Boston Crew ' }), 'Boston Crew');
  assert.equal(setupProblems({ ...good(), name: 'x'.repeat(30) }).length, 1);
  assert.equal(setupProblems({ ...good(), name: 'x'.repeat(30), title: 'Trips' }).length, 0);
});

test('a malformed form never throws', () => {
  assert.ok(setupProblems(undefined).length > 0);
  assert.ok(setupProblems({ breaks: 'nope' }).length > 0);
});

const sugg = (over = {}) => ({
  name: 'Cape Cod', region: 'Massachusetts', searchName: 'Cape Cod, MA, USA', iata: null, ground: 'car', travelMins: 150, minNights: 1,
  tags: ['beach'], shoestring: { transport: [40, 80], stayNight: [50, 90], food: [30, 50], activities: [10, 40], nightlife: [0, 30] },
  mid: { stayNight: [150, 250] }, comfort: { stayNight: [200, 350] }, ...over,
});

test('suggestionsFrom keeps valid places and counts the rest', () => {
  const r = suggestionsFrom([sugg(), sugg({ name: 'Portland', iata: 'pwm', ground: null }), sugg({ travelMins: 'far' }), null], 'USD');
  assert.equal(r.places.length, 2);
  assert.equal(r.unusable, 2);
  assert.equal(r.places[1].iata, 'PWM');
  assert.equal(r.places[0].currency, 'USD');
  assert.deepEqual(suggestionsFrom({ not: 'a list' }, 'USD'), { places: [], unusable: 0, notAList: true });
});

test('manualPlace builds a valid destination or reports why not', () => {
  const f = {
    name: 'Portland', region: 'Maine', mode: 'fly', airport: 'pwm', hours: '1.5', minNights: '1', tags: ['food', 'city'],
    transport: ['120', '220'], stay: ['40', '70'], food: ['30', '50'], activities: ['0', '40'], nightlife: ['0', '30'],
  };
  const r = manualPlace(f, 'USD');
  assert.equal(r.problems.length, 0);
  assert.ok(validateDestination(r.place).ok);
  assert.equal(r.place.iata, 'PWM');
  assert.equal(r.place.travelMins, 90);
  assert.equal(r.place.currency, 'USD');
  assert.deepEqual(r.place.bands.shoestring.stayNight, [40, 70]);
  assert.ok(r.place.bands.mid.stayNight[0] >= 40 && r.place.bands.comfort.stayNight[0] >= r.place.bands.mid.stayNight[0]);
  const g = manualPlace({ ...f, mode: 'train', airport: '' }, 'USD');
  assert.equal(g.place.ground, 'train');
  assert.equal(g.place.iata, null);
  assert.ok(manualPlace({ ...f, name: '' }, 'USD').problems.length > 0);
  assert.ok(manualPlace({ ...f, airport: 'Portland' }, 'USD').problems.length > 0);
  assert.ok(manualPlace({ ...f, stay: ['70', '40'] }, 'USD').problems.length > 0);
  assert.equal(manualPlace({ ...f, name: '' }, 'USD').place, null);
});
