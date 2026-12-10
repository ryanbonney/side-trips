// Shared store over the Artifact `db` capability (docs/contract/db.d.ts), plus its access rules.
// Suggests, never decides: nothing here writes on its own. Every write is one explicit method
// call made by a user action. Watching never writes.
// Guides are read-only from the page. Only the research writer (owner) fills them.
// Trips belong to whoever proposed them: plans/<uid>/trips/<id>, writable only by that person (and
// by the planner owner, who uses it only to remove one). Who's going is each person's own record,
// going/<uid> = { <tripId>: true | false }. Trips saved before this live at trips/<id>, which the
// rules make owner-only; they are still read, voted on and researched, and never moved.
import { UNSW_2027, DEFAULT_RANGE, daysIn, nightsBetween } from './dates.js';
import { validateSchedule, cleanClasses, freeByDefault } from './schedule.js';
import { validateGuide, TIERS } from './guide.js';
import { normaliseAirport } from './config.js';
import { validateDestination, makeDestId, validateCustomPlace, cleanCustomPlace, CUSTOM_ID, cleanCoords } from './places.js';

export const DB_RULES = [
  { path: 'settings', read: 'view', write: 'admin' },
  { path: 'members', read: 'view', write: 'owner' }, { path: 'members/{self}', read: 'view', write: 'interact' },
  { path: 'availability', read: 'view', write: 'owner' }, { path: 'availability/{self}', read: 'view', write: 'interact' },
  { path: 'votes', read: 'view', write: 'owner' }, { path: 'votes/{self}', read: 'view', write: 'interact' },
  { path: 'trips', read: 'view', write: 'owner' },
  { path: 'plans', read: 'view', write: 'owner' }, { path: 'plans/{self}', read: 'view', write: 'interact' },
  { path: 'going', read: 'view', write: 'owner' }, { path: 'going/{self}', read: 'view', write: 'interact' },
  { path: 'research', read: 'view', write: 'interact' },
  { path: 'guides', read: 'view', write: 'owner' },
  { path: 'destinations', read: 'view', write: 'owner' },
  { path: 'alts', read: 'view', write: 'owner' }, { path: 'alts/{self}', read: 'view', write: 'interact' },
  { path: 'backs', read: 'view', write: 'owner' }, { path: 'backs/{self}', read: 'view', write: 'interact' },
  { path: 'schedules', read: 'view', write: 'owner' }, { path: 'schedules/{self}', read: 'view', write: 'interact' },
];

// Defaults come from code constants. They are never written to the db as a seed.
export const DEFAULT_SETTINGS = Object.freeze({
  start: DEFAULT_RANGE.start, end: DEFAULT_RANGE.end, periods: UNSW_2027, defaultTier: 'shoestring', home: 'SYD',
});

const COLLECTIONS = ['settings', 'members', 'availability', 'votes', 'trips', 'research', 'guides', 'destinations', 'alts', 'backs', 'schedules', 'going'];
const SETTINGS_ID = 'main';
const LOAD_TIMEOUT_MS = 10000;
export const STATUSES = ['idea', 'planned', 'booked', 'done'];
export { TIERS };
// Stored votes. Legacy 'meh' may still be in the db and is read (counted) but never written.
const VOTES = ['up', 'down', 'alt'];
const NOTE_MAX = 280;
// travellers is set once, to the proposer, by addTrip; after that who's going lives in going/<uid>.
const TRIP_KEYS = ['destId', 'start', 'end', 'status', 'tier', 'tags', 'note', 'place'];
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const SETTINGS_KEYS = ['start', 'end', 'periods', 'defaultTier', 'home', 'setupDone', 'plannerName', 'ownerName', 'homeCity', 'homeAirport', 'currency', 'researchEnabled', 'builtInPlaces', 'homeLat', 'homeLng'];
const ME_KEYS = ['displayName', 'homeCity', 'homeAirport'];
const OPEN_RESEARCH = ['queued', 'researching'];
const PERIOD_KINDS = ['break', 'holiday', 'exams', 'busy', 'study', 'teaching', 'orientation'];
const SETUP_MAX_DAYS = 400;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nowIso = () => new Date().toISOString();

function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
const same = (a, b) => canon(a) === canon(b);

function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// Both dates or neither. Throws TypeError for a malformed date, RangeError for end before start.
function checkRange(start, end, { allowNull }) {
  if (allowNull && start == null && end == null) return;
  if (!isDate(start) || !isDate(end)) throw new TypeError('start and end must both be YYYY-MM-DD dates');
  nightsBetween(start, end);
}

const strArray = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');

