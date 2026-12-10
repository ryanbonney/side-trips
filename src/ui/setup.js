// First-run setup for a new planner's owner: one scrolling page. Nothing is written until
// "Finish setup" is tapped; then settings in one write (completeSetup with dates and breaks), each kept place,
// and the owner's own member record, in that order.
// Claude's suggestions are untrusted: each is validated (fromSuggestion) and shown for review.
import { researchChoice } from './research-choice.js';
import { el, clear, inlineError } from './dom.js';
import { CURRENCIES, normaliseAirport } from '../config.js';
import { nightsBetween } from '../dates.js';
import { TAGS, fromSuggestion, buildPlacesPrompt } from '../places.js';
import { formatRange } from '../budget.js';
import { lookUpHome } from './place-picker.js';
import { scale } from '../destinations.js';

export const BREAK_KINDS = ['break', 'holiday', 'exams', 'busy'];
const KIND_LABEL = { break: 'Break', holiday: 'Holiday', exams: 'Exams', busy: 'Busy' };
const MODES = ['fly', 'train', 'bus', 'car'];
const MODE_LABEL = { fly: 'Fly', train: 'Train', bus: 'Bus', car: 'Car' };
const MAX_DAYS = 400;
const MAX_SUGGESTIONS = 40;

// ---- Pure helpers (tested under node) ----

const txt = (v) => (typeof v === 'string' ? v.trim() : '');

function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** The planner title: what the owner typed, else "<Name>'s Side Trips". */
export function plannerTitle(form) {
  return txt(form?.title) || `${txt(form?.name)}'s Side Trips`;
}

/** Everything wrong with the setup form, in page order. [] when it can be saved. */
export function setupProblems(form) {
  const f = form && typeof form === 'object' ? form : {};
  const out = [];
  const name = txt(f.name);
  if (!name) out.push('Add your name.');
  else if (name.length > 40) out.push('Your name must be at most 40 characters.');
  else if (plannerTitle(f).length > 40) out.push('The planner title must be at most 40 characters. Shorten it under Planner title.');
  const city = txt(f.city);
  if (!city) out.push('Add your home city.');
  else if (city.length > 80) out.push('The home city must be at most 80 characters.');
  if (txt(f.airport) && !normaliseAirport(f.airport)) out.push('The home airport must be a 3-letter code, like BOS, or left blank.');
  if (!isDate(f.start) || !isDate(f.end)) out.push('Add a valid start and end date.');
  else if (f.end < f.start) out.push('The end date must be on or after the start date.');
  else if (nightsBetween(f.start, f.end) > MAX_DAYS) out.push(`The dates can cover at most ${MAX_DAYS} days.`);
  if (!/^[A-Z]{3}$/.test(txt(f.currency).toUpperCase())) out.push('Pick a currency, or type a 3-letter code like USD.');
  const breaks = Array.isArray(f.breaks) ? f.breaks : [];
  if (f.breaks !== undefined && !Array.isArray(f.breaks)) out.push('Breaks must be a list.');
  breaks.forEach((b, i) => {
    const r = b && typeof b === 'object' ? b : {};
    const n = `Break ${i + 1}`;
    if (!txt(r.name)) out.push(`${n}: add a name.`);
    else if (txt(r.name).length > 60) out.push(`${n}: the name must be at most 60 characters.`);
    if (!isDate(r.start) || !isDate(r.end)) out.push(`${n}: add a valid from and to date.`);
    else if (r.end < r.start) out.push(`${n}: the to date is before the from date.`);
    if (!BREAK_KINDS.includes(r.kind)) out.push(`${n}: pick a kind (break, holiday, exams or busy).`);
  });
  return out;
}

/** Claude's untrusted answer -> { places, unusable, notAList }. Never throws. */
export function suggestionsFrom(data, currency) {
  if (!Array.isArray(data)) return { places: [], unusable: 0, notAList: true };
  const places = [];
  let unusable = 0;
  for (const s of data.slice(0, MAX_SUGGESTIONS)) {
    const d = fromSuggestion(s, currency);
    if (d) places.push(d); else unusable += 1;
  }
  return { places, unusable: unusable + Math.max(0, data.length - MAX_SUGGESTIONS), notAList: false };
}

