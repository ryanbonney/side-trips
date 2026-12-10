// Group: who's in the group (names: self-entered, else profile, never copied into the data), my own
// details, and the planner's dates and breaks. The owner of a set-up planner edits the planner
// settings and places here; the legacy Sydney planner keeps its semester-dates form. Everyone
// else sees the dates read-only. Writes only on Save (or a place's Hide / Delete / Add tap).
import { researchChoice } from './research-choice.js';
import { PHOTO_CREDITS } from '../photos.js';
import { el, clear, toast, inlineError } from './dom.js';
import { nightsBetween } from '../dates.js';
import { CURRENCIES, normaliseAirport } from '../config.js';
import { calendarSettings, isDate, shortDate, BIG_WINDOWS, kindLabel } from './calendar.js';
import { myId, owner, displayNames, canJoin, joinCard } from './me.js';
import { TIERS } from '../store.js';
import { BREAK_KINDS } from './setup.js';
import { placesCard } from './group-places.js';
import { scheduleCard } from './schedule-card.js';

const TIER_LABEL = { shoestring: 'Shoestring', mid: 'Mid', comfort: 'Comfort' };
const MAX_DAYS = 400;
const PERIOD_KINDS = ['break', 'holiday', 'exams', 'busy', 'study', 'teaching', 'orientation'];
export const HOME_CHANGE_WARNING = 'Existing places and prices stay as they are until you edit them or suggest places again.';

// ---- Pure helpers (tested under node) ----

const txt = (v) => (typeof v === 'string' ? v.trim() : '');
const canon = (v) => JSON.stringify(v ?? null);

/**
 * My details form -> the updateMe patch: only fields that differ from my member record, '' to clear.
 * { patch, problem }: problem is a message to show (nothing is saved then).
 */
export function detailsPatch(values, member) {
  const m = member && typeof member === 'object' ? member : {};
  const patch = {};
  for (const k of ['displayName', 'homeCity', 'homeAirport']) {
    if (values?.[k] === undefined) continue;
    let v = txt(values[k]);
    if (k === 'homeAirport' && v) {
      const a = normaliseAirport(v);
      if (!a) return { patch: {}, problem: 'Use a 3-letter airport code, like BOS, or leave it blank.' };
      v = a;
    }
    if (k === 'displayName' && v.length > 40) return { patch: {}, problem: 'Keep your name to 40 characters.' };
    if (k === 'homeCity' && v.length > 80) return { patch: {}, problem: 'Keep the city to 80 characters.' };
    if (v !== txt(m[k])) patch[k] = v;
  }
  return { patch, problem: null };
}

/**
 * Planner settings form -> { patch, problems, homeChanged }. patch holds only changed settings
 * (a changed airport also refreshes `home`). homeChanged: home city, airport or currency differ
 * from what's saved, so the owner is warned that places and prices are not converted.
 */