function checkTripFields(t) {
  // Existence is checked in the UI: the destination may be a built-in or a planner-database doc.
  checkDestId(t.destId);
  checkPlace(t.destId, t.place);
  checkRange(t.start, t.end, { allowNull: true });
  if (!STATUSES.includes(t.status)) throw new TypeError(`bad status: ${t.status}`);
  if (!TIERS.includes(t.tier)) throw new TypeError(`bad tier: ${t.tier}`);
  if (!strArray(t.travellers)) throw new TypeError('travellers must be a list of user ids');
  if (!strArray(t.tags)) throw new TypeError('tags must be a list of strings');
  if (t.note != null) checkNote(t.note);
}

function checkNote(note) {
  if (typeof note !== 'string') throw new TypeError('note must be text');
  if (note.trim().length > NOTE_MAX) throw new TypeError(`note must be at most ${NOTE_MAX} characters`);
  return note.trim();
}

const checkDestId = (id) => {
  if (typeof id !== 'string' || !id || id.length > 80) throw new TypeError('destId must be 1-80 characters');
};

// destId 'custom' needs a valid per-trip place; any other destId must have none.
function checkPlace(destId, place) {
  if (destId === CUSTOM_ID) {
    const v = validateCustomPlace(place);
    if (!v.ok) throw new TypeError(`custom place: ${v.errors[0]}`);
  } else if (place != null) throw new TypeError('place is only for custom trips');
}

// Breaks and time off: each { name 1-60, start, end (on or after start), kind }. Returns clean copies.
function checkPeriods(list) {
  if (!Array.isArray(list)) throw new TypeError('periods must be a list');
  return list.map((p, i) => {
    if (!isObj(p)) throw new TypeError(`period ${i + 1} must be an object`);
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    if (!name || name.length > 60) throw new TypeError(`period ${i + 1}: name must be 1-60 characters`);
    if (!isDate(p.start) || !isDate(p.end)) throw new TypeError(`period ${i + 1}: dates must be YYYY-MM-DD`);
    if (p.end < p.start) throw new TypeError(`period ${i + 1}: end before start`);
    if (!PERIOD_KINDS.includes(p.kind)) throw new TypeError(`period ${i + 1}: bad kind`);
    return { name, start: p.start, end: p.end, kind: p.kind };
  });
}

function checkSpan(start, end) {
  if (nightsBetween(start, end) > SETUP_MAX_DAYS) throw new TypeError(`dates can cover at most ${SETUP_MAX_DAYS} days`);
}

// The planner fields an owner may change after setup, checked and normalised. Only keys present are touched.
function cleanSettingsPatch(patch) {
  const out = { ...patch };
  const text = (k, min, max) => {
    if (!(k in patch)) return;
    if (typeof patch[k] !== 'string') throw new TypeError(`${k} must be text`);
    const t = patch[k].trim();
    if (t.length < min || t.length > max) throw new TypeError(`${k} must be ${min}-${max} characters`);
    out[k] = t;
  };
  text('plannerName', 1, 40);
  text('ownerName', 0, 40);
  text('homeCity', 1, 80);
  // Home coordinates: a number pair in range, or null to clear (both go together).
  if ('homeLat' in patch || 'homeLng' in patch) {
    const cleared = patch.homeLat === null && patch.homeLng === null;
    if (!cleared && !cleanCoords({ lat: patch.homeLat, lng: patch.homeLng })) throw new TypeError('homeLat and homeLng must be a coordinate pair or both null');
  }
  if ('homeAirport' in patch && patch.homeAirport !== null) {
    const a = normaliseAirport(patch.homeAirport);
    if (!a) throw new TypeError('homeAirport must be a 3-letter airport code or null');
    out.homeAirport = a;
  }
  if ('currency' in patch) {
    const c = typeof patch.currency === 'string' ? patch.currency.trim().toUpperCase() : '';
    if (!/^[A-Z]{3}$/.test(c)) throw new TypeError('currency must be 3 letters');
    out.currency = c;
  }
  for (const k of ['setupDone', 'researchEnabled', 'builtInPlaces']) if (k in patch && typeof patch[k] !== 'boolean') throw new TypeError(`${k} must be true or false`);
  if ('periods' in patch) out.periods = checkPeriods(patch.periods);
  return out;
}

function emptyState() {
  return {
    settings: { ...DEFAULT_SETTINGS },
    members: {}, availability: {}, votes: {}, trips: {}, research: {}, guides: {}, destinations: {}, alts: {}, backs: {}, schedules: {}, going: {},
  };
}

// members: an array of user ids, or a members Record (its keys are used). Defaults to
// state.members. Free on a date = override 'free', or no override and freeByDefault with that
// member's class schedule (state.schedules[uid]); without a schedule that is isFreeByDefault.
export function freeCountByDate(state, periods, members = state.members || {}) {
  const memberIds = Array.isArray(members) ? members : Object.keys(members || {});
  const s = state.settings || DEFAULT_SETTINGS;
  const out = {};
  for (const date of daysIn(s.start, s.end)) {
    let n = 0;
    for (const uid of memberIds) {
      const o = state.availability?.[uid]?.overrides?.[date];
      if (o === 'free' || (o === undefined && freeByDefault(date, periods, state.schedules?.[uid]))) n += 1;
    }
    out[date] = n;
  }
  return out;
}

