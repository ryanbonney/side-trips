// Pure helpers shared by the Ideas, Find and Trip views. DOM-free so they run under node --test.
// Nothing here writes; the views call the store only on an explicit tap.
import { nightsBetween } from '../dates.js';
import { byId } from '../destinations.js';
import { computeBudget, formatRange } from '../budget.js';
import { pickBands, validateGuide } from '../guide.js';
import { isDate } from './calendar.js';
import { TIERS, STATUSES } from '../store.js';

// Allow-lists: anything used to build a class name or a label comes from these, never from data.
export { TIERS, STATUSES };
export const STATUS_LABEL = { idea: 'Idea', planned: 'Planned', booked: 'Booked', done: 'Done' };
export const TIER_LABEL = { shoestring: 'Shoestring', mid: 'Mid', comfort: 'Comfort' };
export const VOTES = [['up', '👍', 'Keen'], ['down', '👎', 'Not keen'], ['meh', '🤷', 'Not fussed']];
export const TAGS = ['beach', 'city', 'food', 'nightlife', 'nature', 'adventure', 'chill'];
export const SORTS = [['group', 'For the group'], ['cheapest', 'Cheapest'], ['closest', 'Closest']];
export const LINK_CATEGORIES = [['flights', 'Flights'], ['stays', 'Stays'], ['activities', 'Things to do'], ['ground', 'Ground transport']];
export const MAX_TRIP_NIGHTS = 60;
const RESEARCH_LABEL = { queued: 'Queued', researching: 'Researching', done: 'Ready', failed: 'Failed' };
const BUDGET_LINES = [['transport', 'Getting there'], ['stay', 'Stay'], ['food', 'Food'], ['activities', 'Activities'], ['nightlife', 'Nightlife']];

export const statusOf = (t) => (STATUSES.includes(t?.status) ? t.status : 'idea');
export const tierOf = (t, fallback = 'shoestring') => (TIERS.includes(t?.tier) ? t.tier : (TIERS.includes(fallback) ? fallback : 'shoestring'));
export const travellersOf = (t) => (Array.isArray(t?.travellers) ? t.travellers.filter((x) => typeof x === 'string' && x) : []);
export const tagsOf = (t) => (Array.isArray(t?.tags) ? t.tags.filter((x) => TAGS.includes(x)) : []);
export const hasDates = (t) => !!(t && isDate(t.start) && isDate(t.end) && t.end >= t.start);

/** Tapping the vote I already gave clears it (null); otherwise it becomes my vote. */
export function nextVote(current, tapped) {
  return current === tapped ? null : tapped;
}

/** My vote on one trip, or null. */
export function myVote(votes, uid, tripId) {
  const v = uid ? votes?.[uid]?.[tripId] : null;
  return VOTES.some(([k]) => k === v) ? v : null;
}

/** Counts of every person's vote on one trip; net = up − down. */
export function tally(votes, tripId) {
  const out = { up: 0, down: 0, meh: 0, net: 0 };
  for (const doc of Object.values(votes || {})) {
    const v = doc && typeof doc === 'object' ? doc[tripId] : null;
    if (v === 'up' || v === 'down' || v === 'meh') out[v] += 1;
  }
  out.net = out.up - out.down;
  return out;
}

/** Net votes summed over every trip to each destination (the finder's tie-break). */
export function votesByDest(trips, votes) {
  const out = {};
  for (const [id, t] of Object.entries(trips || {})) {
    if (!t || typeof t.destId !== 'string') continue;
    out[t.destId] = (out[t.destId] || 0) + tally(votes, id).net;
  }
  return out;
}

const created = (t) => (typeof t?.createdAt === 'string' ? t.createdAt : '');

/** Idea trips as [{ id, trip, dest, votes }], most net votes first, then most 👍, then newest. */
export function sortIdeas(trips, votes) {
  return Object.entries(trips || {})
    .filter(([, t]) => t && statusOf(t) === 'idea' && byId(t.destId))
    .map(([id, trip]) => ({ id, trip, dest: byId(trip.destId), votes: tally(votes, id) }))
    .sort((a, b) => b.votes.net - a.votes.net || b.votes.up - a.votes.up || created(b.trip).localeCompare(created(a.trip)));
}

/** Trips grouped by status, in status order: [{ status, label, items: [{ id, trip, dest }] }]. Empty groups dropped. */
export function groupTrips(trips) {
  const groups = STATUSES.map((status) => ({ status, label: STATUS_LABEL[status], items: [] }));
  for (const [id, trip] of Object.entries(trips || {})) {
    if (!trip || typeof trip !== 'object') continue;
    groups[STATUSES.indexOf(statusOf(trip))].items.push({ id, trip, dest: byId(trip.destId) || null });
  }
  for (const g of groups) {
    g.items.sort((a, b) => (hasDates(a.trip) ? a.trip.start : '9999').localeCompare(hasDates(b.trip) ? b.trip.start : '9999')
      || created(b.trip).localeCompare(created(a.trip)));
  }
  return groups.filter((g) => g.items.length);
}

