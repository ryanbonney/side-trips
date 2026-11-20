// Shared store over the Artifact `db` capability (docs/contract/db.d.ts), plus its access rules.
// Suggests, never decides: nothing here writes on its own. Every write is one explicit method
// call made by a user action. Watching never writes.
// Guides are read-only from the page. Only the research writer (owner) fills them.
import { UNSW_2027, DEFAULT_RANGE, daysIn, isFreeByDefault, nightsBetween } from './dates.js';
import { byId } from './destinations.js';
import { validateGuide } from './guide.js';

export const DB_RULES = [
  { path: 'settings', read: 'view', write: 'admin' },
  { path: 'members', read: 'view', write: 'owner' }, { path: 'members/{self}', read: 'view', write: 'interact' },
  { path: 'availability', read: 'view', write: 'owner' }, { path: 'availability/{self}', read: 'view', write: 'interact' },
  { path: 'votes', read: 'view', write: 'owner' }, { path: 'votes/{self}', read: 'view', write: 'interact' },
  { path: 'trips', read: 'view', write: 'interact' },
  { path: 'research', read: 'view', write: 'interact' },
  { path: 'guides', read: 'view', write: 'owner' },
];

// Defaults come from code constants. They are never written to the db as a seed.
export const DEFAULT_SETTINGS = Object.freeze({
  start: DEFAULT_RANGE.start, end: DEFAULT_RANGE.end, periods: UNSW_2027, defaultTier: 'shoestring', home: 'SYD',
});

const COLLECTIONS = ['settings', 'members', 'availability', 'votes', 'trips', 'research', 'guides'];
const SETTINGS_ID = 'main';
const LOAD_TIMEOUT_MS = 10000;
const TIERS = ['shoestring', 'mid', 'comfort'];
const STATUSES = ['idea', 'planned', 'booked', 'done'];
const VOTES = ['up', 'down', 'meh'];
const TRIP_KEYS = ['destId', 'start', 'end', 'status', 'travellers', 'tier', 'tags'];
const SETTINGS_KEYS = ['start', 'end', 'periods', 'defaultTier', 'home'];
const OPEN_RESEARCH = ['queued', 'researching'];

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
  if (!byId(t.destId)) throw new TypeError(`unknown destination: ${t.destId}`);
  checkRange(t.start, t.end, { allowNull: true });
  if (!STATUSES.includes(t.status)) throw new TypeError(`bad status: ${t.status}`);
  if (!TIERS.includes(t.tier)) throw new TypeError(`bad tier: ${t.tier}`);
  if (!strArray(t.travellers)) throw new TypeError('travellers must be a list of user ids');
  if (!strArray(t.tags)) throw new TypeError('tags must be a list of strings');
}

function emptyState() {
  return {
    settings: { ...DEFAULT_SETTINGS },
    members: {}, availability: {}, votes: {}, trips: {}, research: {}, guides: {},
  };
}

export function freeCountByDate(state, periods, memberIds = Object.keys(state.members || {})) {
  const s = state.settings || DEFAULT_SETTINGS;
  const out = {};
  for (const date of daysIn(s.start, s.end)) {
    const byDefault = isFreeByDefault(date, periods);
    let n = 0;
    for (const uid of memberIds) {
      const o = state.availability?.[uid]?.overrides?.[date];
      if (o === 'free' || (o === undefined && byDefault)) n += 1;
    }
    out[date] = n;
  }
  return out;
}

