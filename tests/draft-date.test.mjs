import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { draftGuide } from '../src/ui/trip-research.js';
import { byId } from '../src/destinations.js';

const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/guide-draft.json', import.meta.url), 'utf8'));

test('a quick draft is dated when it is saved, not with the date Claude wrote', async () => {
  const g = fixture();
  g.generatedAt = '2027-01-01T00:00:00Z'; // Claude doesn't know today's date and guesses
  const trip = { destId: 'melbourne', start: g.forDates.start, end: g.forDates.end, travellers: ['a'], tier: 'shoestring', tags: [] };
  const sample = { json: async () => g };
  const now = () => new Date('2026-12-09T22:00:00Z');
  const d = await draftGuide(sample, trip, byId('melbourne'), {}, now);
  assert.ok(d.guide, d.note);
  assert.equal(d.guide.generatedAt, '2026-12-09T22:00:00.000Z');
});
