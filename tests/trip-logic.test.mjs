import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  nextVote, myVote, tally, votesByDest, sortIdeas, groupTrips, comingWeekend, checkDates, formatMins,
  draftFits, datesChanged, researchButtonLabel, researchLabel, guideHeader, budgetSummary, groupLinks,
  statusOf, validGuide, priceHint, deleteBlockReason, DELETE_BLOCKED, TIERS, STATUSES,
} from '../src/ui/trip-logic.js';
import * as store from '../src/store.js';
import * as guide from '../src/guide.js';
import { byId } from '../src/destinations.js';
import { buildLinks } from '../src/links.js';

const load = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8'));

test('nextVote: tapping my current vote clears it', () => {
  assert.equal(nextVote('up', 'up'), null);
  assert.equal(nextVote('up', 'down'), 'down');
  assert.equal(nextVote(null, 'alt'), 'alt');
});

test('tally, myVote and votesByDest', () => {
  const votes = { a: { t1: 'up', t2: 'down' }, b: { t1: 'up' }, c: { t1: 'down', t2: 'bogus' } };
  assert.deepEqual(tally(votes, 't1'), { up: 2, down: 1, alt: 0, meh: 0, net: 1 });
  assert.deepEqual(tally(votes, 't2'), { up: 0, down: 1, alt: 0, meh: 0, net: -1 });
  assert.equal(myVote(votes, 'a', 't2'), 'down');
  assert.equal(myVote(votes, 'c', 't2'), null);
  assert.equal(myVote(votes, null, 't1'), null);
  const trips = { t1: { destId: 'melbourne' }, t2: { destId: 'melbourne' }, t3: { destId: 'bali' } };
  assert.deepEqual(votesByDest(trips, votes), { melbourne: 0, bali: 0 });
});

test('sortIdeas keeps ideas with known destinations, most net votes first', () => {
  const trips = {
    a: { destId: 'melbourne', status: 'idea', createdAt: '2026-11-01' },
    b: { destId: 'bali', status: 'idea', createdAt: '2026-11-02' },
    c: { destId: 'bali', status: 'planned' },
    d: { destId: 'nowhere', status: 'idea' },
  };
  const votes = { u1: { a: 'up' }, u2: { a: 'up', b: 'up' } };
  assert.deepEqual(sortIdeas(trips, votes).map((x) => x.id), ['a', 'b']);
  assert.deepEqual(sortIdeas(trips, {}).map((x) => x.id), ['b', 'a']); // tie: newest first
});

test('groupTrips groups by allow-listed status in order', () => {
  const g = groupTrips({ a: { status: 'done' }, b: { status: '<script>' }, c: { status: 'planned', start: '2027-03-20', end: '2027-03-22' } });
  assert.deepEqual(g.map((x) => x.status), ['idea', 'planned', 'done']);
  assert.equal(g[0].items[0].id, 'b');
  assert.equal(statusOf({ status: 'x' }), 'idea');
});

test('comingWeekend is the next Friday to Sunday', () => {
  assert.deepEqual(comingWeekend(new Date(2026, 10, 20)), { start: '2026-11-20', end: '2026-11-22' }); // Friday
  assert.deepEqual(comingWeekend(new Date(2026, 10, 18)), { start: '2026-11-20', end: '2026-11-22' }); // Wednesday
  assert.deepEqual(comingWeekend(new Date(2026, 10, 21)), { start: '2026-11-27', end: '2026-11-29' }); // Saturday
  assert.deepEqual(comingWeekend(new Date(2026, 11, 30)), { start: '2027-01-01', end: '2027-01-03' });
});