export function createStore(db, userId) {
  const readOnly = !db || !userId;
  const listeners = new Set();
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, {}]));
  const seen = Object.fromEntries(COLLECTIONS.map((c) => [c, false])); // any snapshot delivered
  const done = Object.fromEntries(COLLECTIONS.map((c) => [c, false])); // confirmed or errored
  const failed = Object.fromEntries(COLLECTIONS.map((c) => [c, false]));
  let unsubs = null;
  let timer = null;
  let timedOut = false;
  const queues = new Map();

  function snapshotState() {
    const s = emptyState();
    for (const c of COLLECTIONS) if (c !== 'settings') s[c] = { ...data[c] };
    const stored = data.settings[SETTINGS_ID];
    if (stored) s.settings = { ...DEFAULT_SETTINGS, ...stored };
    const allDone = COLLECTIONS.every((c) => done[c]);
    const anyFailed = COLLECTIONS.some((c) => failed[c]);
    s.loading = !!db && !allDone && !timedOut;
    s.couldntLoad = anyFailed || (timedOut && !allDone);
    return s;
  }

  const emit = () => { const s = snapshotState(); for (const cb of listeners) cb(s); };

  function settle() {
    if (timer && COLLECTIONS.every((c) => done[c])) { clearTimeout(timer); timer = null; }
  }

  function subscribe() {
    timedOut = false;
    timer = setTimeout(() => { timer = null; timedOut = true; emit(); }, LOAD_TIMEOUT_MS);
    // Once per collection, for the life of the watch. Never re-subscribed from a snapshot or render.
    unsubs = COLLECTIONS.map((c) => db.collection(c).onSnapshot((snap) => {
      const next = {};
      for (const d of snap.docs) if (d.exists) next[d.id] = d.data();
      data[c] = next;
      seen[c] = true;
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
    if (timer) { clearTimeout(timer); timer = null; }
    for (const c of COLLECTIONS) { seen[c] = false; done[c] = false; failed[c] = false; }
  }

  function watchAll(cb) {
    listeners.add(cb);
    if (db && !unsubs) subscribe();
    cb(snapshotState());
    return () => {
      if (!listeners.delete(cb)) return;
      if (listeners.size === 0 && unsubs) unsubscribe();
    };
  }

  // Latest body of one document: from the live snapshot when watching, else read once.
  async function readDoc(c, id) {
    if (unsubs && seen[c]) return data[c][id];
    const snap = await db.doc(`${c}/${id}`).get();
    return snap.exists ? snap.data() : undefined;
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

  const joinGroup = guard(() => serial(`members/${userId}`, async () => {
    if (await readDoc('members', userId)) return;
    await db.doc(`members/${userId}`).set({ joinedAt: nowIso() });
  }));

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

  // null removes my vote for that trip.
  const vote = guard(async (tripId, value) => {
    if (typeof tripId !== 'string' || !tripId) throw new TypeError('tripId required');
    if (value !== null && !VOTES.includes(value)) throw new TypeError("vote must be 'up', 'down', 'meh' or null");
    return serial(`votes/${userId}`, async () => {
      const next = { ...((await readDoc('votes', userId)) || {}) };
      if ((next[tripId] ?? null) === value) return;
      if (value === null) delete next[tripId]; else next[tripId] = value;
      await db.doc(`votes/${userId}`).set(next);
    });
  });

  const addTrip = guard(async ({ destId, start = null, end = null, tags = [] } = {}) => {
    const settings = { ...DEFAULT_SETTINGS, ...((await readDoc('settings', SETTINGS_ID)) || {}) };
    const trip = {
      destId, start, end, status: 'idea', travellers: [userId],
      tier: TIERS.includes(settings.defaultTier) ? settings.defaultTier : 'shoestring',
      tags: [...tags], createdBy: userId, createdAt: nowIso(),
    };
    checkTripFields(trip);
    const ref = db.collection('trips').doc();
    await serial(ref.path, () => ref.set(trip));
    return ref.id;
  });

  const updateTrip = guard(async (tripId, patch) => {
    if (!isObj(patch)) throw new TypeError('patch must be an object');
    const bad = Object.keys(patch).filter((k) => !TRIP_KEYS.includes(k));
    if (bad.length) throw new TypeError(`not editable: ${bad.join(', ')}`);
    return serial(`trips/${tripId}`, async () => {
      const base = await readDoc('trips', tripId);
      if (!base) throw new Error('no-such-trip');
      checkTripFields({ ...base, ...patch });
      const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => !same(base[k], v)));
      if (!Object.keys(changed).length) return;
      await db.doc(`trips/${tripId}`).update(changed);
    });
  });

  // The draft goes only through here. A full set, so no stale keys of an older draft survive
  // update()'s recursive merge.
  const saveDraft = guard(async (tripId, guide) => {
    if (!guide || guide.kind !== 'draft') throw new TypeError("guide kind must be 'draft'");
    const v = validateGuide(guide);
    if (!v.ok) throw new TypeError(`invalid draft: ${v.errors[0]}`);
    return serial(`trips/${tripId}`, async () => {
      const base = await readDoc('trips', tripId);
      if (!base) throw new Error('no-such-trip');
      if (same(base.draft, guide)) return;
      await db.doc(`trips/${tripId}`).set({ ...base, draft: JSON.parse(JSON.stringify(guide)) });
    });
  });

  const requestResearch = guard(async (tripId) => {
    if (!(await readDoc('trips', tripId))) throw new Error('no-such-trip');
    return serial(`research/${tripId}`, async () => {
      const ref = db.doc(`research/${tripId}`);
      const snap = await ref.get();
      if (snap.exists && OPEN_RESEARCH.includes(snap.data().state)) return 'already-open';
      await ref.set({ state: 'queued', requestedBy: userId, requestedAt: nowIso() });
      return 'queued';
    });
  });

  // Admin-only by DB_RULES. Settings are seeded by Claude, so a missing doc is an error here.
  const updateSettings = guard(async (patch) => {
    if (!isObj(patch)) throw new TypeError('patch must be an object');
    const bad = Object.keys(patch).filter((k) => !SETTINGS_KEYS.includes(k));
    if (bad.length) throw new TypeError(`not a setting: ${bad.join(', ')}`);
    return serial(`settings/${SETTINGS_ID}`, async () => {
      const base = await readDoc('settings', SETTINGS_ID);
      if (!base) throw new Error('settings-missing');
      const merged = { ...DEFAULT_SETTINGS, ...base, ...patch };
      checkRange(merged.start, merged.end, { allowNull: false });
      if (!TIERS.includes(merged.defaultTier)) throw new TypeError(`bad tier: ${merged.defaultTier}`);
      if (!Array.isArray(merged.periods)) throw new TypeError('periods must be a list');
      if (typeof merged.home !== 'string' || !merged.home) throw new TypeError('home must be a string');
      const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => !same(base[k], v)));
      if (!Object.keys(changed).length) return;
      await db.doc(`settings/${SETTINGS_ID}`).update(changed);
    });
  });

  return {
    readOnly, watchAll, joinGroup, setDay, vote, addTrip, updateTrip, saveDraft, requestResearch, updateSettings,
  };
}
