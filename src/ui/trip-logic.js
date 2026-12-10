// Pure helpers shared by the Ideas, Find and Trip views. DOM-free so they run under node --test.
// Nothing here writes; the views call the store only on an explicit tap.
import { nightsBetween } from '../dates.js';
import { byId } from '../destinations.js';
import { computeBudget, formatRange } from '../budget.js';
import { pickBands, validateGuide } from '../guide.js';
import { isDate, shortDate } from './calendar.js';
import { normaliseAirport } from '../config.js';
import { TIERS, STATUSES } from '../store.js';
import { TAGS, CUSTOM_ID, resolveTripPlace, validateCustomPlace, validateDestination } from '../places.js';

// Allow-lists: anything used to build a class name or a label comes from these, never from data.
export { TIERS, STATUSES };
export const STATUS_LABEL = { idea: 'Idea', planned: 'Planned', booked: 'Booked', done: 'Done' };
export const TIER_LABEL = { shoestring: 'Shoestring', mid: 'Mid', comfort: 'Comfort' };
export const VOTES = [['up', 'I\'m down'], ['down', 'Not down'], ['alt', 'Suggest something else']];
/** Legacy stored vote, shown only as a read-only count. Never written. */
export const LEGACY_MEH_LABEL = 'Not fussed';
export { TAGS };
export const SORTS = [['group', 'For the group'], ['cheapest', 'Cheapest'], ['closest', 'Closest']];
export const LINK_CATEGORIES = [['flights', 'Flights'], ['stays', 'Stays'], ['activities', 'Things to do'], ['ground', 'Ground transport']];
export const MAX_TRIP_NIGHTS = 60;
export const NO_ESTIMATE = 'No estimate yet — see the booking links';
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

