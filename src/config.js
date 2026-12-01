// Planner identity and home base, read from the settings doc. Pure.
// A settings doc is "set up" when setupDone is true, or when it is the legacy Sydney doc (home 'SYD').
export const SYDNEY_DEFAULTS = Object.freeze({
  plannerName: 'Side Trips', ownerName: '', homeCity: 'Sydney', homeAirport: 'SYD', currency: 'AUD', researchEnabled: true,
});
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
      currency: 'AUD', researchEnabled: false, isSydney: false,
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
  cfg.isSydney = cfg.homeAirport === 'SYD';
  return cfg;
}