const pad = (n) => String(n).padStart(2, '0');
const localIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The coming Friday–Sunday in local time: this week's if today is Friday, otherwise the next Friday. */
export function comingWeekend(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7));
  const start = localIso(d);
  d.setDate(d.getDate() + 2);
  return { start, end: localIso(d) };
}

/**
 * Checks a pair of date-input values before anything reaches the store or the date maths.
 * Returns a message to show, or null when fine. Without `required`, both blank is fine.
 */
export function checkDates(start, end, { required = false } = {}) {
  const a = typeof start === 'string' ? start.trim() : '';
  const b = typeof end === 'string' ? end.trim() : '';
  if (!a && !b) return required ? 'Pick a start and an end date.' : null;
  if (!a || !b) return required ? 'Pick a start and an end date.' : 'Pick both a start and an end date, or leave both blank.';
  if (!isDate(a) || !isDate(b)) return 'Those dates don’t look right. Use the date picker.';
  if (b < a) return 'The end date is before the start date.';
  if (nightsBetween(a, b) > MAX_TRIP_NIGHTS) return `That’s more than ${MAX_TRIP_NIGHTS} nights. Pick a shorter trip.`;
  return null;
}

/** "2h", "4h 5m", "45m". */
export function formatMins(m) {
  if (!Number.isFinite(m) || m < 0) return '';
  const h = Math.floor(m / 60); const r = Math.round(m % 60);
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}

export const nightsText = (n) => (n === 0 ? 'Day trip' : `${n} night${n === 1 ? '' : 's'}`);

/** Only a guide that passes validation (and is of the given kind) is used for bands or shown. */
export function validGuide(g, kind) {
  return g && g.kind === kind && validateGuide(g).ok ? g : null;
}

/** True when the trip's saved draft is valid and was made for the trip's current dates. */
export function draftFits(trip) {
  const d = validGuide(trip?.draft, 'draft');
  return !!(d && hasDates(trip) && d.forDates.start === trip.start && d.forDates.end === trip.end);
}

/** True when a guide exists for other dates than the trip's: the button then reads "Re-research for new dates". */
export function datesChanged(trip, guide) {
  return !!(guide && guide.forDates && hasDates(trip)
    && (guide.forDates.start !== trip.start || guide.forDates.end !== trip.end));
}

export function researchButtonLabel(trip, guide) {
  return datesChanged(trip, guide) ? 'Re-research for new dates' : 'Research this trip';
}

/** 'Queued' | 'Researching' | 'Ready' | 'Failed' | null from a research request. */
export function researchLabel(request) {
  return RESEARCH_LABEL[request?.state] || null;
}

export const researchOpen = (request) => request?.state === 'queued' || request?.state === 'researching';

export const DELETE_BLOCKED = 'Research is running for this trip — try again once it finishes';

/** Why a trip can't be deleted right now (research still open), or null. */
export function deleteBlockReason(request) {
  return researchOpen(request) ? DELETE_BLOCKED : null;
}

/** A guide's free-text price, labelled as a hint. Never parsed or reformatted. '' when absent. */
export function priceHint(price) {
  return typeof price === 'string' && price.trim() ? `Price hint: ${price}` : '';
}

/** "Researched 19 Nov 2026" / "Draft 19 Nov 2026" from generatedAt (Sydney time); kind only when the date is unreadable. */
export function guideHeader(guide) {
  const kind = guide?.kind === 'researched' ? 'Researched' : 'Draft';
  const t = typeof guide?.generatedAt === 'string' ? Date.parse(guide.generatedAt) : NaN;
  if (Number.isNaN(t)) return kind;
  const date = new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Sydney' });
  return `${kind} ${date}`;
}

/**
 * The budget box: per-person ranges for one trip. Bands: researched beats draft beats the
 * destination's estimate (pickBands). 0 nights shows "No stay (day trip)" rather than "about $0".
 */
export function budgetSummary({ dest, tier, nights, travellers, draft = null, researched = null }) {
  const t = TIERS.includes(tier) ? tier : 'shoestring';
  const n = Number.isInteger(nights) && nights >= 0 ? nights : dest.minNights;
  const people = Number.isInteger(travellers) && travellers >= 1 ? travellers : 1;
  const bands = pickBands(dest, draft, researched)[t];
  const b = computeBudget({ bands, tier: t, nights: n, travellers: people });
  const source = researched && bands === researched.bands?.[t] ? 'researched guide'
    : draft && bands === draft.bands?.[t] ? 'draft guide' : 'built-in estimate';
  return {
    rows: BUDGET_LINES.map(([key, label]) => ({
      key, label, text: key === 'stay' && n === 0 ? 'No stay (day trip)' : formatRange(b.lines[key]),
    })),
    total: formatRange(b.total),
    stayModel: n === 0 ? null : b.stayModel,
    nights: n,
    travellers: people,
    source,
  };
}

/** Booking links grouped by category in a fixed order: [{ category, label, links }]. */
export function groupLinks(links) {
  return LINK_CATEGORIES
    .map(([category, label]) => ({ category, label, links: (links || []).filter((l) => l.category === category) }))
    .filter((g) => g.links.length);
}
