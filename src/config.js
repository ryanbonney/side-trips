// Planner identity and home base, read from the settings doc. Pure.
// A settings doc is "set up" when setupDone is true, or when it is the legacy Sydney doc (home 'SYD').
// Built-in Sydney places: builtInPlaces === true or the legacy doc. New copies never set the flag.
export const SYDNEY_DEFAULTS = Object.freeze({
  plannerName: 'Side Trips', ownerName: '', homeCity: 'Sydney', homeAirport: 'SYD', currency: 'AUD', researchEnabled: true,
});
export const SYDNEY_HOME = Object.freeze({ lat: -33.87, lng: 151.21 });
export const CURRENCIES = Object.freeze(['AUD', 'USD', 'EUR', 'GBP', 'NZD', 'CAD']);

const str = (v, fallback) => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
const code = (v, fallback) => (typeof v === 'string' && /^[A-Z]{3}$/.test(v.trim().toUpperCase()) ? v.trim().toUpperCase() : fallback);

/** ' jfk ' -> 'JFK'; anything that is not three letters -> null. */
export function normaliseAirport(s) {
  if (typeof s !== 'string') return null;
  const u = s.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(u) ? u : null;
}

export function plannerConfig(doc) {
  const d = doc && typeof doc === 'object' ? doc : {};
  const legacy = d.home === 'SYD' && d.setupDone !== true;
  const done = d.setupDone === true || legacy;
  if (!done) {
    return {
      setup: 'needed', plannerName: 'Side Trips', ownerName: '', homeCity: '', homeAirport: null,
      currency: 'AUD', researchEnabled: false, isSydney: false, home: null,
    };
  }
  const base = legacy ? SYDNEY_DEFAULTS : { plannerName: 'Side Trips', ownerName: '', homeCity: '', homeAirport: null, currency: 'AUD', researchEnabled: false };
  const homeAirport = code(d.homeAirport, base.homeAirport);
  const cfg = {
    setup: 'done',
    plannerName: str(d.plannerName, base.plannerName),
    ownerName: typeof d.ownerName === 'string' ? d.ownerName.trim() : base.ownerName,
    homeCity: str(d.homeCity, base.homeCity),
    homeAirport,
    currency: code(d.currency, base.currency),
    researchEnabled: typeof d.researchEnabled === 'boolean' ? d.researchEnabled : base.researchEnabled,
  };
  // isSydney: uses the built-in Sydney places and Sydney link hosts. Set by flag (or legacy), never by the airport.
  cfg.isSydney = d.builtInPlaces === true || legacy;
  // Map centre: saved home coordinates, else central Sydney for the built-in Sydney planner, else none.
  const ok = (v, max) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;
  cfg.home = ok(d.homeLat, 90) && ok(d.homeLng, 180) ? { lat: d.homeLat, lng: d.homeLng }
    : cfg.isSydney ? { ...SYDNEY_HOME } : null;
  return cfg;
}

export const NO_DB_MESSAGE = "This copy is missing its database, so it can't be set up. Ask Claude to republish side-trips.html with the capabilities in HANDOFF.md.";

/** Before settings matter: 'loading' until capabilities and state are known, 'no-db' when the page has no database, else null. */
export function capsGate(capsKnown, hasState, dbPresent) {
  if (!capsKnown || !hasState) return 'loading';
  if (!dbPresent) return 'no-db';
  return null;
}

/** Which screen to show: 'app' once set up; else 'setup' for the owner, 'not-set-up' for anyone else or while unknown. */
export function gateFor(config, isOwner) {
  if (config?.setup === 'done') return 'app';
  if (config?.setup === 'needed' && isOwner === true) return 'setup';
  return 'not-set-up';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ym = (s) => {
  const m = typeof s === 'string' && /^(\d{4})-(\d{2})-\d{2}$/.exec(s);
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? { y: m[1], m: MONTHS[Number(m[2]) - 1] } : null;
};

/** Header subtitle, boarding-pass style: 'SYD · JAN–MAY 2027' (airport code, else city). '' with no home city. */
export function subtitleFor(config, start, end) {
  if (!config?.homeCity) return '';
  const from = (config.homeAirport || config.homeCity).toUpperCase();
  const a = ym(start);
  const b = ym(end);
  if (!a || !b) return from;
  const up = (s) => s.toUpperCase();
  if (a.y !== b.y) return `${from} · ${up(a.m)} ${a.y}–${up(b.m)} ${b.y}`;
  if (a.m === b.m) return `${from} · ${up(a.m)} ${a.y}`;
  return `${from} · ${up(a.m)}–${up(b.m)} ${a.y}`;
}

const dm = (s) => { const p = ym(s); return p ? { d: String(Number(s.slice(8))), m: p.m.toUpperCase() } : null; };

/**
 * Header status line: subtitleFor(), then ' · 6 FRIENDS' when there are friends, then
 * ' · YOU’RE FREE 26–29 MAR' for the next free stretch. '' with no home city.
 */
export function headerStatus({ config, start, end, friendCount, nextRun }) {
  const base = subtitleFor(config, start, end);
  if (!base) return '';
  const parts = [base];
  if (friendCount > 0) parts.push(`${friendCount} FRIEND${friendCount === 1 ? '' : 'S'}`);
  const a = dm(nextRun?.start); const b = dm(nextRun?.end);
  if (a && b) parts.push(`YOU’RE FREE ${a.m === b.m ? `${a.d}–${b.d} ${a.m}` : `${a.d} ${a.m}–${b.d} ${b.m}`}`);
  return parts.join(' · ');
}