export function settingsChanges(form, saved) {
  const f = form && typeof form === 'object' ? form : {};
  const s = saved && typeof saved === 'object' ? saved : {};
  const problems = [];
  const plannerName = txt(f.plannerName);
  const ownerName = txt(f.ownerName);
  const homeCity = txt(f.homeCity);
  const airportText = txt(f.homeAirport);
  const homeAirport = airportText ? normaliseAirport(airportText) : null;
  const currency = txt(f.currency).toUpperCase();
  if (!plannerName || plannerName.length > 40) problems.push('Add a planner name (up to 40 characters).');
  if (ownerName.length > 40) problems.push('Your name must be at most 40 characters.');
  if (!homeCity || homeCity.length > 80) problems.push('Add your home city (up to 80 characters).');
  if (airportText && !homeAirport) problems.push('The home airport must be a 3-letter code, like BOS, or left blank.');
  if (!/^[A-Z]{3}$/.test(currency)) problems.push('Pick a currency, or type a 3-letter code like USD.');
  if (!isDate(f.start) || !isDate(f.end)) problems.push('Add a valid start and end date.');
  else if (f.end < f.start) problems.push('The end date must be on or after the start date.');
  else if (nightsBetween(f.start, f.end) > MAX_DAYS) problems.push(`The dates can cover at most ${MAX_DAYS} days.`);
  if (f.defaultTier !== undefined && !TIERS.includes(f.defaultTier)) problems.push('Pick a budget tier.');
  const breaks = Array.isArray(f.breaks) ? f.breaks : [];
  const periods = breaks.map((b, i) => {
    const r = b && typeof b === 'object' ? b : {};
    const n = `Break ${i + 1}`;
    const name = txt(r.name);
    if (!name || name.length > 60) problems.push(`${n}: add a name (up to 60 characters).`);
    if (!isDate(r.start) || !isDate(r.end)) problems.push(`${n}: add a valid from and to date.`);
    else if (r.end < r.start) problems.push(`${n}: the to date is before the from date.`);
    if (!PERIOD_KINDS.includes(r.kind)) problems.push(`${n}: pick a kind.`);
    return { name, start: r.start, end: r.end, kind: r.kind };
  });
  const savedAirport = normaliseAirport(s.homeAirport);
  const homeChanged = homeCity !== txt(s.homeCity) || (homeAirport || null) !== savedAirport
    || (/^[A-Z]{3}$/.test(currency) && currency !== txt(s.currency).toUpperCase());
  if (problems.length) return { patch: {}, problems, homeChanged };
  const next = { plannerName, ownerName, homeCity, homeAirport, currency, start: f.start, end: f.end, periods };
  if (f.defaultTier !== undefined) next.defaultTier = f.defaultTier;
  if (typeof f.researchEnabled === 'boolean') next.researchEnabled = f.researchEnabled;
  const patch = {};
  for (const [k, v] of Object.entries(next)) {
    const before = k === 'homeAirport' ? savedAirport : k === 'periods' ? (Array.isArray(s.periods) ? s.periods.map((p) => ({ name: p?.name, start: p?.start, end: p?.end, kind: p?.kind })) : null) : s[k];
    // A text field never saved and one saved empty are the same.
    const same = typeof v === 'string' && (before === undefined || before === null || typeof before === 'string') ? v === txt(before) : canon(v) === canon(before);
    if (!same) patch[k] = v;
  }
  if ('homeAirport' in patch) patch.home = homeAirport || '';
  // A new home city makes the saved map centre wrong: clear it rather than look it up again.
  if ('homeCity' in patch && (s.homeLat != null || s.homeLng != null)) { patch.homeLat = null; patch.homeLng = null; }
  return { patch, problems, homeChanged };
}

// ---- Page ----

// Unsaved edits survive the re-renders that every shared-state change causes.
const draft = {};
const kept = (key, fallback) => (typeof draft[key] === 'string' ? draft[key] : fallback);
function track(input, key, after) {
  const on = () => { draft[key] = input.value; if (after) after(); };
  input.addEventListener('input', on);
  input.addEventListener('change', on);
  return input;
}
// The planner-settings draft: fields hold only what the owner has touched; breaks is a whole list once touched.
const plan = { fields: {}, breaks: null, seq: 0, saving: false };
const details = { values: {}, saving: false };

// Async work redraws with the latest render's arguments, never a stale closure's.
let latest = null;
const rerender = () => {
  const L = latest;
  if (!L || L.root.dataset.route !== 'group') return;
  if (typeof L.ctx.refresh === 'function') { L.ctx.refresh(); return; }
  clear(L.root); render(L.root, L.state, L.store, L.ctx);
};

function membersCard(state, ctx, uid) {
  const ids = Object.keys(state?.members || {});
  const list = el('ul', { class: 'members plain' });
  const card = el('div', { class: 'card' }, el('h3', {}, `Who’s in (${ids.length})`), list);
  if (!ids.length) {
    list.append(el('li', { class: 'muted' }, 'No one has joined yet.'));
    return card;
  }
  // Draw placeholders now, fill names when profiles() resolves.
  const slots = {};
  for (const id of ids) {
    slots[id] = el('span', { class: 'name' }, '…');
    list.append(el('li', {}, slots[id], id === uid ? el('span', { class: 'muted' }, ' (you)') : null));
  }
  displayNames(ctx.user, ids, state?.members).then((names) => {
    for (const id of ids) slots[id].textContent = names[id].name;
  });
  return card;
}