const num = (v) => (typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN));
const pairOf = (p, blankIsZero) => {
  const a = Array.isArray(p) ? p : [];
  const lo = blankIsZero && txt(String(a[0] ?? '')) === '' ? 0 : num(a[0]);
  const hi = blankIsZero && txt(String(a[1] ?? '')) === '' ? 0 : num(a[1]);
  return Number.isFinite(lo) && Number.isFinite(hi) && lo >= 0 && lo <= hi ? [Math.round(lo), Math.round(hi)] : null;
};

/**
 * A hand-entered place -> { place, problems }. Prices are shoestring figures; mid and comfort
 * stays are copied from the shoestring stay with fixed multipliers, like the built-in list.
 */
export function manualPlace(f, currency) {
  const m = f && typeof f === 'object' ? f : {};
  const problems = [];
  const name = txt(m.name);
  const region = txt(m.region);
  if (!name || name.length > 80) problems.push('Add the place’s name (up to 80 characters).');
  if (!region || region.length > 80) problems.push('Add a region, like the state or country (up to 80 characters).');
  const mode = MODES.includes(m.mode) ? m.mode : null;
  if (!mode) problems.push('Pick how you get there.');
  const iata = mode === 'fly' ? normaliseAirport(m.airport) : null;
  if (mode === 'fly' && !iata) problems.push('Add the destination airport as a 3-letter code.');
  const hours = num(m.hours);
  if (!Number.isFinite(hours) || hours <= 0 || hours > 33) problems.push('Add the travel time in hours (up to 33).');
  const nights = num(m.minNights);
  if (!Number.isInteger(nights) || nights < 0 || nights > 30) problems.push('Minimum nights must be a whole number from 0 to 30.');
  const transport = pairOf(m.transport, false);
  const stay = pairOf(m.stay, false);
  const food = pairOf(m.food, false);
  const activities = pairOf(m.activities, true);
  const nightlife = pairOf(m.nightlife, true);
  if (!transport) problems.push('Getting there: add a low and high price (low first).');
  if (!stay) problems.push('Bed per night: add a low and high price (low first).');
  if (!food) problems.push('Food per day: add a low and high price (low first).');
  if (!activities) problems.push('Activities: check the low and high price.');
  if (!nightlife) problems.push('Nightlife: check the low and high price.');
  if (problems.length) return { place: null, problems };
  const place = fromSuggestion({
    name, region, searchName: `${name}, ${region}`, iata, ground: iata ? null : mode,
    travelMins: Math.round(hours * 60), minNights: nights,
    tags: Array.isArray(m.tags) ? m.tags.filter((t) => TAGS.includes(t)) : [],
    shoestring: { transport, stayNight: stay, food, activities, nightlife },
    mid: { stayNight: scale(stay, 2) }, comfort: { stayNight: scale(stay, 3) },
  }, currency);
  return place ? { place, problems: [] } : { place: null, problems: ['Check the details: something is out of range.'] };
}

// ---- Page ----

