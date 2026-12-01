// Renders a draft or researched guide. Guide text is untrusted (from Claude or the web): every
// string goes in as textContent through el(), and every url goes through link()/safeUrl, so a
// javascript: or other non-http(s) source shows as plain text with no link. The renderer also
// copes with wrong types (it never assumes a field is a string or an array), as a second line of
// defence behind validateGuide.
import { el, link } from './dom.js';
import { mapsLink } from '../links.js';
import { formatRange } from '../budget.js';
import { guideHeader, priceHint } from './trip-logic.js';
import { normaliseAirport } from '../config.js';

export const PLAN_HEADING = 'Sample plan — mix and match';
export const DRAFT_LABEL = 'Draft, not yet researched';

const txt = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const list = (v) => (Array.isArray(v) ? v.filter((x) => x !== null && typeof x === 'object' || typeof x === 'string') : []);
// Money is in the planner currency (no conversion); the renderer is told which one.
const rangeIn = (currency) => (v) => (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n)) ? formatRange(v, currency) : '');

function section(title, body) {
  return el('section', { class: 'guide-section' }, el('h3', {}, title), body);
}

function sourcesFor(rec, sources) {
  const idx = Array.isArray(rec.sourceIdx) ? rec.sourceIdx.filter((i) => Number.isInteger(i) && i >= 0 && i < sources.length) : [];
  if (!idx.length) return null;
  const parts = [];
  idx.forEach((i, n) => {
    if (n) parts.push(', ');
    parts.push(link(sources[i].url, txt(sources[i].title) || 'Source'));
  });
  return el('p', { class: 'small muted' }, 'Sources: ', parts);
}

function recItem(rec, dest, sources, researched) {
  const name = txt(rec.name);
  return el('li', { class: 'rec' },
    el('p', {}, el('strong', {}, name),
      Number.isInteger(rec.day) ? el('span', { class: 'muted' }, ` · fits day ${rec.day}`) : null),
    txt(rec.why) ? el('p', {}, txt(rec.why)) : null,
    txt(rec.tradeoff) ? el('p', { class: 'small tradeoff' }, `Trade-off: ${txt(rec.tradeoff)}`) : null,
    // Free text from the guide (what people report), shown as a hint and never reformatted.
    priceHint(rec.price) ? el('p', { class: 'small muted price-hint' }, priceHint(rec.price)) : null,
    el('p', { class: 'small' }, name ? link(mapsLink(name, dest), 'Open in Google Maps') : null),
    researched ? sourcesFor(rec, sources) : null);
}

/** The guide card. `banner` is the guideStatus banner (or null); `currency` is the planner currency. */
export function renderGuide(guide, dest, { banner = null, currency = 'AUD' } = {}) {
  const range = rangeIn(currency);
  const researched = guide.kind === 'researched';
  const sources = researched ? list(guide.sources).filter((s) => typeof s === 'object') : [];
  const recs = (key) => {
    const items = list(guide[key]).filter((r) => typeof r === 'object');
    return items.length ? el('ul', { class: 'plain recs' }, items.map((r) => recItem(r, dest, sources, researched)))
      : el('p', { class: 'muted small' }, 'Nothing here yet.');
  };
  const days = list(guide.days).filter((d) => typeof d === 'object')
    .slice().sort((a, b) => (Number(a.day) || 0) - (Number(b.day) || 0));

  return el('div', { class: 'card guide' },
    el('div', { class: 'guide-head' },
      el('h3', {}, 'Guide'),
      el('span', { class: researched ? 'badge st-booked' : 'badge st-idea' }, guideHeader(guide))),
    !researched ? el('p', { class: 'banner draft' }, DRAFT_LABEL) : null,
    banner && banner !== DRAFT_LABEL ? el('p', { class: 'banner warn' }, banner) : null,
    el('p', { class: 'muted small' }, 'Options to choose from, each with its catch. Nothing here is decided for you. Prices are hints; real prices are on the booking links.'),

    section('Getting there', el('ul', { class: 'plain recs' }, list(guide.gettingThere).filter((o) => typeof o === 'object').map((o) => el('li', { class: 'rec' },
      el('p', {}, el('strong', {}, txt(o.mode)),
        normaliseAirport(o.from) ? el('span', { class: 'muted' }, ` · from ${normaliseAirport(o.from)}`) : null,
        txt(o.time) ? el('span', { class: 'muted' }, ` · ${txt(o.time)}`) : null,
        range(o.priceRange) ? el('span', { class: 'muted' }, ` · ${range(o.priceRange)} return`) : null),
      txt(o.tradeoff) ? el('p', { class: 'small tradeoff' }, `Trade-off: ${txt(o.tradeoff)}`) : null)))),

    section('Where to stay', [
      el('ul', { class: 'plain recs' }, list(guide.stayAreas).filter((a) => typeof a === 'object').map((a) => el('li', { class: 'rec' },
        el('p', {}, el('strong', {}, txt(a.area))),
        txt(a.why) ? el('p', {}, txt(a.why)) : null,
        txt(a.area) ? el('p', { class: 'small' }, link(mapsLink(txt(a.area), dest), 'Open in Google Maps')) : null))),
      el('ul', { class: 'plain recs' }, list(guide.stays).filter((s) => typeof s === 'object').map((s) => el('li', { class: 'rec' },
        el('p', {}, el('strong', {}, txt(s.type)),
          txt(s.tier) ? el('span', { class: 'muted' }, ` · ${txt(s.tier)}`) : null,
          range(s.priceNight) ? el('span', { class: 'muted' }, ` · ${range(s.priceNight)} a night`) : null),
        txt(s.tradeoff) ? el('p', { class: 'small tradeoff' }, `Trade-off: ${txt(s.tradeoff)}`) : null))),
    ]),

    section('See & do', recs('seeDo')),
    section('Eat', recs('eat')),
    section('Nightlife', recs('nightlife')),

    section(PLAN_HEADING, days.length
      ? el('ol', { class: 'plain days-plan' }, days.map((d) => el('li', {},
        el('strong', {}, `Day ${txt(d.day)}`), el('p', {}, txt(d.plan)))))
      : el('p', { class: 'muted small' }, 'No day ideas yet.')),

    list(guide.tips).length ? section('Tips', el('ul', { class: 'tips' },
      list(guide.tips).map((t) => el('li', {}, txt(t))))) : null,

    researched && sources.length ? section('Sources', el('ol', { class: 'sources' }, sources.map((s) => el('li', {},
      link(s.url, txt(s.title) || 'Source'),
      txt(s.date) ? el('span', { class: 'muted small' }, ` · ${txt(s.date)}`) : null)))) : null);
}