function myDetailsCard(member, store, ctx) {
  const v = details.values;
  const value = (k) => (typeof v[k] === 'string' ? v[k] : (typeof member?.[k] === 'string' ? member[k] : ''));
  const input = (id, k, attrs) => {
    const i = el('input', { id, type: 'text', ...attrs, value: value(k) });
    const on = () => { v[k] = i.value; };
    i.addEventListener('input', on);
    i.addEventListener('change', on);
    return i;
  };
  const plannerAirport = ctx.config?.homeAirport || '';
  const name = input('me-name', 'displayName', { maxlength: '40', autocomplete: 'nickname' });
  const city = input('me-city', 'homeCity', { maxlength: '80', placeholder: ctx.config?.homeCity || '' });
  const airport = input('me-airport', 'homeAirport', { maxlength: '3', placeholder: plannerAirport, autocapitalize: 'characters' });
  const errBox = el('div', {});
  const save = el('button', { type: 'submit', class: 'primary', disabled: details.saving }, details.saving ? 'Saving…' : 'Save my details');
  const form = el('form', { class: 'card my-details' },
    el('h3', {}, 'My details'),
    el('div', { class: 'field' }, el('label', { for: 'me-name' }, 'What the group calls you'), name,
      el('p', { class: 'muted small' }, 'Optional. Leave blank to use your Claude profile name.')),
    el('div', { class: 'date-pair' },
      el('div', { class: 'field' }, el('label', { for: 'me-city' }, 'Flying from (city)'), city),
      el('div', { class: 'field' }, el('label', { for: 'me-airport' }, 'Airport code'), airport)),
    el('p', { class: 'muted small' }, plannerAirport
      ? `Used for your flight links. Leave blank to fly from ${plannerAirport}.`
      : 'Used for your flight links. Optional.'),
    errBox, save);
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    clear(errBox);
    const { patch, problem } = detailsPatch({ displayName: name.value, homeCity: city.value, homeAirport: airport.value }, member);
    if (problem) { errBox.append(inlineError(problem)); airport.focus(); return; }
    if (!Object.keys(patch).length) { details.values = {}; toast('Nothing to change.'); rerender(); return; }
    details.saving = true; save.disabled = true;
    Promise.resolve()
      .then(() => store.updateMe(patch))
      .then(() => { details.values = {}; toast('Your details are saved.'); })
      .catch((e) => ctx.reportError(e))
      .finally(() => { details.saving = false; rerender(); });
  });
  return form;
}

function periodsReadOnly(settings, config) {
  const { start, end, periods } = calendarSettings(settings);
  const city = config?.homeCity || 'home';
  const legacy = settings?.setupDone !== true;
  return el('div', { class: 'card' },
    el('h3', {}, legacy ? 'Semester dates' : 'Dates and breaks'),
    el('ul', { class: 'period-list plain' },
      el('li', {}, el('span', {}, `Arrive ${city}`), el('span', { class: 'muted' }, shortDate(start))),
      periods.map((p) => el('li', {},
        el('span', {}, p.name, BIG_WINDOWS.includes(p.name) ? el('span', { class: 'big-label' }, 'Big trip window') : null,
          legacy ? null : el('span', { class: 'muted small' }, ` · ${kindLabel(p.kind)}`)),
        el('span', { class: 'muted' }, p.start === p.end ? shortDate(p.start) : `${shortDate(p.start)} – ${shortDate(p.end)}`))),
      el('li', {}, el('span', {}, `Leave ${city}`), el('span', { class: 'muted' }, shortDate(end)))),
    el('p', { class: 'muted small' },
      `Default budget: ${TIER_LABEL[settings?.defaultTier] || 'Shoestring'}. Only the owner can change these.`));
}