/** The hand-entered place form (setup and Group → Places). onAdd(place, button) gets a validated place. */
export function manualPlaceForm({ m, open, onToggle, currency, onAdd }) {
  const wrap = el('details', { class: 'manual-place', open });
  wrap.addEventListener('toggle', () => onToggle(wrap.open));
  const errs = el('div', {});
  const air = bind(el('input', { id: 'mp-airport', type: 'text', maxlength: '3', placeholder: 'e.g. PWM' }), () => m.airport, (v) => { m.airport = v; });
  const airField = field('mp-airport', 'Destination airport', air);
  const mode = el('select', { id: 'mp-mode' }, MODES.map((k) => el('option', { value: k }, MODE_LABEL[k])));
  bind(mode, () => m.mode, (v) => { m.mode = v; }, () => { airField.hidden = m.mode !== 'fly'; });
  airField.hidden = m.mode !== 'fly';
  const price = (key, label) => el('div', { class: 'field' },
    el('span', { class: 'field-label' }, label),
    el('div', { class: 'date-pair' },
      bind(el('input', { type: 'number', min: '0', inputmode: 'decimal', placeholder: 'Low', 'aria-label': `${label} low` }), () => m[key][0], (v) => { m[key][0] = v; }),
      bind(el('input', { type: 'number', min: '0', inputmode: 'decimal', placeholder: 'High', 'aria-label': `${label} high` }), () => m[key][1], (v) => { m[key][1] = v; })));
  const tags = el('div', { class: 'row tag-picks' }, TAGS.map((t) => {
    const box = el('input', { type: 'checkbox', checked: m.tags.includes(t) });
    box.addEventListener('change', () => { m.tags = box.checked ? [...new Set([...m.tags, t])] : m.tags.filter((x) => x !== t); });
    return el('label', { class: 'tag-pick' }, box, ` ${t}`);
  }));
  const add = el('button', { type: 'button' }, 'Add this place');
  add.addEventListener('click', () => {
    clear(errs);
    const cur = currency();
    if (!/^[A-Z]{3}$/.test(cur)) { errs.append(inlineError('Pick a currency above first.')); return; }
    const r = manualPlace(m, cur);
    if (!r.place) { errs.append(inlineError(r.problems.join(' '))); return; }
    onAdd(r.place, add);
  });
  wrap.append(
    el('summary', {}, 'Add a place'),
    el('div', { class: 'manual-grid' },
      field('mp-name', 'Name', bind(el('input', { id: 'mp-name', type: 'text', maxlength: '80' }), () => m.name, (v) => { m.name = v; })),
      field('mp-region', 'Region', bind(el('input', { id: 'mp-region', type: 'text', maxlength: '80', placeholder: 'State or country' }), () => m.region, (v) => { m.region = v; })),
      field('mp-mode', 'Getting there', mode),
      airField,
      field('mp-hours', 'Door-to-door hours', bind(el('input', { id: 'mp-hours', type: 'number', min: '0', step: '0.25', inputmode: 'decimal' }), () => m.hours, (v) => { m.hours = v; })),
      field('mp-nights', 'Minimum nights', bind(el('input', { id: 'mp-nights', type: 'number', min: '0', max: '30', step: '1' }), () => m.minNights, (v) => { m.minNights = v; })),
      el('div', { class: 'field' }, el('span', { class: 'field-label' }, 'Tags'), tags),
      el('p', { class: 'muted small' }, `Rough budget prices per person in ${currency() || 'your currency'}. Higher tiers are worked out from these.`),
      price('transport', 'Getting there, return'),
      price('stay', 'Bed per night'),
      price('food', 'Food per day'),
      price('activities', 'Activities per day'),
      price('nightlife', 'Nightlife per day'),
      errs, add));
  return wrap;
}

export const blankManual = () => ({
  name: '', region: '', mode: 'fly', airport: '', hours: '', minNights: '1', tags: [],
  transport: ['', ''], stay: ['', ''], food: ['', ''], activities: ['', ''], nightlife: ['', ''],
});

function freshDraft() {
  return {
    name: '', title: '', city: '', airport: '', start: '', end: '', currencyPick: '', currencyOther: '',
    breaks: [], research: false,
    suggestions: null, // { places, keep: boolean[], unusable }
    suggestNote: '', asking: false,
    manual: blankManual(), manualOpen: false, manualPlaces: [],
    saving: false, savedSettings: false, added: new Set(), problems: [],
  };
}

// Unsaved answers survive the re-renders that every shared-state change causes.
let draft = freshDraft();
let mounted = null; // { root, node, refresh }
let rowSeq = 0; // stable ids for break rows and hand-added places
const latest = { store: null }; // the store from the latest render

/** True while Finish is running or part-way done, so the app keeps this page up. */
export function holding() {
  return draft.saving || draft.savedSettings;
}

const currencyOf = (d) => (d.currencyPick === 'other' ? txt(d.currencyOther).toUpperCase() : d.currencyPick);
const formOf = (d) => ({
  name: d.name, title: d.title, city: d.city, airport: d.airport, start: d.start, end: d.end, currency: currencyOf(d), breaks: d.breaks,
});
const placesToSave = (d) => [
  ...(d.suggestions ? d.suggestions.places.filter((_, i) => d.suggestions.keep[i]) : []),
  ...d.manualPlaces.map((row) => row.place),
];

function bind(input, get, set, after) {
  input.value = get();
  const on = () => { set(input.value); if (after) after(); };
  input.addEventListener('input', on);
  input.addEventListener('change', on);
  return input;
}

function field(id, label, input, hint) {
  return el('div', { class: 'field' }, el('label', { for: id }, label), input, hint ? el('p', { class: 'muted small' }, hint) : null);
}

export function travelText(p) {
  const h = Math.floor(p.travelMins / 60);
  const m = p.travelMins % 60;
  const t = h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
  const how = p.iata ? `Fly to ${p.iata}` : MODE_LABEL[p.ground] || 'Ground';
  return `${how} · ${t} · ${p.minNights === 1 ? '1 night min' : `${p.minNights} nights min`}`;
}

