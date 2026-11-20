import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIMITS, validateGuide, pickBands, guideStatus, buildDraftPrompt, GUIDE_SCHEMA_TEXT } from '../src/guide.js';
import { byId } from '../src/destinations.js';

const load = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8'));
const researched = () => load('guide-researched');
const draft = () => load('guide-draft');
const trip = { destId: 'melbourne', start: '2027-03-20', end: '2027-03-22', status: 'idea', travellers: ['a', 'b', 'c', 'd'], tier: 'shoestring', tags: ['city', 'food'] };

test('both fixtures validate', () => {
  assert.deepEqual(validateGuide(researched()), { ok: true, errors: [] });
  assert.deepEqual(validateGuide(draft()), { ok: true, errors: [] });
});

for (const f of ['gettingThere', 'stays', 'seeDo', 'eat', 'nightlife']) {
  test(`fewer than 2 ${f} fails and names the field`, () => {
    const g = researched();
    g[f] = g[f].slice(0, 1);
    const r = validateGuide(g);
    assert.equal(r.ok, false);
    assert.ok(r.errors.some(e => e.includes(f)));
  });
}

test('researched needs sources and valid sourceIdx', () => {
  let g = researched(); g.sources = [];
  assert.equal(validateGuide(g).ok, false);
  g = researched(); g.seeDo[0].sourceIdx = [];
  assert.equal(validateGuide(g).ok, false);
  g = researched(); g.seeDo[0].sourceIdx = [99];
  assert.equal(validateGuide(g).ok, false);
});

test('days.length must be nights + 1', () => {
  const g = researched(); g.days.pop();
  const r = validateGuide(g);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some(e => e.includes('days')));
});

test('rejects non-strings, over-length text, bad urls', () => {
  let g = researched(); g.seeDo[0].name = 5;
  assert.equal(validateGuide(g).ok, false);
  g = researched(); g.seeDo[0].why = 'x'.repeat(401);
  assert.equal(validateGuide(g).ok, false);
  g = researched(); g.seeDo[0].name = 'x'.repeat(121);
  assert.equal(validateGuide(g).ok, false);
  g = researched(); g.days[0].plan = 'x'.repeat(1201);
  assert.equal(validateGuide(g).ok, false);
  g = researched(); g.sources[0].url = 'javascript:alert(1)';
  assert.equal(validateGuide(g).ok, false);
  assert.equal(validateGuide(null).ok, false);
  assert.equal(validateGuide('x').ok, false);
});

test('pickBands precedence per tier', () => {
  const dest = byId('melbourne');
  const mk = (n) => ({ transport: [n, n], stayNight: [n, n], food: [n, n], activities: [n, n], nightlife: [n, n] });
  const out = pickBands(dest, { bands: { mid: mk(1), comfort: mk(2) } }, { bands: { mid: mk(3) } });
  assert.deepEqual(out.mid, mk(3));
  assert.deepEqual(out.comfort, mk(2));
  assert.deepEqual(out.shoestring, dest.bands.shoestring);
  assert.deepEqual(pickBands(dest).mid, dest.bands.mid);
});

test('guideStatus', () => {
  assert.deepEqual(guideStatus(trip), { show: 'none', banner: null });
  assert.deepEqual(guideStatus(trip, researched()), { show: 'researched', banner: null });
  assert.deepEqual(guideStatus(trip, null, null, ), { show: 'none', banner: null });
  assert.deepEqual(guideStatus(trip, researched(), { state: 'failed', reason: 'timeout' }), { show: 'researched', banner: 'Research failed: timeout' });
  const moved = { ...trip, start: '2027-03-27', end: '2027-03-29' };
  const s = guideStatus(moved, researched());
  assert.equal(s.show, 'researched');
  assert.ok(s.banner.startsWith('Researched for '));
  assert.ok(s.banner.includes('re-research for new dates'));
  const bad = researched(); bad.eat = [];
  assert.equal(guideStatus({ ...trip, draft: draft() }, bad).show, 'draft');
  assert.equal(guideStatus({ ...trip, draft: draft() }).banner, 'Draft, not yet researched');
  assert.equal(guideStatus({ ...trip, draft: draft() }, null, { state: 'failed', reason: 'x' }).banner, 'Research failed: x');
  assert.deepEqual(guideStatus({ ...trip, draft: draft() }, bad, null).show, 'draft');
  assert.equal(guideStatus({ ...trip, draft: { kind: 'draft' } }).show, 'none');
});

test('buildDraftPrompt', () => {
  const p = buildDraftPrompt(trip, byId('melbourne'));
  for (const s of ['Melbourne', '2027-03-20', '2027-03-22', '4', 'shoestring', 'city', 'food', 'at least 2', GUIDE_SCHEMA_TEXT]) assert.ok(p.includes(s), s);
});

test('schema text mentions key rules', () => {
  for (const s of ['Sample plan — mix and match', 'tradeoff', 'sourceIdx', 'nights + 1', 'at least 2']) assert.ok(GUIDE_SCHEMA_TEXT.includes(s), s);
});

test('failed request surfaces even with no guide', () => {
  assert.deepEqual(guideStatus(trip, null, { state: 'failed', reason: 'x' }), { show: 'none', banner: 'Research failed: x' });
});

test('every LIMITS cap appears in the schema text', () => {
  for (const [k, v] of Object.entries(LIMITS)) assert.ok(GUIDE_SCHEMA_TEXT.includes(String(v)), k);
});

test('guide kinds must match their slot', () => {
  assert.equal(guideStatus(trip, draft()).show, 'none');
  assert.equal(guideStatus({ ...trip, draft: researched() }).show, 'none');
});

test('impossible dates rejected; tips cap 400', () => {
  const g = researched(); g.forDates.end = '2027-02-30';
  assert.equal(validateGuide(g).ok, false);
  const h = researched(); h.tips[0] = 'x'.repeat(401);
  assert.equal(validateGuide(h).ok, false);
  const i = researched(); i.stays[0].type = 'x'.repeat(121);
  assert.equal(validateGuide(i).ok, false);
});

test('buildDraftPrompt needs dates', () => {
  assert.throws(() => buildDraftPrompt({ ...trip, start: null, end: null }, byId('melbourne')), RangeError);
});

test('malformed dates return ok:false without throwing', () => {
  for (const bad of ['2027-13-01', '2027-01-32']) {
    const g = researched(); g.forDates.start = bad;
    assert.doesNotThrow(() => validateGuide(g));
    assert.equal(validateGuide(g).ok, false);
  }
});
