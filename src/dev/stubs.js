// DEV ONLY. Fake capabilities for checking the page in a local browser. app.js imports this
// only when location.hostname === 'localhost' and the URL has ?stub=<kind>:
//   owner-new     empty planner, viewer is the owner, Claude suggests 3 places (1 unusable)
//   friend-new    empty planner, viewer is a friend
//   owner-sydney  the legacy Sydney settings doc, viewer is the owner
//   owner-boston  a set-up USD planner (home BOS, no research): the viewer is the owner flying from
//                 JFK, a friend flies from BOS; one trip (suggested by the owner), a friend's alternative and
//                 the viewer's own alternative to a now-hidden place. Open #trip/t-portland. Also a friend's
//                 Montreal trip (owner not going), a busy week and a spring break.
//   friend-boston the same planner, viewer is the friend (Sam, flying from BOS).
//   sydney        the legacy Sydney doc with one Melbourne trip (research on, AUD). Open #trip/t-melb.
// Writes are kept on window.__stubWrites for inspection.
import { createFakeDb } from './fake-db.js';

const place = (name, region, iata, ground, travelMins, stay) => ({
  name, region, searchName: `${name}, ${region}, USA`, iata, ground, travelMins, minNights: 1, tags: ['city', 'food'],
  shoestring: { transport: [40, 120], stayNight: stay, food: [30, 60], activities: [10, 40], nightlife: [0, 30] },
  mid: { stayNight: [stay[0] * 2, stay[1] * 2] }, comfort: { stayNight: [stay[0] * 3, stay[1] * 3] },
});

function user(id, isOwner, name) {
  return {
    id: async () => id,
    isOwner: async () => isOwner,
    can: async () => true,
    profiles: async (ids) => Object.fromEntries(ids.map((x) => [x, { name: x === id ? name : 'Friend', isMe: x === id }])),
  };
}

function sample() {
  const fn = async () => ({ text: '', truncated: false });
  // Images on: the "Read a screenshot" path answers with a canned timetable (one bad row, one extra field).
  fn.limits = async () => ({ maxPromptBytes: 262144, images: { maxCount: 1, maxInputBytes: 5 * 1024 * 1024, mediaTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] } });
  fn.json = async (prompt, options) => {
    await new Promise((r) => setTimeout(r, 400));
    if (options?.images) {
      return [
        { day: 'Mon', start: '9:00', end: '10:30' },
        { day: 'thu', start: '13:00', end: '15:00', name: 'Chem 101' },
        { day: 'fri', start: '11:00', end: '10:00' },
      ];
    }
    if (String(prompt).includes('drafting a trip guide')) {
      // The committed draft fixture (dates 2027-03-20..22), with one option priced from JFK.
      const g = await (await fetch('tests/fixtures/guide-draft.json')).json();
      g.gettingThere = [{ ...g.gettingThere[0], from: 'JFK', priceRange: [150, 260] }, ...g.gettingThere.slice(1)];
      return g;
    }
    if (String(prompt).includes('trip to the city named')) {
      // One typed-in city: a full answer (the Where box preview), with a stray field that must be ignored.
      return { ...place('Lisbon', 'Lisbon District', 'LIS', null, 900, [30, 60]), searchName: 'Lisbon, Portugal', extra: '<b>x</b>' };
    }
    return [
      place('Portland', 'Maine', 'PWM', null, 150, [45, 80]),
      place('Cape Cod', 'Massachusetts', null, 'car', 140, [60, 110]),
      { name: 'Nowhere', region: 'Ocean', iata: 'not-a-code', travelMins: 'far' },
    ];
  };
  return fn;
}

const SYDNEY_SETTINGS = { start: '2027-01-01', end: '2027-05-31', periods: [], defaultTier: 'shoestring', home: 'SYD' };
const asDoc = ({ name, region, searchName, iata, ground, travelMins, minNights, tags, shoestring, mid, comfort }) => ({
  name, region, searchName, iata, ground, travelMins, minNights, tags,
  bands: { shoestring: { ...shoestring }, mid: { ...shoestring, ...mid }, comfort: { ...shoestring, ...comfort } },
});