export function placeLine(p) {
  return el('span', { class: 'place-text' },
    el('strong', {}, p.name), el('span', { class: 'muted' }, `, ${p.region}`),
    el('span', { class: 'muted small place-meta' }, `${travelText(p)} · bed ${formatRange(p.bands.shoestring.stayNight, p.currency)}/night (estimate)`));
}

function build(root, state, store, ctx) {
  const d = draft;
  const nameIn = el('input', { id: 'su-name', type: 'text', maxlength: '40', autocomplete: 'given-name' });
  const titleIn = el('input', { id: 'su-title', type: 'text', maxlength: '40' });
  const syncTitle = () => { titleIn.placeholder = `${txt(d.name) || 'Your name'}'s Side Trips`; };
  bind(nameIn, () => d.name, (v) => { d.name = v; }, syncTitle);
  bind(titleIn, () => d.title, (v) => { d.title = v; });
  syncTitle();
  const cityIn = bind(el('input', { id: 'su-city', type: 'text', maxlength: '80', placeholder: 'e.g. Boston' }), () => d.city, (v) => { d.city = v; }, () => refreshPlaces());
  const airIn = bind(el('input', { id: 'su-airport', type: 'text', maxlength: '3', placeholder: 'e.g. BOS', autocapitalize: 'characters' }), () => d.airport, (v) => { d.airport = v; });
  const startIn = bind(el('input', { id: 'su-start', type: 'date' }), () => d.start, (v) => { d.start = v; });
  const endIn = bind(el('input', { id: 'su-end', type: 'date' }), () => d.end, (v) => { d.end = v; });

  const otherIn = bind(el('input', { id: 'su-currency-other', type: 'text', maxlength: '3', placeholder: 'e.g. JPY', 'aria-label': 'Currency code' }),
    () => d.currencyOther, (v) => { d.currencyOther = v; });
  const curSel = el('select', { id: 'su-currency' },
    el('option', { value: '' }, 'Choose…'),
    CURRENCIES.map((c) => el('option', { value: c }, c)),
    el('option', { value: 'other' }, 'Other'));
  const syncOther = () => { otherIn.hidden = d.currencyPick !== 'other'; };
  bind(curSel, () => d.currencyPick, (v) => { d.currencyPick = v; }, syncOther);
  syncOther();

  // Breaks
  const breaksBox = el('div', { class: 'break-rows' });
  function refreshBreaks() {
    clear(breaksBox);
    if (!d.breaks.length) breaksBox.append(el('p', { class: 'muted small' }, 'No breaks yet. Weekends count as free unless they fall in exams or busy times.'));
    d.breaks.forEach((b, i) => {
      const n = i + 1;
      const kind = el('select', { 'aria-label': `Break ${n} kind` }, BREAK_KINDS.map((k) => el('option', { value: k }, KIND_LABEL[k])));
      const remove = el('button', { type: 'button', class: 'linkish' }, 'Remove');
      remove.addEventListener('click', () => { d.breaks = d.breaks.filter((x) => x.id !== b.id); refreshBreaks(); });
      breaksBox.append(el('fieldset', { class: 'period-row break-row' },
        el('legend', {}, `Break ${n}`),
        el('label', { class: 'span2' }, el('span', { class: 'muted small' }, 'Name'),
          bind(el('input', { type: 'text', maxlength: '60', placeholder: 'e.g. Spring break' }), () => b.name, (v) => { b.name = v; })),
        el('label', {}, el('span', { class: 'muted small' }, 'From'), bind(el('input', { type: 'date' }), () => b.start, (v) => { b.start = v; })),
        el('label', {}, el('span', { class: 'muted small' }, 'To'), bind(el('input', { type: 'date' }), () => b.end, (v) => { b.end = v; })),
        el('label', {}, el('span', { class: 'muted small' }, 'Kind'), bind(kind, () => b.kind, (v) => { b.kind = v; })),
        el('div', { class: 'break-remove' }, remove)));
    });
  }
  const addBreak = el('button', { type: 'button' }, 'Add a break');
  addBreak.addEventListener('click', () => { d.breaks.push({ id: ++rowSeq, name: '', start: '', end: '', kind: 'break' }); refreshBreaks(); });
  refreshBreaks();

  // Places
  const placesBox = el('div', { class: 'places-box' });
  function refreshPlaces() {
    clear(placesBox);
    const city = txt(d.city);
    if (ctx.sample) {
      const btn = el('button', { type: 'button', class: 'primary' }, d.asking ? 'Thinking…' : `Suggest places from ${city || 'your city'}`);
      btn.disabled = d.asking || d.saving;
      btn.addEventListener('click', () => suggest(ctx, refreshPlaces));
      placesBox.append(el('div', { class: 'suggest-row' }, btn,
        el('p', { class: 'muted small' }, 'Claude suggests about 20 places with rough prices. You review them before anything is saved.')));
    } else {
      placesBox.append(el('p', { class: 'muted small' }, 'Claude suggestions aren’t available here. Add places by hand below.'));
    }
    if (d.suggestNote) placesBox.append(inlineError(d.suggestNote));
    const s = d.suggestions;
    if (s) {
      const keptText = () => `${s.keep.filter(Boolean).length} of ${s.places.length} suggested places kept. Prices are estimates in ${s.places[0]?.currency || currencyOf(d) || 'your currency'}.`;
      const count = el('p', { class: 'small' }, keptText());
      placesBox.append(count);
      if (s.unusable > 0) placesBox.append(el('p', { class: 'muted small unusable-note' }, `${s.unusable} couldn't be used`));
      const list = el('ul', { class: 'plain place-list' });
      s.places.forEach((p, i) => {
        const box = el('input', { type: 'checkbox', checked: !!s.keep[i], 'aria-label': `Keep ${p.name}` });
        box.addEventListener('change', () => { s.keep[i] = box.checked; count.textContent = keptText(); });
        list.append(el('li', {}, el('label', { class: 'place-pick' }, box, placeLine(p))));
      });
      placesBox.append(list);
    }
    if (d.manualPlaces.length) {
      const list = el('ul', { class: 'plain place-list' });
      d.manualPlaces.forEach((row) => {
        const rm = el('button', { type: 'button', class: 'linkish' }, 'Remove');
        rm.addEventListener('click', () => { d.manualPlaces = d.manualPlaces.filter((x) => x.id !== row.id); refreshPlaces(); });
        list.append(el('li', { class: 'place-pick' }, placeLine(row.place), rm));
      });
      placesBox.append(el('h3', {}, 'Added by you'), list);
    }
    placesBox.append(manualForm());
  }

  function manualForm() {
    return manualPlaceForm({
      m: d.manual, open: d.manualOpen, onToggle: (open) => { d.manualOpen = open; }, currency: () => currencyOf(d),
      onAdd: (place) => {
        d.manualPlaces.push({ id: ++rowSeq, place });
        d.manual = blankManual();
        d.manualOpen = true;
        refreshPlaces();
      },
    });
  }

  // Finish
  const problemsBox = el('div', { class: 'setup-problems' });
  const finishBtn = el('button', { type: 'button', class: 'primary finish' }, 'Finish setup');
  const status = el('p', { class: 'muted small', role: 'status' });
  function refreshFinish() {
    clear(problemsBox);
    if (d.problems.length) problemsBox.append(el('ul', { class: 'plain', role: 'alert' }, d.problems.map((p) => el('li', { class: 'inline-error' }, p))));
    finishBtn.disabled = d.saving || ctx.viewOnly;
    finishBtn.textContent = d.saving ? 'Saving…' : (d.savedSettings ? 'Finish setup (try again)' : 'Finish setup');
    status.textContent = ctx.viewOnly ? 'This page is view only right now, so setup can’t be saved.' : '';
  }
  finishBtn.addEventListener('click', () => finish(latest.store, ctx, refreshAll));
  refreshFinish();

  function refreshAll() { refreshPlaces(); refreshFinish(); }

  const node = el('div', { class: 'setup' },
    el('h2', {}, 'Set up your planner'),
    el('p', { class: 'muted' }, 'A few answers and your group can start planning. Only you see this page; friends see the planner once you finish.'),
    el('section', { class: 'card' }, el('h3', {}, 'You'),
      field('su-name', 'Your name', nameIn),
      field('su-title', 'Planner title', titleIn, 'Leave blank to use the suggestion.')),
    el('section', { class: 'card' }, el('h3', {}, 'Home'),
      field('su-city', 'Home city', cityIn),
      field('su-airport', 'Home airport code', airIn, 'Optional. Three letters, used for flight links.')),
    el('section', { class: 'card' }, el('h3', {}, 'Program dates'),
      el('p', { class: 'muted small' }, 'The first and last day of your program, stay or semester. The calendar covers exactly these dates.'),
      el('div', { class: 'date-pair' },
        el('div', { class: 'field' }, el('label', { for: 'su-start' }, 'Start'), startIn),
        el('div', { class: 'field' }, el('label', { for: 'su-end' }, 'End'), endIn))),
    el('section', { class: 'card' }, el('h3', {}, 'Currency'),
      field('su-currency', 'Prices are shown in', curSel), otherIn,
      el('p', { class: 'muted small' }, 'All prices are estimates. Nothing is converted.')),
    el('section', { class: 'card' }, el('h3', {}, 'Breaks & time off'),
      el('p', { class: 'muted small' }, 'Optional. Breaks and holidays count as free days; exams and busy times don’t.'),
      breaksBox, el('div', {}, addBreak)),
    el('section', { class: 'card' }, el('h3', {}, 'Places'), placesBox),
    el('section', { class: 'card' }, el('h3', {}, 'Researched guides (optional)'),
      researchChoice({ name: 'su-research', on: d.research === true, onChange: (v) => { d.research = v; } })),
    el('section', { class: 'card finish-card' }, problemsBox, finishBtn, status));

  refreshPlaces();
  clear(root);
  root.append(node);
  mounted = { root, node, refresh: refreshAll };
}