test('checkDates returns messages instead of throwing', () => {
  assert.equal(checkDates('', ''), null);
  assert.match(checkDates('', '', { required: true }), /Pick a start/);
  assert.match(checkDates('2027-03-20', ''), /both/);
  assert.match(checkDates('2027-02-30', '2027-03-01'), /don’t look right/);
  assert.equal(checkDates('2027-03-22', '2027-03-20'), 'The end date is before the start date.');
  assert.match(checkDates('2027-01-01', '2027-05-01'), /more than 60 nights/);
  assert.equal(checkDates('2027-03-20', '2027-03-20'), null);
});

test('formatMins', () => {
  assert.equal(formatMins(120), '2h');
  assert.equal(formatMins(245), '4h 5m');
  assert.equal(formatMins(45), '45m');
});

test('draftFits and the re-research label follow the trip dates', () => {
  const draft = load('guide-draft');
  const trip = { start: draft.forDates.start, end: draft.forDates.end, draft };
  assert.equal(draftFits(trip), true);
  assert.equal(researchButtonLabel(trip, draft), 'Research this trip');
  const moved = { ...trip, end: '2027-03-29' };
  assert.equal(draftFits(moved), false);
  assert.equal(datesChanged(moved, draft), true);
  assert.equal(researchButtonLabel(moved, draft), 'Re-research for new dates');
  assert.equal(researchButtonLabel(moved, null), 'Research this trip');
  assert.equal(draftFits({ ...trip, draft: { ...draft, kind: 'researched' } }), false);
});

test('researchLabel maps request states', () => {
  assert.equal(researchLabel({ state: 'queued' }), 'Queued');
  assert.equal(researchLabel({ state: 'researching' }), 'Researching');
  assert.equal(researchLabel({ state: 'done' }), 'Ready');
  assert.equal(researchLabel({ state: 'failed' }), 'Failed');
  assert.equal(researchLabel(undefined), null);
});

test('guideHeader names the kind and date, in the viewer\'s own time zone', () => {
  const g = load('guide-researched');
  assert.match(guideHeader(g, 'Australia/Sydney'), /^Researched 19 Nov 2026$/);
  const at = { kind: 'draft', generatedAt: '2026-11-19T02:00:00.000Z' };
  assert.match(guideHeader(at, 'Australia/Sydney'), /^Draft 19 Nov 2026$/);
  assert.match(guideHeader(at, 'America/New_York'), /^Draft 18 Nov 2026$/);
  assert.equal(guideHeader({ kind: 'draft', generatedAt: 'whenever' }), 'Draft');
});

test('budgetSummary names the stay model and handles day trips', () => {
  const mel = byId('melbourne');
  const s = budgetSummary({ dest: mel, tier: 'mid', nights: 2, travellers: 4 });
  assert.equal(s.stayModel, 'shared apartment for 4');
  assert.equal(s.source, 'built-in estimate');
  assert.deepEqual(s.rows.map((r) => r.label), ['Getting there', 'Stay', 'Food', 'Activities', 'Nightlife']);
  assert.match(s.total, /^\$\d+–\d+$/);
  const day = budgetSummary({ dest: byId('blue-mountains'), tier: 'shoestring', nights: 0, travellers: 1 });
  assert.equal(day.rows[1].text, 'No stay (day trip)');
  assert.equal(day.stayModel, null);
  const g = load('guide-researched');
  const r = budgetSummary({ dest: mel, tier: 'shoestring', nights: 2, travellers: 4, researched: g });
  assert.equal(r.source, 'researched guide');
});

test('groupLinks orders categories', () => {
  const links = buildLinks({ dest: byId('melbourne'), start: '2027-03-20', end: '2027-03-22', travellers: 3 });
  assert.deepEqual(groupLinks(links).map((g) => g.category), ['flights', 'stays', 'activities', 'ground']);
});

test('validGuide rejects a guide with a javascript: source', () => {
  const g = load('guide-researched');
  assert.ok(validGuide(g, 'researched'));
  assert.equal(validGuide({ ...g, sources: [...g.sources, { title: 'x', url: 'javascript:alert(1)' }] }, 'researched'), null);
});