function bostonSeed() {
  const trip = { destId: 'portland-me-ab12', start: '2027-03-20', end: '2027-03-22', status: 'idea', travellers: ['u-owner', 'u-friend'], tier: 'shoestring', tags: ['city'], createdBy: 'u-owner', createdAt: '2026-11-29T10:00:00Z', note: 'Lobster rolls and cheap flights that weekend' };
  return {
    'settings/main': { setupDone: true, plannerName: 'Weekend Escapes', ownerName: 'Maya', homeCity: 'Boston', homeAirport: 'BOS', currency: 'USD', researchEnabled: false, start: '2027-01-01', end: '2027-06-30', periods: [
      { name: 'Work deadline', start: '2027-02-08', end: '2027-02-12', kind: 'busy' },
      { name: 'Spring break', start: '2027-03-13', end: '2027-03-21', kind: 'break' },
    ], defaultTier: 'shoestring' },
    'destinations/portland-me-ab12': asDoc(place('Portland', 'Maine', 'PWM', null, 150, [45, 80])),
    'destinations/montreal-cd34': asDoc({ ...place('Montreal', 'Quebec', 'YUL', null, 300, [50, 90]), searchName: 'Montreal, Quebec, Canada' }),
    'members/u-owner': { displayName: 'Maya', homeCity: 'New York', homeAirport: 'JFK', joinedAt: '2026-11-28T10:00:00Z' },
    'members/u-friend': { displayName: 'Sam', homeCity: 'Boston', homeAirport: 'BOS', joinedAt: '2026-11-28T11:00:00Z' },
    'trips/t-portland': trip,
    'trips/t-montreal': { destId: 'montreal-cd34', start: '2027-04-16', end: '2027-04-18', status: 'idea', travellers: ['u-friend'], tier: 'shoestring', tags: ['city'], createdBy: 'u-friend', createdAt: '2026-11-29T15:00:00Z' },
    'votes/u-friend': { 't-portland': 'alt' },
    // The viewer's own alternative points at a place the owner has since hidden.
    'destinations/salem-ef56': { ...asDoc(place('Salem', 'Massachusetts', null, 'train', 40, [70, 120])), hidden: true },
    'alts/u-owner': { 't-portland': { start: null, end: null, destId: 'salem-ef56', note: 'Closer, no flights', createdAt: '2026-11-29T13:00:00Z' } },
    'alts/u-friend': { 't-portland': { start: '2027-04-10', end: '2027-04-12', destId: 'montreal-cd34', note: 'Montreal is cheaper in April <b>really</b>', createdAt: '2026-11-29T12:00:00Z' } },
  };
}

function sydneySeed() {
  return {
    'settings/main': { ...SYDNEY_SETTINGS, builtInPlaces: true },
    'members/u-owner': { joinedAt: '2026-11-20T10:00:00Z' },
    'trips/t-melb': { destId: 'melbourne', start: '2027-03-20', end: '2027-03-22', status: 'planned', travellers: ['u-owner'], tier: 'shoestring', tags: ['city'], createdBy: 'u-owner', createdAt: '2026-11-21T10:00:00Z' },
  };
}

export function makeStubs(kind) {
  const seed = kind === 'owner-sydney' ? { 'settings/main': SYDNEY_SETTINGS }
    : kind === 'owner-boston' || kind === 'friend-boston' ? bostonSeed() : kind === 'sydney' ? sydneySeed() : {};
  const { db, writes } = createFakeDb(seed);
  globalThis.__stubWrites = writes;
  globalThis.__stubDb = db; // dev only: lets a smoke test make a remote change
  if (kind === 'owner-new' || kind === 'owner-sydney' || kind === 'owner-boston' || kind === 'sydney') return { db, user: user('u-owner', true, 'Owner Profile'), sample: sample() };
  if (kind === 'friend-boston') return { db, user: user('u-friend', false, 'Friend Profile'), sample: null };
  if (kind === 'friend-new') return { db, user: user('u-friend', false, 'Friend Profile'), sample: null };
  return null;
}