// The legacy Sydney planner's form, unchanged: leave date, each semester period's dates and the tier.
function semesterForm(state, store, ctx) {
  const s = state?.settings || {};
  const { start, end, periods } = calendarSettings(s);
  const rows = periods.map((p, i) => ({
    p,
    from: track(el('input', { type: 'date', value: kept(`${i}:${p.name}:start`, p.start), 'aria-label': `${p.name} start` }), `${i}:${p.name}:start`),
    to: track(el('input', { type: 'date', value: kept(`${i}:${p.name}:end`, p.end), 'aria-label': `${p.name} end` }), `${i}:${p.name}:end`),
  }));
  const departure = track(el('input', { type: 'date', id: 'set-end', value: kept('end', end), min: start }), 'end');
  const tierNow = kept('tier', s.defaultTier || 'shoestring');
  const tier = track(el('select', { id: 'set-tier' }, TIERS.map((t) => el('option', { value: t, selected: tierNow === t }, TIER_LABEL[t]))), 'tier');
  const errBox = el('div', {});
  const save = el('button', { type: 'submit', class: 'primary' }, 'Save dates');

  const form = el('form', { class: 'card settings-form' },
    el('h3', {}, 'Semester dates'),
    el('p', { class: 'muted small' }, 'You’re the owner, so you can change these. The calendar follows them.'),
    el('div', { class: 'field' }, el('label', { for: 'set-end' }, 'Leave Sydney (calendar ends)'), departure),
    rows.map((r) => el('fieldset', { class: 'period-row' },
      el('legend', {}, r.p.name),
      el('label', {}, el('span', { class: 'muted small' }, 'From'), r.from),
      el('label', {}, el('span', { class: 'muted small' }, 'To'), r.to))),
    el('div', { class: 'field' }, el('label', { for: 'set-tier' }, 'Default budget tier'), tier),
    errBox, save);

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    clear(errBox);
    const problems = [];
    const nextEnd = departure.value;
    if (!isDate(nextEnd)) problems.push('Pick a leave date.');
    else if (nextEnd < start) problems.push('The leave date must be after you arrive.');
    else if (nightsBetween(start, nextEnd) > MAX_DAYS) problems.push('The leave date is more than a year after you arrive.');
    const nextPeriods = rows.map((r) => {
      const a = r.from.value; const b = r.to.value;
      if (!isDate(a) || !isDate(b)) problems.push(`${r.p.name}: pick both dates.`);
      else if (b < a) problems.push(`${r.p.name}: the end is before the start.`);
      return { ...r.p, start: a, end: b };
    });
    if (!TIERS.includes(tier.value)) problems.push('Pick a budget tier.');
    if (problems.length) { errBox.append(inlineError(problems.join(' '))); return; }
    save.disabled = true;
    Promise.resolve()
      .then(() => store.updateSettings({ end: nextEnd, periods: nextPeriods, defaultTier: tier.value }))
      .then(() => { for (const k of Object.keys(draft)) delete draft[k]; toast('Dates saved.'); })
      .catch((e) => {
        if (e instanceof Error && e.message === 'settings-missing' && !e.code) {
          toast('The group’s settings haven’t been set up yet, so that didn’t save.');
        } else ctx.reportError(e);
      })
      .finally(() => { save.disabled = false; });
  });
  return form;
}

// ---- Planner settings (owner of a set-up planner) ----

function savedForm(s) {
  return {
    plannerName: typeof s.plannerName === 'string' ? s.plannerName : '',
    ownerName: typeof s.ownerName === 'string' ? s.ownerName : '',
    homeCity: typeof s.homeCity === 'string' ? s.homeCity : '',
    homeAirport: typeof s.homeAirport === 'string' ? s.homeAirport : '',
    currency: typeof s.currency === 'string' ? s.currency : '',
    start: typeof s.start === 'string' ? s.start : '',
    end: typeof s.end === 'string' ? s.end : '',
    defaultTier: TIERS.includes(s.defaultTier) ? s.defaultTier : 'shoestring',
    research: s.researchEnabled === true ? 'on' : 'off',
  };
}