const DEST_KEYS = ['name', 'region', 'country', 'iata', 'ground', 'travelMins', 'minNights', 'tags', 'searchName', 'bands', 'currency', 'hidden', 'lat', 'lng'];
const ID_RE = /^[a-z0-9-]{1,80}$/;
const checkId = (id) => { if (typeof id !== 'string' || !ID_RE.test(id)) throw new TypeError('bad destination id'); };
const randomSuffix = () => {
  const b = new Uint8Array(4);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => (x % 36).toString(36)).join('');
};

export function createStore(db, userId, { rand = randomSuffix } = {}) {
  const readOnly = !db || !userId;
  const listeners = new Set();
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, {}]));
  const done = Object.fromEntries(COLLECTIONS.map((c) => [c, false])); // confirmed or errored
  const failed = Object.fromEntries(COLLECTIONS.map((c) => [c, false]));
  let unsubs = null;
  let timer = null;
  // Each person's trips: plans/<uid>/trips, one listener per person, added as people show up.
  const plans = {}; // uid -> { tripId: body }
  const planDone = {};
  const planFailed = {};
  const planUnsubs = new Map();
  let timedOut = false;
  const queues = new Map();

  // Going: base list (the trip's own travellers, i.e. its proposer or an older trip's list), plus
  // everyone whose going record says true, minus anyone whose says false. Never empty: if that
  // leaves nobody, the base list stands.
  function travellersFor(id, t, owner) {
    const base = strArray(t.travellers) && t.travellers.length ? t.travellers : (owner ? [owner] : []);
    const set = new Set(base);
    for (const [uid, g] of Object.entries(data.going)) {
      if (!isObj(g)) continue;
      if (g[id] === true) set.add(uid);
      else if (g[id] === false) set.delete(uid);
    }
    return set.size ? [...set] : [...base];
  }

  // One map of every trip: older ones (legacy: true) first, then each person's (owner: <uid>).
  // A repeated id keeps the first one found.
  function allTrips() {
    const out = {};
    for (const [id, t] of Object.entries(data.trips)) if (isObj(t)) out[id] = { ...t, legacy: true, travellers: travellersFor(id, t, null) };
    for (const uid of Object.keys(plans).sort()) {
      for (const [id, t] of Object.entries(plans[uid])) {
        if (isObj(t) && !(id in out)) out[id] = { ...t, owner: uid, travellers: travellersFor(id, t, uid) };
      }
    }
    return out;
  }

  const plansDone = () => Object.values(planDone).every(Boolean);

  function snapshotState() {
    const s = emptyState();
    for (const c of COLLECTIONS) if (c !== 'settings') s[c] = { ...data[c] };
    s.trips = allTrips();
    const stored = data.settings[SETTINGS_ID];
    if (stored) s.settings = { ...DEFAULT_SETTINGS, ...stored };
    const allDone = COLLECTIONS.every((c) => done[c]) && plansDone();
    const anyFailed = COLLECTIONS.some((c) => failed[c]) || Object.values(planFailed).some(Boolean);
    s.loading = !!db && !allDone && !timedOut;
    s.couldntLoad = anyFailed || (timedOut && !allDone);
    // Whether settings/main exists, once the settings collection is confirmed. The setup gate
    // must not guess from the merged defaults (they say home 'SYD').
    s.settingsStatus = stored ? 'found' : (db && done.settings && !failed.settings ? 'absent' : 'unknown');
    return s;
  }

  // One throwing listener must not stop the others from getting the state.
  function deliver(cb, s) {
    try { cb(s); } catch (e) {
      if (typeof globalThis.reportError === 'function') globalThis.reportError(e); else console.error(e);
    }
  }
  const emit = () => { const s = snapshotState(); for (const cb of listeners) deliver(cb, s); };

  function settle() {
    if (timer && COLLECTIONS.every((c) => done[c]) && plansDone()) { clearTimeout(timer); timer = null; }
  }

  // Once per person, for the life of the watch: me, every member, and anyone with a vote or a
  // going record (so a trip proposed before joining still shows).
  function watchPlan(uid) {
    if (typeof uid !== 'string' || !UID_RE.test(uid) || planUnsubs.has(uid)) return;
    planDone[uid] = false;
    planFailed[uid] = false;
    planUnsubs.set(uid, db.collection(`plans/${uid}/trips`).onSnapshot((snap) => {
      const next = {};
      for (const d of snap.docs) if (d.exists) next[d.id] = d.data();
      plans[uid] = next;
      if (!snap.metadata.fromCache) planDone[uid] = true;
      settle();
      emit();
    }, () => {
      planFailed[uid] = true;
      planDone[uid] = true;
      settle();
      emit();
    }));
  }
  const PEOPLE = ['members', 'votes', 'going'];

  function subscribe() {
    timedOut = false;
    timer = setTimeout(() => { timer = null; timedOut = true; emit(); }, LOAD_TIMEOUT_MS);
    // Once per collection, for the life of the watch. Never re-subscribed from a snapshot or render.
    if (userId) watchPlan(userId);
    unsubs = COLLECTIONS.map((c) => db.collection(c).onSnapshot((snap) => {
      const next = {};
      for (const d of snap.docs) if (d.exists) next[d.id] = d.data();
      data[c] = next;
      if (PEOPLE.includes(c)) for (const uid of Object.keys(next)) watchPlan(uid);
      if (!snap.metadata.fromCache) done[c] = true;
      settle();
      emit();
    }, () => {
      failed[c] = true;
      done[c] = true;
      settle();
      emit();
    }));
  }

  function unsubscribe() {
    if (unsubs) unsubs.forEach((u) => u());
    unsubs = null;
    for (const u of planUnsubs.values()) u();
    planUnsubs.clear();
    for (const k of Object.keys(planDone)) { delete planDone[k]; delete planFailed[k]; delete plans[k]; }
    if (timer) { clearTimeout(timer); timer = null; }
    for (const c of COLLECTIONS) { done[c] = false; failed[c] = false; }
  }

  function watchAll(cb) {
    listeners.add(cb);
    if (db && !unsubs) subscribe();
    deliver(cb, snapshotState());
    return () => {
      if (!listeners.delete(cb)) return;
      if (listeners.size === 0 && unsubs) unsubscribe();
    };
  }

  // Latest body of one document. Use the live snapshot only when it is confirmed (fromCache:false)
  // and its listener is still alive; otherwise (cached copy, dead listener, not watching) read once.
  async function readDoc(c, id) {
    if (unsubs && done[c] && !failed[c]) return data[c][id];
    const snap = await db.doc(`${c}/${id}`).get();
    return snap.exists ? snap.data() : undefined;
  }

  // Where a trip lives: { path, base, owner } for a person's trip, { path, base, legacy: true } for
  // an older one, or null. Uses the live data when it is confirmed; otherwise reads my own and the
  // older place once (someone else's trip can only be found through the live data).
  async function readTrip(tripId) {
    if (unsubs && done.trips && !failed.trips) {
      if (data.trips[tripId]) return { path: `trips/${tripId}`, base: data.trips[tripId], legacy: true };
    } else {
      const snap = await db.doc(`trips/${tripId}`).get();
      if (snap.exists) return { path: `trips/${tripId}`, base: snap.data(), legacy: true };
    }
    for (const uid of Object.keys(plans).sort()) {
      if (planDone[uid] && !planFailed[uid] && plans[uid][tripId]) return { path: `plans/${uid}/trips/${tripId}`, base: plans[uid][tripId], owner: uid };
    }
    if (userId && !(planDone[userId] && !planFailed[userId])) {
      const snap = await db.doc(`plans/${userId}/trips/${tripId}`).get();
      if (snap.exists) return { path: `plans/${userId}/trips/${tripId}`, base: snap.data(), owner: userId };
    }
    return null;
  }

  // Only the proposer changes a person's trip. Older trips are left to the db rules (owner-only).
  async function myTrip(tripId) {
    const loc = await readTrip(tripId);
    if (!loc) throw new Error('no-such-trip');
    if (!loc.legacy && loc.owner !== userId) throw new Error('not-yours');
    return loc;
  }

  // One write at a time per document: each job awaits the previous one to the same path.
  function serial(path, job) {
    const prev = queues.get(path) || Promise.resolve();
    const p = prev.catch(() => {}).then(job);
    queues.set(path, p);
    return p;
  }

  const guard = (fn) => async (...args) => {
    if (readOnly) throw new Error('read-only');
    return fn(...args);
  };

  // Validates every key before anything is written. Returns the fields to set and the ones to remove.
  function checkMe(patch) {
    if (!isObj(patch)) throw new TypeError('patch must be an object');
    const bad = Object.keys(patch).filter((k) => !ME_KEYS.includes(k));
    if (bad.length) throw new TypeError(`not editable: ${bad.join(', ')}`);
    const set = {};
    const remove = [];
    const text = (k, max) => {
      const v = patch[k];
      if (v == null) { remove.push(k); return; }
      if (typeof v !== 'string') throw new TypeError(`${k} must be text`);
      const t = v.trim();
      if (t.length > max) throw new TypeError(`${k} must be at most ${max} characters`);
      if (t) set[k] = t; else remove.push(k);
    };
    if ('displayName' in patch) text('displayName', 40);
    if ('homeCity' in patch) text('homeCity', 80);
    if ('homeAirport' in patch) {
      const v = patch.homeAirport;
      if (v == null || (typeof v === 'string' && !v.trim())) remove.push('homeAirport');
      else if (normaliseAirport(v)) set.homeAirport = normaliseAirport(v);
      else throw new TypeError('homeAirport must be a 3-letter airport code');
    }
    return { set, remove };
  }

  // Writes only members/<self>. First call creates it with joinedAt; later calls change only the
  // fields given and never touch joinedAt.
  const joinGroup = guard(async (fields = {}) => {
    const { set, remove } = checkMe(fields);
    return serial(`members/${userId}`, async () => {
      const base = await readDoc('members', userId);
      if (!base) { await db.doc(`members/${userId}`).set({ ...set, joinedAt: nowIso() }); return; }
      const next = { ...base, ...set };
      for (const k of remove) delete next[k];
      if (same(base, next)) return;
      await db.doc(`members/${userId}`).set(next);
    });
  });

  const updateMe = guard(async (patch) => {
    const { set, remove } = checkMe(patch);
    return serial(`members/${userId}`, async () => {
      const base = await readDoc('members', userId);
      const next = { ...(base || { joinedAt: nowIso() }), ...set };
      for (const k of remove) delete next[k];
      if (base && same(base, next)) return;
      await db.doc(`members/${userId}`).set(next);
    });
  });

  const setDay = guard(async (date, value) => {
    if (!isDate(date)) throw new TypeError('date must be YYYY-MM-DD');
    if (value !== 'free' && value !== 'busy') throw new TypeError("value must be 'free' or 'busy'");
    return serial(`availability/${userId}`, async () => {
      const base = (await readDoc('availability', userId)) || {};
      const overrides = { ...(base.overrides || {}) };
      if (overrides[date] === value) return;
      overrides[date] = value;
      await db.doc(`availability/${userId}`).set({ ...base, overrides });
    });
  });

  // Writes only schedules/<self>: {classes, source, updatedAt}. Every value is validated first.
  const setSchedule = guard(async ({ classes, source } = {}) => {
    const { ok, errors } = validateSchedule({ classes, source });
    if (!ok) throw new TypeError(errors.join('; '));
    const body = { classes: cleanClasses(classes).classes, source, updatedAt: nowIso() };
    return serial(`schedules/${userId}`, () => db.doc(`schedules/${userId}`).set(body));
  });

  const removeSchedule = guard(async () => serial(`schedules/${userId}`, () => db.doc(`schedules/${userId}`).delete()));

  // Trip ids become path segments, so only plain ids are accepted.
  const checkTripId = (tripId) => { if (typeof tripId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(tripId)) throw new TypeError('tripId required'); };

  // I'm going (true) or not (false). Writes only going/<self>; the trip itself is never touched.
  // A trip never shows nobody going: see travellersFor.
  const setGoing = guard(async (tripId, on) => {
    checkTripId(tripId);
    if (typeof on !== 'boolean') throw new TypeError('on must be true or false');
    return serial(`going/${userId}`, async () => {
      const base = (await readDoc('going', userId)) || {};
      if (base[tripId] === on) return;
      await db.doc(`going/${userId}`).set({ ...base, [tripId]: on });
    });
  });

  // null removes my vote for that trip. 'up' also marks me going; 'down' marks me not going.
  // Those are the only automated going changes.
  const vote = guard(async (tripId, value) => {
    checkTripId(tripId);
    if (value !== null && !VOTES.includes(value)) throw new TypeError("vote must be 'up', 'down', 'alt' or null");
    await serial(`votes/${userId}`, async () => {
      const next = { ...((await readDoc('votes', userId)) || {}) };
      if ((next[tripId] ?? null) === value) return;
      if (value === null) delete next[tripId]; else next[tripId] = value;
      await db.doc(`votes/${userId}`).set(next);
    });
    if (value === 'up' || value === 'down') await setGoing(tripId, value === 'up');
  });

  // My counter-suggestion for a trip: new dates, another place, or both. Replaces any earlier one.
  // Existence of destId is checked in the UI (built-in or planner-database place).
  const suggestAlt = guard(async (tripId, { start = null, end = null, destId = null, place = null, note = '' } = {}) => {
    checkTripId(tripId);
    checkRange(start, end, { allowNull: true });
    if (destId != null) { checkDestId(destId); checkPlace(destId, place); } else if (place != null) throw new TypeError('place is only for custom trips');
    if (start == null && destId == null) throw new TypeError('suggest new dates, another place, or both');
    const cleanNote = note == null ? '' : checkNote(note);
    if (!(await readTrip(tripId))) throw new Error('no-such-trip');
    const alt = { start: start ?? null, end: end ?? null, destId: destId ?? null, note: cleanNote, createdAt: nowIso() };
    if (destId === CUSTOM_ID) alt.place = cleanCustomPlace(place);
    return serial(`alts/${userId}`, async () => {
      const base = (await readDoc('alts', userId)) || {};
      await db.doc(`alts/${userId}`).set({ ...base, [tripId]: alt });
    });
  });

  const withdrawAlt = guard(async (tripId) => {
    checkTripId(tripId);
    return serial(`alts/${userId}`, async () => {
      const base = (await readDoc('alts', userId)) || {};
      if (!(tripId in base)) return;
      const next = { ...base };
      delete next[tripId];
      await db.doc(`alts/${userId}`).set(next);
    });
  });

  // Back (or un-back) someone's alternative. Writes only backs/<self>.
  const backAlt = guard(async (tripId, authorUid, on) => {
    checkTripId(tripId);
    if (typeof authorUid !== 'string' || !authorUid) throw new TypeError('authorUid required');
    if (typeof on !== 'boolean') throw new TypeError('on must be true or false');
    if (on && !isObj((await readDoc('alts', authorUid))?.[tripId])) throw new TypeError('no such alternative');
    const key = `${tripId}:${authorUid}`;
    return serial(`backs/${userId}`, async () => {
      const base = (await readDoc('backs', userId)) || {};
      if (!!base[key] === on) return;
      const next = { ...base };
      if (on) next[key] = true; else delete next[key];
      await db.doc(`backs/${userId}`).set(next);
    });
  });

  // "Use this" (after a confirm tap in the UI): re-reads the alternative, re-checks it, then sets
  // only the trip's dates and/or destination. placeExists keeps place logic out of the store.
  const useAlt = guard(async (tripId, authorUid, placeExists) => {
    checkTripId(tripId);
    if (typeof authorUid !== 'string' || !authorUid) throw new TypeError('authorUid required');
    if (typeof placeExists !== 'function') throw new TypeError('placeExists must be a function');
    const alt = (await readDoc('alts', authorUid))?.[tripId];
    if (!isObj(alt)) throw new Error('alt-gone');
    const patch = {};
    if (alt.start != null || alt.end != null) {
      try { checkRange(alt.start, alt.end, { allowNull: false }); } catch { throw new TypeError('those dates are not valid any more'); }
      patch.start = alt.start; patch.end = alt.end;
    }
    if (alt.destId === CUSTOM_ID) {
      // A typed-in city lives on the alternative itself, so it can't have been hidden or deleted.
      if (!validateCustomPlace(alt.place).ok) throw new TypeError('that place is not available any more');
      patch.destId = CUSTOM_ID; patch.place = cleanCustomPlace(alt.place);
    } else if (alt.destId != null) {
      if (typeof alt.destId !== 'string' || !placeExists(alt.destId)) throw new TypeError('that place is not available any more');
      patch.destId = alt.destId;
    }
    if (!Object.keys(patch).length) throw new TypeError('that alternative has nothing to use');
    return updateTrip(tripId, patch);
  });

  const addTrip = guard(async ({ destId, place = null, start = null, end = null, tags = [], note = null } = {}) => {
    if (!Array.isArray(tags)) throw new TypeError('tags must be a list of strings');
    const cleanNote = note == null ? '' : checkNote(note);
    const settings = { ...DEFAULT_SETTINGS, ...((await readDoc('settings', SETTINGS_ID)) || {}) };
    const trip = {
      destId, start, end, status: 'idea', travellers: [userId],
      tier: TIERS.includes(settings.defaultTier) ? settings.defaultTier : 'shoestring',
      tags: [...tags], createdBy: userId, createdAt: nowIso(),
    };
    if (cleanNote) trip.note = cleanNote;
    if (place != null) trip.place = place;
    checkTripFields(trip);
    if (trip.place) trip.place = cleanCustomPlace(trip.place);
    const ref = db.collection(`plans/${userId}/trips`).doc();
    await serial(ref.path, () => ref.set(trip));
    return ref.id;
  });

  const updateTrip = guard(async (tripId, patch) => {
    if (!isObj(patch)) throw new TypeError('patch must be an object');
    const bad = Object.keys(patch).filter((k) => !TRIP_KEYS.includes(k));
    if (bad.length) throw new TypeError(`not editable: ${bad.join(', ')}`);
    if (typeof patch.note === 'string') patch = { ...patch, note: checkNote(patch.note) };
    checkTripId(tripId);
    return serial(`trip:${tripId}`, async () => {
      const { path, base } = await myTrip(tripId);
      const next = { ...base, ...patch };
      // A missing or null place counts as no place. Moving off 'custom' drops the trip's own place.
      // Only ever update() the changed fields, so a teammate's concurrent edit isn't overwritten.
      if (next.place == null || (next.destId !== CUSTOM_ID && 'destId' in patch && patch.place == null)) next.place = null;
      checkTripFields(next);
      if (next.place) next.place = cleanCustomPlace(next.place);
      const ref = db.doc(path);
      const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => (k in patch || (k === 'place' && v === null)) && !same(base[k], v)));
      if (!Object.keys(changed).length) return;
      if (changed.place && base.place != null) {
        // update() merges nested objects, so clear the old place first (as saveDraft does). Trade-off:
        // two writes, and readers may briefly see place: null (a custom trip then shows unresolved).
        await ref.update({ place: null });
      }
      await ref.update(changed);
    });
  });

  // The draft goes only through here, and it touches only the `draft` field, so a teammate's
  // concurrent edit to status, dates, travellers or tier is never overwritten. update() merges
  // nested objects recursively, so the draft is first cleared to null (a scalar, which
  // replaces wholesale); then the new draft lands on null and no keys of the old one survive.
  // Readers may briefly see draft: null between the two writes.
  const saveDraft = guard(async (tripId, guide) => {
    if (!guide || guide.kind !== 'draft') throw new TypeError("guide kind must be 'draft'");
    const v = validateGuide(guide);
    if (!v.ok) throw new TypeError(`invalid draft: ${v.errors[0]}`);
    checkTripId(tripId);
    return serial(`trip:${tripId}`, async () => {
      const { path, base } = await myTrip(tripId);
      if (same(base.draft, guide)) return;
      const ref = db.doc(path);
      // Always clear: our snapshot may be behind a draft someone else just saved.
      await ref.update({ draft: null });
      await ref.update({ draft: JSON.parse(JSON.stringify(guide)) });
    });
  });

  const requestResearch = guard(async (tripId) => {
    const loc = await readTrip(tripId);
    if (!loc) throw new Error('no-such-trip');
    // get-then-set is not atomic. The race is benign here: the page writes only when it read
    // done/failed/absent, and the research writer never touches a request in those states. It
    // moves queued -> researching -> done|failed with a version-pinned update (if_version), so a
    // re-queue landing mid-run makes the writer's pinned update fail rather than be lost. Two
    // pages re-queuing at once both write the same 'queued' body. No acquire() lease needed.
    return serial(`research/${tripId}`, async () => {
      const ref = db.doc(`research/${tripId}`);
      const snap = await ref.get();
      if (snap.exists && OPEN_RESEARCH.includes(snap.data().state)) return 'already-open';
      // owner tells the research job where the trip lives (plans/<owner>/trips/<id>); older trips have none.
      await ref.set({ state: 'queued', requestedBy: userId, requestedAt: nowIso(), ...(loc.owner ? { owner: loc.owner } : {}) });
      return 'queued';
    });
  });

  // Deletes the trip where it lives. The db rules allow it for the proposer and the planner owner.
  const deleteTrip = guard(async (tripId) => {
    checkTripId(tripId);
    return serial(`trip:${tripId}`, async () => {
      const loc = await readTrip(tripId);
      if (!loc) return;
      await db.doc(loc.path).delete();
    });
  });

  // Owner-only by DB_RULES. Validated here before any write; the UI deletes only unused destinations.
  const addDestination = guard(async (dest) => {
    if (!isObj(dest)) throw new TypeError('destination must be an object');
    const body = Object.fromEntries(Object.entries(dest).filter(([k]) => DEST_KEYS.includes(k)));
    const v = validateDestination(body);
    if (!v.ok) throw new TypeError(`invalid destination: ${v.errors[0]}`);
    const id = makeDestId(body.name, rand());
    await serial(`destinations/${id}`, () => db.doc(`destinations/${id}`).set(JSON.parse(JSON.stringify(body))));
    return id;
  });

  const updateDestination = guard(async (id, patch) => {
    checkId(id);
    if (!isObj(patch)) throw new TypeError('patch must be an object');
    const bad = Object.keys(patch).filter((k) => !DEST_KEYS.includes(k));
    if (bad.length) throw new TypeError(`not editable: ${bad.join(', ')}`);
    return serial(`destinations/${id}`, async () => {
      const base = await readDoc('destinations', id);
      if (!base) throw new Error('no-such-destination');
      const v = validateDestination({ ...base, ...patch });
      if (!v.ok) throw new TypeError(`invalid destination: ${v.errors[0]}`);
      const changed = Object.fromEntries(Object.entries(patch).filter(([k, val]) => !same(base[k], val)));
      if (!Object.keys(changed).length) return;
      await db.doc(`destinations/${id}`).update(JSON.parse(JSON.stringify(changed)));
    });
  });

  const hideDestination = (id) => updateDestination(id, { hidden: true });

  const deleteDestination = guard(async (id) => {
    checkId(id);
    return serial(`destinations/${id}`, () => db.doc(`destinations/${id}`).delete());
  });

  // Admin-only by DB_RULES. Settings are seeded by Claude, so a missing doc is an error here.
  const updateSettings = guard(async (patch) => {
    if (!isObj(patch)) throw new TypeError('patch must be an object');
    const bad = Object.keys(patch).filter((k) => !SETTINGS_KEYS.includes(k));
    if (bad.length) throw new TypeError(`not a setting: ${bad.join(', ')}`);
    patch = cleanSettingsPatch(patch);
    return serial(`settings/${SETTINGS_ID}`, async () => {
      const base = await readDoc('settings', SETTINGS_ID);
      if (!base) throw new Error('settings-missing');
      const merged = { ...DEFAULT_SETTINGS, ...base, ...patch };
      checkRange(merged.start, merged.end, { allowNull: false });
      if ('start' in patch || 'end' in patch) checkSpan(merged.start, merged.end);
      if (!TIERS.includes(merged.defaultTier)) throw new TypeError(`bad tier: ${merged.defaultTier}`);
      if (!Array.isArray(merged.periods)) throw new TypeError('periods must be a list');
      if (typeof merged.home !== 'string') throw new TypeError('home must be a string');
      const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => !same(base[k], v)));
      if (!Object.keys(changed).length) return;
      await db.doc(`settings/${SETTINGS_ID}`).update(changed);
    });
  });

  // Owner-only first-run setup (settings write is admin). Validates, then sets the doc when absent
  // or updates it when present. Never touches other settings on an existing doc.
  const completeSetup = guard(async (fields) => {
    if (!isObj(fields)) throw new TypeError('fields must be an object');
    const text = (v, max, name) => {
      if (typeof v !== 'string') throw new TypeError(`${name} must be a string`);
      const t = v.trim();
      if (!t || t.length > max) throw new TypeError(`${name} must be 1-${max} characters`);
      return t;
    };
    const plannerName = text(fields.plannerName, 40, 'plannerName');
    const ownerName = text(fields.ownerName, 40, 'ownerName');
    const homeCity = text(fields.homeCity, 80, 'homeCity');
    let homeAirport = null;
    if (fields.homeAirport != null && fields.homeAirport !== '') {
      if (typeof fields.homeAirport !== 'string') throw new TypeError('homeAirport must be a string');
      homeAirport = fields.homeAirport.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(homeAirport)) throw new TypeError('homeAirport must be 3 letters');
    }
    const currency = typeof fields.currency === 'string' ? fields.currency.trim().toUpperCase() : '';
    if (!/^[A-Z]{3}$/.test(currency)) throw new TypeError('currency must be 3 letters');
    if (typeof fields.researchEnabled !== 'boolean') throw new TypeError('researchEnabled must be a boolean');
    const setup = { setupDone: true, plannerName, ownerName, homeCity, homeAirport, currency, researchEnabled: fields.researchEnabled };
    if (fields.homeLat != null || fields.homeLng != null) {
      const at = cleanCoords({ lat: fields.homeLat, lng: fields.homeLng });
      if (!at) throw new TypeError('homeLat and homeLng must be a coordinate pair');
      setup.homeLat = at.lat; setup.homeLng = at.lng;
    }
    // Optional dates and breaks land in the same write, so setup is never half-saved.
    if ('start' in fields || 'end' in fields) {
      const { start, end } = fields;
      if (!isDate(start) || !isDate(end)) throw new TypeError('start and end must both be YYYY-MM-DD dates');
      if (end < start) throw new TypeError('end must be on or after start');
      checkSpan(start, end);
      setup.start = start;
      setup.end = end;
    }
    if ('periods' in fields) setup.periods = checkPeriods(fields.periods);
    return serial(`settings/${SETTINGS_ID}`, async () => {
      const base = await readDoc('settings', SETTINGS_ID);
      const ref = db.doc(`settings/${SETTINGS_ID}`);
      if (!base) {
        const sydney = homeAirport === 'SYD';
        await ref.set({
          start: DEFAULT_RANGE.start, end: DEFAULT_RANGE.end, periods: sydney ? UNSW_2027 : [], defaultTier: 'shoestring',
          home: homeAirport || '', ...setup,
        });
      } else {
        await ref.update({ ...setup, home: homeAirport || '' });
      }
    });
  });

  return {
    completeSetup, readOnly, watchAll, joinGroup, updateMe, setDay, setSchedule, removeSchedule, vote, setGoing, suggestAlt, withdrawAlt, backAlt, useAlt, addTrip, updateTrip, deleteTrip, saveDraft, requestResearch, updateSettings,
    addDestination, updateDestination, hideDestination, deleteDestination,
  };
}
