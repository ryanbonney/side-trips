// DEV ONLY. Fake capabilities for checking the page in a local browser. app.js imports this
// only when location.hostname === 'localhost' and the URL has ?stub=<kind>:
//   owner-new     empty planner, viewer is the owner, Claude suggests 3 places (1 unusable)
//   friend-new    empty planner, viewer is a friend
//   owner-sydney  the legacy Sydney settings doc, viewer is the owner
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
  fn.json = async () => {
    await new Promise((r) => setTimeout(r, 400));
    return [
      place('Portland', 'Maine', 'PWM', null, 150, [45, 80]),
      place('Cape Cod', 'Massachusetts', null, 'car', 140, [60, 110]),
      { name: 'Nowhere', region: 'Ocean', iata: 'not-a-code', travelMins: 'far' },
    ];
  };
  return fn;
}

export function makeStubs(kind) {
  const seed = kind === 'owner-sydney'
    ? { 'settings/main': { start: '2027-01-01', end: '2027-05-31', periods: [], defaultTier: 'shoestring', home: 'SYD' } }
    : {};
  const { db, writes } = createFakeDb(seed);
  globalThis.__stubWrites = writes;
  if (kind === 'owner-new' || kind === 'owner-sydney') return { db, user: user('u-owner', true, 'Owner Profile'), sample: sample() };
  if (kind === 'friend-new') return { db, user: user('u-friend', false, 'Friend Profile'), sample: null };
  return null;
}