function plannerSettingsForm(state, store, ctx) {
  const s = state?.settings || {};
  const base = savedForm(s);
  const val = (k) => (typeof plan.fields[k] === 'string' ? plan.fields[k] : base[k]);
  // Until touched, the breaks shown are what's saved (re-read every render, so a saved change shows up).
  const breaks = plan.breaks || (Array.isArray(s.periods) ? s.periods : []).map((p) => ({
    id: ++plan.seq, name: p?.name || '', start: p?.start || '', end: p?.end || '', kind: p?.kind || 'break',
  }));
  const touchBreaks = () => { if (!plan.breaks) plan.breaks = breaks; };

  const warning = el('p', { class: 'banner warn', role: 'status' }, HOME_CHANGE_WARNING);
  const formValues = () => ({
    plannerName: val('plannerName'), ownerName: val('ownerName'), homeCity: val('homeCity'), homeAirport: val('homeAirport'),
    currency: val('currencyPick') === 'other' ? val('currencyOther') : (val('currencyPick') || base.currency),
    start: val('start'), end: val('end'), defaultTier: val('defaultTier'), breaks,
    researchEnabled: val('research') === 'on',
  });
  const syncWarning = () => { warning.hidden = !settingsChanges(formValues(), s).homeChanged; };
  const input = (id, k, attrs) => {
    const i = el('input', { id, ...attrs, value: val(k) });
    const on = () => { plan.fields[k] = i.value; syncWarning(); };
    i.addEventListener('input', on);
    i.addEventListener('change', on);
    return i;
  };

  const known = CURRENCIES.includes(base.currency);
  base.currencyPick = known ? base.currency : 'other';
  base.currencyOther = known ? '' : base.currency;
  const curSel = el('select', { id: 'ps-currency' },
    CURRENCIES.map((c) => el('option', { value: c, selected: val('currencyPick') === c }, c)),
    el('option', { value: 'other', selected: val('currencyPick') === 'other' }, 'Other'));
  const other = input('ps-currency-other', 'currencyOther', { type: 'text', maxlength: '3', placeholder: 'e.g. JPY', 'aria-label': 'Currency code' });
  other.hidden = val('currencyPick') !== 'other';
  curSel.addEventListener('change', () => { plan.fields.currencyPick = curSel.value; other.hidden = curSel.value !== 'other'; syncWarning(); });

  const tier = el('select', { id: 'ps-tier' }, TIERS.map((t) => el('option', { value: t, selected: val('defaultTier') === t }, TIER_LABEL[t])));
  tier.addEventListener('change', () => { plan.fields.defaultTier = tier.value; });

  const rowsBox = el('div', { class: 'break-rows' });
  if (!breaks.length) rowsBox.append(el('p', { class: 'muted small' }, 'No breaks yet. Weekends count as free unless they fall in exams or busy times.'));
  breaks.forEach((b, i) => {
    const n = i + 1;
    const kinds = BREAK_KINDS.includes(b.kind) || !PERIOD_KINDS.includes(b.kind) ? BREAK_KINDS : [...BREAK_KINDS, b.kind];
    const bound = (node, key) => {
      node.value = b[key];
      const on = () => { touchBreaks(); b[key] = node.value; };
      node.addEventListener('input', on);
      node.addEventListener('change', on);
      return node;
    };
    const kind = bound(el('select', { 'aria-label': `Break ${n} kind` }, kinds.map((k) => el('option', { value: k }, kindLabel(k)))), 'kind');
    const remove = el('button', { type: 'button', class: 'linkish' }, 'Remove');
    remove.addEventListener('click', () => { touchBreaks(); plan.breaks = plan.breaks.filter((x) => x.id !== b.id); rerender(); });
    rowsBox.append(el('fieldset', { class: 'period-row break-row' },
      el('legend', {}, `Break ${n}`),
      el('label', { class: 'span2' }, el('span', { class: 'muted small' }, 'Name'),
        bound(el('input', { type: 'text', maxlength: '60', placeholder: 'e.g. Spring break' }), 'name')),
      el('label', {}, el('span', { class: 'muted small' }, 'From'), bound(el('input', { type: 'date' }), 'start')),
      el('label', {}, el('span', { class: 'muted small' }, 'To'), bound(el('input', { type: 'date' }), 'end')),
      el('label', {}, el('span', { class: 'muted small' }, 'Kind'), kind),
      el('div', { class: 'break-remove' }, remove)));
  });
  const addBreak = el('button', { type: 'button' }, 'Add a break');
  addBreak.addEventListener('click', () => { touchBreaks(); plan.breaks.push({ id: ++plan.seq, name: '', start: '', end: '', kind: 'break' }); rerender(); });

  const errBox = el('div', {});
  const save = el('button', { type: 'submit', class: 'primary', disabled: plan.saving }, plan.saving ? 'Saving…' : 'Save settings');
  const touched = Object.keys(plan.fields).length > 0 || !!plan.breaks;
  const undo = touched ? el('button', { type: 'button', onclick: () => { plan.fields = {}; plan.breaks = null; rerender(); } }, 'Undo changes') : null;
  const field = (id, label, node, hint) => el('div', { class: 'field' }, el('label', { for: id }, label), node, hint ? el('p', { class: 'muted small' }, hint) : null);

  const form = el('form', { class: 'card settings-form planner-settings' },
    el('h3', {}, 'Planner settings'),
    el('p', { class: 'muted small' }, 'You’re the owner, so you can change these. The calendar follows them.'),
    field('ps-title', 'Planner name', input('ps-title', 'plannerName', { type: 'text', maxlength: '40' })),
    field('ps-owner', 'Your name', input('ps-owner', 'ownerName', { type: 'text', maxlength: '40' })),
    el('h4', {}, 'Home'),
    field('ps-city', 'Home city', input('ps-city', 'homeCity', { type: 'text', maxlength: '80' })),
    field('ps-airport', 'Home airport code', input('ps-airport', 'homeAirport', { type: 'text', maxlength: '3', autocapitalize: 'characters' }), 'Optional. Three letters, used for flight links.'),
    field('ps-currency', 'Prices are shown in', curSel), other,
    warning,
    el('h4', {}, 'Program dates'),
    el('div', { class: 'date-pair' },
      field('ps-start', 'Start', input('ps-start', 'start', { type: 'date' })),
      field('ps-end', 'End', input('ps-end', 'end', { type: 'date' }))),
    el('h4', {}, 'Breaks & time off'),
    el('p', { class: 'muted small' }, 'Breaks and holidays count as free days; exams and busy times don’t.'),
    rowsBox, el('div', {}, addBreak),
    field('ps-tier', 'Default budget tier', tier),
    el('h4', {}, 'Researched guides'),
    researchChoice({ name: 'ps-research', on: val('research') === 'on', onChange: (v) => { plan.fields.research = v ? 'on' : 'off'; } }),
    errBox, el('div', { class: 'row' }, save, undo));
  syncWarning();

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    clear(errBox);
    const { patch, problems } = settingsChanges(formValues(), s);
    if (problems.length) { errBox.append(el('ul', { class: 'plain', role: 'alert' }, problems.map((p) => el('li', { class: 'inline-error' }, p)))); return; }
    if (!Object.keys(patch).length) { plan.fields = {}; plan.breaks = null; toast('Nothing to change.'); rerender(); return; }
    plan.saving = true; save.disabled = true;
    Promise.resolve()
      .then(() => store.updateSettings(patch))
      .then(() => { plan.fields = {}; plan.breaks = null; toast('Settings saved.'); })
      .catch((e) => ctx.reportError(e))
      .finally(() => { plan.saving = false; rerender(); });
  });
  return form;
}