async function suggest(ctx, refresh) {
  const d = draft;
  d.suggestNote = '';
  const cur = currencyOf(d);
  if (!txt(d.city)) d.suggestNote = 'Add your home city first.';
  else if (!/^[A-Z]{3}$/.test(cur)) d.suggestNote = 'Pick a currency first.';
  if (d.suggestNote || !ctx.sample) { refresh(); return; }
  d.asking = true;
  refresh();
  try {
    const data = await ctx.sample.json(buildPlacesPrompt({ homeCity: txt(d.city), homeAirport: normaliseAirport(d.airport), currency: cur }));
    const r = suggestionsFrom(data, cur);
    if (r.notAList) d.suggestNote = 'Claude’s answer couldn’t be used. Try again, or add places by hand.';
    else {
      d.suggestions = { places: r.places, keep: r.places.map(() => true), unusable: r.unusable };
      if (!r.places.length) d.suggestNote = 'None of the suggestions could be used. Try again, or add places by hand.';
    }
  } catch (e) {
    d.suggestNote = e && e.code === 'not_granted'
      ? 'Claude wasn’t allowed to help on this page. Add places by hand below.'
      : 'Couldn’t get suggestions right now. Try again, or add places by hand.';
  } finally {
    d.asking = false;
    if (mounted) mounted.refresh(); else refresh();
  }
}