test('priceHint labels the guide free text and never reformats it', () => {
  assert.equal(priceHint('$23.40 per person'), 'Price hint: $23.40 per person');
  assert.equal(priceHint('Free entry'), 'Price hint: Free entry');
  assert.equal(priceHint(''), '');
  assert.equal(priceHint('   '), '');
  assert.equal(priceHint(12), '');
});

test('deleteBlockReason blocks while research is queued or running', () => {
  assert.equal(deleteBlockReason({ state: 'queued' }), DELETE_BLOCKED);
  assert.equal(deleteBlockReason({ state: 'researching' }), DELETE_BLOCKED);
  assert.equal(deleteBlockReason({ state: 'done' }), null);
  assert.equal(deleteBlockReason({ state: 'failed' }), null);
  assert.equal(deleteBlockReason(undefined), null);
});

test('TIERS and STATUSES have one definition shared by store, guide and the views', () => {
  assert.equal(TIERS, guide.TIERS);
  assert.equal(TIERS, store.TIERS);
  assert.equal(STATUSES, store.STATUSES);
  assert.deepEqual(STATUSES, ['idea', 'planned', 'booked', 'done']);
});

test('budgetSummary for a traveller flying from elsewhere', () => {
  const mel = byId('melbourne');
  const base = { dest: mel, tier: 'mid', nights: 2, travellers: 4 };
  const same = budgetSummary({ ...base, viewerAirport: 'SYD', homeAirport: 'SYD' });
  assert.deepEqual(same, budgetSummary(base));
  const none = budgetSummary({ ...base, viewerAirport: 'BOS', homeAirport: 'SYD' });
  assert.equal(none.rows[0].text, 'From BOS: see flight links');
  assert.ok(none.total.endsWith(' excl. getting there'));
  const guide = { gettingThere: [{ from: 'BOS', priceRange: [300, 500] }, { from: 'SYD', priceRange: [50, 90] }] };
  const withG = budgetSummary({ ...base, viewerAirport: 'BOS', homeAirport: 'SYD', guide });
  assert.equal(withG.rows[0].text, '$300–500');
  assert.ok(!withG.total.includes('excl.'));
  const other = budgetSummary({ ...base, viewerAirport: 'LAX', homeAirport: 'SYD', guide });
  assert.equal(other.rows[0].text, 'From LAX: see flight links');
});

// ---- Task 9: alternatives and per-person airports ----
import {
  altProposal, altBackerIds, canUseAlt, checkAlt, travellerAirports, flightOrigins, originCity, useAltError,
  backAltError, altPlaceUsable,
} from '../src/ui/trip-logic.js';

test('altProposal: place, dates or both, as plain text', () => {
  assert.equal(altProposal({ destId: 'x', start: null, end: null }, 'Portland'), 'Portland');
  assert.equal(altProposal({ destId: null, start: '2027-02-12', end: '2027-02-14' }, null), 'Fri, 12 Feb – Sun, 14 Feb');
  assert.equal(altProposal({ destId: 'x', start: '2027-02-12', end: '2027-02-12' }, 'Portland'), 'Portland, Fri, 12 Feb');
  assert.equal(altProposal({ destId: 'gone', start: null, end: null }, null), 'a place that isn’t on the list');
  assert.equal(altProposal(null, null), '');
});

test('altBackerIds: the author counts as a backer, once', () => {
  assert.deepEqual(altBackerIds({ author: 'a', backers: ['b', 'a', 'c'] }), ['a', 'b', 'c']);
  assert.deepEqual(altBackerIds({ author: 'a', backers: [] }), ['a']);
});

test('canUseAlt: only whoever may change the trip', () => {
  assert.equal(canUseAlt({ owner: 'me' }, 'me', false), true);
  assert.equal(canUseAlt({ owner: 'x' }, 'me', true), false, 'the planner owner does not change others\' trips');
  assert.equal(canUseAlt({ owner: 'x' }, 'me', false), false);
  assert.equal(canUseAlt({ legacy: true, createdBy: 'me' }, 'me', true), true);
  assert.equal(canUseAlt({}, null, false), false);
});

