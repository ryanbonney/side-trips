// Find a trip (last minute): pick dates, tier and sort; see destinations that fit with cost,
// travel time and friends free. Suggests, never decides: the finder only ranks. A trip is created
// only after someone taps a card AND confirms "Create trip to X for these dates?".
import { el, clear, inlineError } from './dom.js';
import { DESTINATIONS } from '../destinations.js';
import { formatRange } from '../budget.js';
import { rankDestinations } from '../finder.js';
import { freeCountByDate } from '../store.js';
import { calendarSettings, shortDate } from './calendar.js';
import {
  comingWeekend, checkDates, formatMins, nightsText, votesByDest, TIERS, TIER_LABEL, SORTS, TAGS, tierOf,
} from './trip-logic.js';

// Kept across re-renders. paramsKey remembers which hash params were last adopted, so a new
// "Plan a trip for these dates" from the calendar replaces the inputs but a re-render does not.
const ui = { start: null, end: null, tier: null, sort: 'group', people: null, confirm: null, busy: false, paramsKey: null };

function seg(options, current, onPick, label) {
  return el('div', { class: `segmented n${options.length}`, role: 'group', 'aria-label': label },
    options.map(([value, text]) => el('button', {
      type: 'button', class: current === value ? 'seg on' : 'seg', 'aria-pressed': current === value ? 'true' : 'false',
      onclick: () => onPick(value),
    }, text)));
}

// Async work redraws with the latest render's arguments, never a stale closure's.
let latest = null;
const rerender = () => { const L = latest; if (L && L.root.dataset.route === 'find') { clear(L.root); render(L.root, L.state, L.store, L.ctx); } };