/** Source and licence of each built-in place photo; nothing while only drawn placeholders are in use. */
function photoCredits() {
  if (!PHOTO_CREDITS.length) return null;
  return el('details', { class: 'card photo-credits' },
    el('summary', {}, 'Photo credits'),
    el('ul', { class: 'plain small' }, PHOTO_CREDITS.map((c) => el('li', {},
      el('a', { href: c.source }, c.title), ` by ${c.author} · ${c.licence}`))));
}

export function render(root, state, store, ctx) {
  latest = { root, state, store, ctx };
  try { renderGroup(root, state, store, ctx); } finally { const c = photoCredits(); if (c) root.append(c); }
}

function renderGroup(root, state, store, ctx) {
  const idInfo = myId(ctx.user);
  const ownerInfo = owner(ctx.user);
  const marker = el('h2', {}, 'Group');
  root.append(marker);
  if (!idInfo.known || !ownerInfo.known) {
    Promise.all([idInfo.promise, ownerInfo.promise]).then(() => {
      if (root.dataset.route === 'group' && marker.isConnected) rerender();
    });
  }
  const uid = idInfo.value;
  if (canJoin(state, ctx, uid)) root.append(joinCard(store, ctx, 'You’re not in the group yet. Join so friends can see when you’re free.'));
  root.append(membersCard(state, ctx, uid));
  const me = uid ? state?.members?.[uid] : null;
  if (me && !ctx.viewOnly) root.append(myDetailsCard(me, store, ctx), scheduleCard(state, store, ctx, uid, rerender));
  const isOwner = ownerInfo.value === true;
  if (!isOwner || ctx.viewOnly) { root.append(periodsReadOnly(state?.settings, ctx.config)); return; }
  if (state?.settings?.setupDone === true) {
    root.append(plannerSettingsForm(state, store, ctx), placesCard(state, store, ctx, rerender));
  } else {
    root.append(semesterForm(state, store, ctx));
  }
}
