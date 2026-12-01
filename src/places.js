// Where the group can go: the built-in Sydney list, or destinations in the planner database.
// Pure. Nothing here writes. Prices are estimates in the planner currency.
import { DESTINATIONS, MULT, scale } from './destinations.js';

export const TAGS = ['beach', 'city', 'food', 'nightlife', 'nature', 'adventure', 'chill'];
const TIER_NAMES = ['shoestring', 'mid', 'comfort'];
const LINES = ['transport', 'stayNight', 'food', 'activities', 'nightlife'];
const GROUND = ['train', 'bus', 'car'];
const MAX_PRICE = 100000;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isBand = (b) => Array.isArray(b) && b.length === 2 && b.every((n) => Number.isFinite(n) && n >= 0 && n <= MAX_PRICE) && b[0] <= b[1];

export function validateDestination(d) {
  const errors = [];
  if (!isObj(d)) return { ok: false, errors: ['destination must be an object'] };
  if (!text(d.name, 80)) errors.push('name must be 1-80 characters');
  if (!text(d.region, 80)) errors.push('region must be 1-80 characters');
  if (d.iata !== null && !(typeof d.iata === 'string' && /^[A-Z]{3}$/.test(d.iata))) errors.push('iata must be 3 capital letters or null');
  if (d.ground !== null && !GROUND.includes(d.ground)) errors.push('ground must be train, bus, car or null');
  if ((d.iata === null) === (d.ground === null)) errors.push('exactly one of iata and ground must be set');
  if (!Number.isFinite(d.travelMins) || d.travelMins < 1 || d.travelMins > 2000) errors.push('travelMins must be 1-2000');
  if (!Number.isInteger(d.minNights) || d.minNights < 0 || d.minNights > 30) errors.push('minNights must be a whole number 0-30');
  if (!Array.isArray(d.tags) || d.tags.length > TAGS.length || new Set(d.tags).size !== d.tags.length || !d.tags.every((t) => TAGS.includes(t))) errors.push('tags must come from the tag list');
  if (typeof d.searchName !== 'string' || d.searchName.length > 120) errors.push('searchName must be at most 120 characters');
  if (d.country !== undefined && !(typeof d.country === 'string' && d.country.length <= 80)) errors.push('country must be at most 80 characters');
  if (d.currency !== undefined && !(typeof d.currency === 'string' && /^[A-Z]{3}$/.test(d.currency))) errors.push('currency must be 3 capital letters');
  if (d.hidden !== undefined && typeof d.hidden !== 'boolean') errors.push('hidden must be true or false');
  if (!isObj(d.bands)) errors.push('bands required');
  else {
    for (const tier of TIER_NAMES) {
      const b = d.bands[tier];
      if (!isObj(b)) { errors.push(`bands.${tier} required`); continue; }
      for (const line of LINES) if (!isBand(b[line])) errors.push(`bands.${tier}.${line} must be [low, high] within 0-${MAX_PRICE}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

const withInvalid = (list, n) => Object.defineProperty(list, 'invalidCount', { value: n, enumerable: false });

function validDocs(docs) {
  const out = [];
  let invalid = 0;
  for (const [id, d] of Object.entries(isObj(docs) ? docs : {})) {
    if (d && validateDestination(d).ok) out.push({ ...d, id }); else invalid += 1;
  }
  return { out, invalid };
}

// Sydney: the built-in list plus valid non-hidden docs. Otherwise valid, non-hidden docs only.
// invalidCount (non-enumerable) counts docs that failed validation.
export function placesFor(config, destinationsDocs) {
  const { out, invalid } = validDocs(destinationsDocs);
  const mine = out.filter((d) => !d.hidden);
  return withInvalid(config?.isSydney ? [...DESTINATIONS, ...mine] : mine, invalid);
}

// Resolves by id across the list, any valid docs (hidden too) and, unless config says another home, the built-ins.
export function placeLookup(list, destinationsDocs, config) {
  const map = new Map();
  if (!config || config.isSydney) for (const d of DESTINATIONS) map.set(d.id, d);
  for (const d of validDocs(destinationsDocs).out) map.set(d.id, d);
  for (const d of Array.isArray(list) ? list : []) if (d && typeof d.id === 'string') map.set(d.id, d);
  return (id) => map.get(id);
}

export function makeDestId(name, rand4) {
  const slug = String(name ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return `${slug || 'place'}-${rand4}`;
}

const pair = (v) => (Array.isArray(v) && v.length === 2 ? [Number(v[0]), Number(v[1])] : null);

// One suggested place from Claude -> a Destination, or null when it would not validate. Never throws.
export function fromSuggestion(s, currency) {
  try {
    if (!isObj(s) || !isObj(s.shoestring) || !isObj(s.mid) || !isObj(s.comfort)) return null;
    const iata = s.iata ? String(s.iata).trim().toUpperCase() : null;
    const ground = iata ? null : (s.ground || null);
    const bands = {};
    for (const tier of TIER_NAMES) {
      const m = MULT[tier];
      const k = iata === null ? 1 : m.transport;
      const base = (line) => pair(s.shoestring[line]);
      const parts = { transport: base('transport'), food: base('food'), activities: base('activities'), nightlife: base('nightlife') };
      const stay = pair(s[tier].stayNight);
      if (!stay || Object.values(parts).some((p) => !p)) return null;
      bands[tier] = {
        transport: scale(parts.transport, k), stayNight: stay,
        food: scale(parts.food, m.food), activities: scale(parts.activities, m.activities), nightlife: scale(parts.nightlife, m.nightlife),
      };
    }
    const d = {
      name: typeof s.name === 'string' ? s.name.trim() : s.name, region: typeof s.region === 'string' ? s.region.trim() : s.region,
      iata, ground, travelMins: Math.round(Number(s.travelMins)), minNights: s.minNights, tags: Array.isArray(s.tags) ? s.tags.filter((t) => TAGS.includes(t)) : s.tags,
      searchName: s.searchName, bands, currency,
    };
    return validateDestination(d).ok ? d : null;
  } catch { return null; }
}

export const PLACES_SCHEMA_TEXT = `Reply with a JSON array only, no prose and no code fence. Each item:
{"name": "Place", "region": "State or region", "searchName": "Place, Region, Country (used for map and booking searches)",
 "iata": "3-letter airport code or null", "ground": "train" | "bus" | "car" | null (exactly one of iata and ground is set),
 "travelMins": door-to-door minutes from home (1-2000), "minNights": 0-30,
 "tags": any of ${TAGS.join(', ')},
 "shoestring": {"transport": [low, high] per person return, "stayNight": [low, high] per bed, "food": [low, high] per person per day, "activities": [low, high], "nightlife": [low, high]},
 "mid": {"stayNight": [low, high] per whole apartment}, "comfort": {"stayNight": [low, high] per room}}
Every [low, high] is two numbers with 0 <= low <= high <= ${MAX_PRICE}.`;

export function buildPlacesPrompt(config) {
  const airport = config?.homeAirport ? ` (airport ${config.homeAirport})` : '';
  return `Suggest about 20 places for weekend and short trips that a group of friends can reach from ${config?.homeCity || 'home'}${airport}. Mix nearby and further options. Give all prices in ${config?.currency || 'AUD'} as rough estimates, not quotes.

${PLACES_SCHEMA_TEXT}`;
}