/** Counts of every person's vote on one trip (legacy 'meh' in meh); net = up − down. */
export function tally(votes, tripId) {
  const out = { up: 0, down: 0, alt: 0, meh: 0, net: 0 };
  for (const doc of Object.values(votes || {})) {
    const v = doc && typeof doc === 'object' ? doc[tripId] : null;
    if (v === 'up' || v === 'down' || v === 'alt' || v === 'meh') out[v] += 1;
  }
  out.net = out.up - out.down;
  return out;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Everyone's alternative for one trip: [{ author, alt, backers: [uid] }], most backers first, then oldest. */
export function altsFor(state, tripId) {
  const backs = state?.backs || {};
  const out = [];
  for (const [author, doc] of Object.entries(state?.alts || {})) {
    const alt = isObj(doc) ? doc[tripId] : null;
    if (!isObj(alt)) continue;
    const key = `${tripId}:${author}`;
    const backers = Object.entries(backs).filter(([, b]) => isObj(b) && b[key] === true).map(([uid]) => uid);
    out.push({ author, alt, backers });
  }
  const at = (x) => (typeof x.alt.createdAt === 'string' ? x.alt.createdAt : '');
  return out.sort((a, b) => b.backers.length - a.backers.length || at(a).localeCompare(at(b)));
}

/** '4 down · 1 not down · 2 alternatives'; zero parts left out; '' when there is nothing. */
export function voteSummary(t, altCount = 0) {
  const n = (x) => (Number.isInteger(x) && x > 0 ? x : 0);
  const parts = [];
  if (n(t?.up)) parts.push(`${n(t.up)} down`);
  if (n(t?.down)) parts.push(`${n(t.down)} not down`);
  if (n(altCount)) parts.push(`${n(altCount)} alternative${n(altCount) === 1 ? '' : 's'}`);
  return parts.join(' · ');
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

/**
 * Idea trips as [{ id, trip, dest, votes }], most net votes first, then most "I'm down", then newest.
 * placeById resolves destinations (pass ctx.placeById); it defaults to the built-in Sydney list.
 * resolve(trip) gives each trip's place; by default a custom trip's own place, else placeById(destId).
 */
export function sortIdeas(trips, votes, placeById = byId, resolve = (t) => resolveTripPlace(t, placeById)) {
  return Object.entries(trips || {})
    .filter(([, t]) => t && statusOf(t) === 'idea')
    .map(([id, trip]) => ({ id, trip, dest: resolve(trip) || null, votes: tally(votes, id) }))
    .filter((x) => x.dest)
    .sort((a, b) => b.votes.net - a.votes.net || b.votes.up - a.votes.up || created(b.trip).localeCompare(created(a.trip)));
}

/** Trips grouped by status, in status order: [{ status, label, items: [{ id, trip, dest }] }]. Empty groups dropped. */
export function groupTrips(trips, placeById = byId, resolve = (t) => resolveTripPlace(t, placeById)) {
  const groups = STATUSES.map((status) => ({ status, label: STATUS_LABEL[status], items: [] }));
  for (const [id, trip] of Object.entries(trips || {})) {
    if (!trip || typeof trip !== 'object') continue;
    groups[STATUSES.indexOf(statusOf(trip))].items.push({ id, trip, dest: resolve(trip) || null });
  }
  for (const g of groups) {
    g.items.sort((a, b) => (hasDates(a.trip) ? a.trip.start : '9999').localeCompare(hasDates(b.trip) ? b.trip.start : '9999')
      || created(b.trip).localeCompare(created(a.trip)));
  }
  return groups.filter((g) => g.items.length);
}

/** The calendar's "My trips": trips I'm going on or suggested. {} without an id. */
export function myTripsFilter(trips, uid) {
  if (!uid) return {};
  return Object.fromEntries(Object.entries(trips || {})
    .filter(([, t]) => t && typeof t === 'object' && (travellersOf(t).includes(uid) || t.createdBy === uid)));
}

/** Destination ids used by any trip or any alternative. Such places are hidden, never deleted. Custom places don't count. */
export function placesInUse(trips, alts) {
  const out = new Set();
  for (const t of Object.values(trips || {})) if (t && typeof t.destId === 'string') out.add(t.destId);
  out.delete(CUSTOM_ID);
  // An alternative only counts while its trip exists.
  for (const doc of Object.values(alts || {})) {
    if (!isObj(doc)) continue;
    for (const [tripId, a] of Object.entries(doc)) if (isObj(a) && typeof a.destId === 'string' && a.destId !== CUSTOM_ID && isObj(trips?.[tripId])) out.add(a.destId);
  }
  return out;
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

/** 'research' or 'draft-only'. Typed-in cities can't be researched (the writer can't resolve destId 'custom'). */
export const researchModeFor = (trip, config) => (config?.researchEnabled === true && trip?.destId !== 'custom' ? 'research' : 'draft-only');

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

/**
 * "Researched 19 Nov 2026" / "Draft 19 Nov 2026" from generatedAt, in the viewer's own time zone
 * (timeZone is for tests); kind only when the date is unreadable.
 */
export function guideHeader(guide, timeZone = undefined) {
  const kind = guide?.kind === 'researched' ? 'Researched' : 'Draft';
  const t = typeof guide?.generatedAt === 'string' ? Date.parse(guide.generatedAt) : NaN;
  if (Number.isNaN(t)) return kind;
  const date = new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', ...(timeZone ? { timeZone } : {}) });
  return `${kind} ${date}`;
}

/**
 * The budget box: per-person ranges for one trip. Bands: researched beats draft beats the
 * destination's estimate (pickBands). 0 nights shows "No stay (day trip)" rather than "about $0".
 */
export function budgetSummary({ dest, tier, nights, travellers, draft = null, researched = null, currency = 'AUD', viewerAirport = null, homeAirport = null, guide = null }) {
  const t = TIERS.includes(tier) ? tier : 'shoestring';
  const n = Number.isInteger(nights) && nights >= 0 ? nights : (Number.isInteger(dest?.minNights) ? dest.minNights : 1);
  const people = Number.isInteger(travellers) && travellers >= 1 ? travellers : 1;
  // A typed-in city without estimates: use a guide's bands if there are any, else say so.
  let bands = pickBands({ ...dest, bands: isObj(dest?.bands) ? dest.bands : {} }, draft, researched)[t];
  if (!bands) return { rows: [], total: NO_ESTIMATE, noEstimate: true };
  const source = researched && bands === researched.bands?.[t] ? 'researched guide'
    : draft && bands === draft.bands?.[t] ? 'draft guide' : 'built-in estimate';
  // A traveller flying from elsewhere: use guide options priced for their airport, else leave getting there out.
  const away = !!(viewerAirport && homeAirport && viewerAirport !== homeAirport);
  let noTransport = false;
  if (away) {
    const mine = (Array.isArray(guide?.gettingThere) ? guide.gettingThere : [])
      .filter((o) => o && o.from === viewerAirport && Array.isArray(o.priceRange) && o.priceRange.length === 2 && o.priceRange.every(Number.isFinite));
    if (mine.length) {
      bands = { ...bands, transport: [Math.min(...mine.map((o) => o.priceRange[0])), Math.max(...mine.map((o) => o.priceRange[1]))] };
    } else noTransport = true;
  }
  const b = computeBudget({ bands, tier: t, nights: n, travellers: people });
  if (noTransport) {
    b.total = [b.total[0] - b.lines.transport[0], b.total[1] - b.lines.transport[1]];
  }
  const fmt = (r) => formatRange(r, currency);
  return {
    rows: BUDGET_LINES.map(([key, label]) => ({
      key, label,
      text: key === 'stay' && n === 0 ? 'No stay (day trip)'
        : key === 'transport' && noTransport ? `From ${viewerAirport}: see flight links` : fmt(b.lines[key]),
    })),
    total: fmt(b.total) + (noTransport ? ' excl. getting there' : ''),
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

// ---- Alternatives ("Suggest something else") and per-person airports ----

export const NOTE_MAX = 280;

/** 'Portland, Fri, 12 Feb – Sun, 14 Feb' / 'Portland' / 'Fri, 12 Feb – Sun, 14 Feb'. placeName null = not on the list. */
export function altProposal(alt, placeName) {
  if (!alt || typeof alt !== 'object') return '';
  const parts = [];
  const custom = alt.destId === CUSTOM_ID && validateCustomPlace(alt.place).ok ? alt.place.name : null;
  if (alt.destId != null) parts.push(custom || (alt.destId === CUSTOM_ID ? null : placeName) || 'a place that isn’t on the list');
  if (isDate(alt.start) && isDate(alt.end)) parts.push(alt.start === alt.end ? shortDate(alt.start) : `${shortDate(alt.start)} – ${shortDate(alt.end)}`);
  return parts.join(', ');
}

/** Who would go for an alternative: its author first (counted as a backer), then each backer once. */
export function altBackerIds(entry) {
  return [...new Set([entry?.author, ...(Array.isArray(entry?.backers) ? entry.backers : [])].filter((x) => typeof x === 'string' && x))];
}

/** "Use this" is offered to the trip's suggester and the planner owner only. */
/**
 * Who may change a trip: its proposer (owner, from where the store found it). Older trips
 * (legacy) are owner-only by the db rules. The planner owner never edits someone else's trip.
 */
export function canEditTrip(trip, uid, isOwner) {
  if (!uid || !trip) return false;
  if (trip.legacy === true) return isOwner === true;
  return typeof trip.owner === 'string' && trip.owner === uid;
}

/** Who may remove a trip: whoever may edit it, and the planner owner (to tidy up). */
export function canDeleteTrip(trip, uid, isOwner) {
  return canEditTrip(trip, uid, isOwner) || (isOwner === true && !!uid && !!trip);
}

/** "Use this" changes the trip, so it follows canEditTrip. */
export function canUseAlt(trip, uid, isOwner) {
  return canEditTrip(trip, uid, isOwner);
}

/** The Suggest-something-else form: a message to show, or null when it can be saved. */
export function checkAlt({ start, end, destId, note } = {}) {
  const dated = !!(String(start || '').trim() || String(end || '').trim());
  if (!dated && !destId) return 'Pick new dates, another place, or both.';
  const p = checkDates(start, end);
  if (p) return p;
  if (typeof note === 'string' && note.trim().length > NOTE_MAX) return `Keep the note to ${NOTE_MAX} characters.`;
  return null;
}

const airportOfMember = (m, config) => normaliseAirport(m?.homeAirport) || normaliseAirport(config?.homeAirport) || '';

/** Each traveller's airport (their own, else the planner's), distinct, in traveller order. */
export function travellerAirports(trip, members, config) {
  return [...new Set(travellersOf(trip).map((id) => airportOfMember(members?.[id], config)).filter(Boolean))];
}

/** The "Flights from" picker: the viewer's airport first (the default), then every traveller's. */
export function flightOrigins(trip, members, config, viewerUid) {
  const viewer = airportOfMember(viewerUid ? members?.[viewerUid] : null, config) || null;
  const options = [...new Set([viewer, ...travellerAirports(trip, members, config)].filter(Boolean))];
  return { options, viewer };
}

/** The city for an origin airport: the first traveller flying from it who gave a home city, else the planner's. */
export function originCity(airport, trip, members, config) {
  for (const id of travellersOf(trip)) {
    const m = members?.[id];
    const city = typeof m?.homeCity === 'string' ? m.homeCity.trim() : '';
    if (city && airportOfMember(m, config) === airport) return city;
  }
  return typeof config?.homeCity === 'string' ? config.homeCity : '';
}

/** Where links search from: the airport (or null) and a city, falling back to the planner's home city. */
export function originFor(airport, trip, members, config) {
  return { airport: airport || null, city: airport ? originCity(airport, trip, members, config) : (typeof config?.homeCity === 'string' ? config.homeCity : '') };
}

// The store's own reasons a "Use this" can be refused (store.useAlt), shown as written.
const USE_ALT_REASONS = ['those dates are not valid any more', 'that place is not available any more', 'that alternative has nothing to use'];
export const USE_ALT_FAILED = 'Couldn’t switch this trip. Try again.';
const WITHDRAWN = 'That suggestion was withdrawn.';

/** Inline words for a failed "Use this": a known reason, else a generic line. Never echoes other error text. */
export function useAltError(e) {
  if (e instanceof Error && e.message === 'alt-gone') return WITHDRAWN;
  if (e instanceof TypeError && USE_ALT_REASONS.includes(e.message)) return `${e.message[0].toUpperCase()}${e.message.slice(1)}.`;
  return USE_ALT_FAILED;
}

/** Inline words for a failed "I'd go for this": only the store's missing-alternative refusal; else null (report it). */
export function backAltError(e) {
  return e instanceof TypeError && e.message === 'no such alternative' ? WITHDRAWN : null;
}

/** True when an alternative has no place, a valid typed-in place, or a place still offered in this planner (not hidden or deleted). */
export function altPlaceUsable(alt, places) {
  if (alt?.destId == null) return true;
  if (alt.destId === CUSTOM_ID) return validateCustomPlace(alt.place).ok;
  return Array.isArray(places) && places.some((p) => p && p.id === alt.destId);
}

/**
 * Right after Add to places the trip points at the new id before placeById knows it. justAdded =
 * { tripId, newId, place }. Returns the copied place to show meanwhile (or null), and whether to keep justAdded.
 */
export function pendingPlace(tripId, trip, justAdded, placeById) {
  if (!justAdded) return { place: null, keep: false };
  if (justAdded.tripId !== tripId || trip?.destId !== justAdded.newId) return { place: null, keep: true };
  if (typeof placeById === 'function' && placeById(justAdded.newId)) return { place: null, keep: false };
  return { place: justAdded.place, keep: true };
}

/** A typed-in city as a planner destination body for addDestination, or null unless it has full estimates. */
export function destinationFromCustom(place, currency) {
  if (!validateCustomPlace(place).ok) return null;
  const cur = typeof place.currency === 'string' ? place.currency : (typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : undefined);
  const d = {
    name: place.name, region: place.region, searchName: place.searchName,
    iata: place.iata ?? null, ground: place.ground ?? null, travelMins: place.travelMins, minNights: place.minNights,
    tags: Array.isArray(place.tags) ? [...place.tags] : [], bands: place.bands,
  };
  if (cur) d.currency = cur;
  return validateDestination(d).ok ? JSON.parse(JSON.stringify(d)) : null;
}