export function render(root, state, store, ctx) {
  latest = { root, state, store, ctx };
  root.append(el('h2', {}, 'Find a trip'));

  const p = ctx.params || {};
  const key = `${p.start || ''}|${p.end || ''}`;
  if (key !== ui.paramsKey) {
    ui.paramsKey = key;
    if (p.start || p.end) { ui.start = p.start || ''; ui.end = p.end || ''; ui.confirm = null; }
  }
  if (ui.start === null) ({ start: ui.start, end: ui.end } = comingWeekend());
  const tier = ui.tier || tierOf(null, state?.settings?.defaultTier);

  const start = el('input', { type: 'date', id: 'find-start', value: ui.start });
  const end = el('input', { type: 'date', id: 'find-end', value: ui.end, min: ui.start || null });
  const onDates = () => { ui.start = start.value; ui.end = end.value; ui.confirm = null; rerender(); };
  start.addEventListener('change', onDates);
  end.addEventListener('change', onDates);

  root.append(el('div', { class: 'card find-controls' },
    el('div', { class: 'date-pair' },
      el('div', { class: 'field' }, el('label', { for: 'find-start' }, 'From'), start),
      el('div', { class: 'field' }, el('label', { for: 'find-end' }, 'To'), end)),
    el('div', { class: 'field' }, el('span', { class: 'field-label' }, 'Budget'),
      seg(TIERS.map((t) => [t, TIER_LABEL[t]]), tier, (v) => { ui.tier = v; rerender(); }, 'Budget tier')),
    el('div', { class: 'field' }, el('span', { class: 'field-label' }, 'Sort'),
      seg(SORTS, ui.sort, (v) => { ui.sort = v; rerender(); }, 'Sort'))));

  const problem = checkDates(ui.start, ui.end, { required: true });
  if (problem) { root.append(inlineError(problem)); return; }

  const { start: calStart, end: calEnd, periods } = calendarSettings(state?.settings);
  const memberIds = Object.keys(state?.members || {});
  const free = freeCountByDate({ ...state, settings: { start: calStart, end: calEnd } }, periods, memberIds);
  let rows;
  try {
    rows = rankDestinations({
      destinations: DESTINATIONS, start: ui.start, end: ui.end, tier, travellers: 1,
      freeCountByDate: free, votesByDest: votesByDest(state?.trips, state?.votes), sort: ui.sort,
    });
  } catch {
    root.append(inlineError('Those dates don’t work. Pick a start and an end date.'));
    return;
  }
  const freeCount = rows[0]?.freeCount ?? 0;
  const people = ui.people || (freeCount >= 1 ? freeCount : 2);
  if (people !== 1) {
    // Re-rank with the real head-count: mid and comfort stays are split between people.
    rows = rankDestinations({
      destinations: DESTINATIONS, start: ui.start, end: ui.end, tier, travellers: people,
      freeCountByDate: free, votesByDest: votesByDest(state?.trips, state?.votes), sort: ui.sort,
    });
  }

  const peopleInput = el('input', { type: 'number', id: 'find-people', min: '1', max: '20', step: '1', value: String(people), inputmode: 'numeric' });
  peopleInput.addEventListener('change', () => {
    const n = Number(peopleInput.value);
    ui.people = Number.isInteger(n) && n >= 1 && n <= 20 ? n : null;
    rerender();
  });
  const nights = rows[0]?.nights ?? null;
  root.append(el('div', { class: 'row find-summary' },
    el('p', { class: 'muted small' },
      `${shortDate(ui.start)} – ${shortDate(ui.end)}`, nights != null ? ` · ${nightsText(nights)}` : '',
      memberIds.length ? ` · ${freeCount} of ${memberIds.length} friends free every day` : ''),
    el('label', { class: 'people', for: 'find-people' }, el('span', { class: 'small' }, 'Cost split for'), peopleInput)));

  if (!rows.length) {
    root.append(el('p', { class: 'muted' }, 'Nothing on the list fits a trip that short. Try a longer window.'));
    return;
  }

  const create = (dest) => {
    ui.busy = true; rerender();
    Promise.resolve()
      .then(() => store.addTrip({ destId: dest.id, start: ui.start, end: ui.end, tags: dest.tags.filter((t) => TAGS.includes(t)) }))
      .then((id) => { ui.confirm = null; ui.busy = false; ctx.navigate(`#trip/${encodeURIComponent(id)}`); })
      .catch((e) => { ui.busy = false; ctx.reportError(e); rerender(); });
  };

  root.append(el('ul', { class: 'plain dest-list' }, rows.map(({ dest, total, freeCount: f, votes }) => {
    const how = dest.iata ? 'Fly' : dest.ground === 'train' ? 'Train' : dest.ground === 'bus' ? 'Bus' : 'Drive';
    const asking = ui.confirm === dest.id;
    return el('li', { class: asking ? 'card dest asking' : 'card dest' },
      el('button', {
        type: 'button', class: 'dest-main', 'aria-expanded': asking ? 'true' : 'false',
        disabled: ctx.viewOnly, onclick: () => { ui.confirm = asking ? null : dest.id; rerender(); },
      },
      el('span', { class: 'dest-name' }, dest.name, el('span', { class: 'muted small' }, ` · ${dest.region}`)),
      el('span', { class: 'dest-cost' }, `${formatRange(total)} pp`),
      el('span', { class: 'muted small dest-meta' },
        `${how} · about ${formatMins(dest.travelMins)}`,
        memberIds.length ? ` · ${f} of ${memberIds.length} free` : '',
        votes ? ` · votes ${votes > 0 ? '+' : ''}${votes}` : '')),
      asking ? el('div', { class: 'confirm', role: 'group', 'aria-label': 'Confirm' },
        el('p', {}, `Create trip to ${dest.name} for these dates?`),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'primary', disabled: ui.busy, onclick: () => create(dest) }, ui.busy ? 'Creating…' : 'Create trip'),
          el('button', { type: 'button', onclick: () => { ui.confirm = null; rerender(); } }, 'Cancel'))) : null);
  })));
  if (ctx.viewOnly) root.append(el('p', { class: 'muted small' }, 'Sign in and join to turn one of these into a trip.'));
}