async function finish(store, ctx, refresh) {
  const d = draft;
  const form = formOf(d);
  d.problems = setupProblems(form);
  if (d.problems.length || d.saving) { refresh(); return; }
  d.saving = true;
  refresh();
  const name = txt(form.name);
  try {
    if (!d.savedSettings) {
      // Map centre for the new planner; setup still finishes without it.
      const at = await lookUpHome(txt(form.city), normaliseAirport(form.airport), ctx.sample);
      await store.completeSetup({
        ...(at ? { homeLat: at.lat, homeLng: at.lng } : {}),
        plannerName: plannerTitle(form), ownerName: name, homeCity: txt(form.city),
        homeAirport: normaliseAirport(form.airport), currency: form.currency.trim().toUpperCase(), researchEnabled: d.research === true,
        start: form.start, end: form.end,
        periods: form.breaks.map((b) => ({ name: txt(b.name), start: b.start, end: b.end, kind: b.kind })),
      });
      d.savedSettings = true;
    }
    for (const p of placesToSave(d)) {
      if (d.added.has(p)) continue;
      await store.addDestination(p);
      d.added.add(p);
    }
    await store.joinGroup({ displayName: name });
    draft = freshDraft();
    mounted = null;
    ctx.navigate('#calendar');
  } catch (e) {
    d.saving = false;
    ctx.reportError(e);
    if (mounted) mounted.refresh(); else refresh();
  }
}

/** Draws the setup page, keeping the same nodes (and focus) across re-renders. */
export function render(root, state, store, ctx) {
  root.dataset.route = 'setup';
  latest.store = store;
  if (mounted && mounted.root === root && root.contains(mounted.node)) { mounted.refresh(); return; }
  build(root, state, store, ctx);
}