test('checkAlt: needs new dates, another place or both; note ≤ 280', () => {
  assert.equal(checkAlt({ start: '', end: '', destId: '', note: '' }), 'Pick new dates, another place, or both.');
  assert.equal(checkAlt({ start: '2027-02-12', end: '', destId: 'x', note: '' }), 'Pick both a start and an end date, or leave both blank.');
  assert.equal(checkAlt({ start: '', end: '', destId: 'x', note: 'y'.repeat(281) }), 'Keep the note to 280 characters.');
  assert.equal(checkAlt({ start: '2027-02-12', end: '2027-02-14', destId: '', note: 'cheap flights' }), null);
});

test('travellerAirports, flightOrigins and originCity', () => {
  const config = { homeAirport: 'BOS', homeCity: 'Boston' };
  const members = { a: { homeAirport: 'jfk', homeCity: 'New York' }, b: {}, c: { homeAirport: 'BOS' } };
  const trip = { travellers: ['a', 'b', 'c'] };
  assert.deepEqual(travellerAirports(trip, members, config), ['JFK', 'BOS']);
  assert.deepEqual(flightOrigins(trip, members, config, 'a'), { options: ['JFK', 'BOS'], viewer: 'JFK' });
  // A viewer who isn't going still gets their own airport, first.
  assert.deepEqual(flightOrigins({ travellers: ['b'] }, { ...members, z: { homeAirport: 'LAX' } }, config, 'z'), { options: ['LAX', 'BOS'], viewer: 'LAX' });
  assert.equal(originCity('JFK', trip, members, config), 'New York');
  assert.equal(originCity('BOS', trip, members, config), 'Boston');
});

test('useAltError: known reasons in words, anything else generic', () => {
  assert.equal(useAltError(new Error('alt-gone')), 'That suggestion was withdrawn.');
  assert.equal(useAltError(new TypeError('that place is not available any more')), 'That place is not available any more.');
  assert.equal(useAltError(new TypeError('those dates are not valid any more')), 'Those dates are not valid any more.');
  assert.equal(useAltError(new TypeError('that alternative has nothing to use')), 'That alternative has nothing to use.');
  assert.equal(useAltError(new TypeError('authorUid required')), 'Couldn’t switch this trip. Try again.');
  assert.equal(useAltError(new Error('network')), 'Couldn’t switch this trip. Try again.');
});

test('backAltError: only the missing-alternative TypeError reads as withdrawn', () => {
  assert.equal(backAltError(new TypeError('no such alternative')), 'That suggestion was withdrawn.');
  assert.equal(backAltError(new TypeError('on must be true or false')), null);
  assert.equal(backAltError({ code: 'permission_denied' }), null);
});

test('altPlaceUsable: no place, or a place still offered', () => {
  const places = [{ id: 'a' }, { id: 'b' }];
  assert.equal(altPlaceUsable({ destId: null }, places), true);
  assert.equal(altPlaceUsable({ destId: 'a' }, places), true);
  assert.equal(altPlaceUsable({ destId: 'hidden-one' }, places), false);
  assert.equal(altPlaceUsable({ destId: 'a' }, undefined), false);
});

import { researchModeFor } from '../src/ui/trip-logic.js';
test('researchModeFor: custom cities are draft-only, never researched', () => {
  assert.equal(researchModeFor({ destId: 'custom' }, { researchEnabled: true }), 'draft-only');
  assert.equal(researchModeFor({ destId: 'boston' }, { researchEnabled: true }), 'research');
  assert.equal(researchModeFor({ destId: 'boston' }, { researchEnabled: false }), 'draft-only');
  assert.equal(researchModeFor({ destId: 'boston' }, null), 'draft-only');
});
