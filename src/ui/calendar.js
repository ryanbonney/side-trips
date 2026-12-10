// Calendar: a month grid from settings.start to settings.end. Uni periods are
// background bands coloured by kind, dated trips are bars, and each day shows
// how many friends are free. Two modes: "Pick dates" (tap start, tap end, then
// "Plan a trip for these dates") and "Mark my days" (tap toggles my free/busy).
// Suggests, never decides: the only write is setDay(), on a tap.
import { el, clear } from './dom.js';
import { DEFAULT_RANGE, UNSW_2027, daysIn, periodsOn, nightsBetween } from '../dates.js';
import { freeByDefault } from '../schedule.js';
import { freeCountByDate } from '../store.js';
import { byId } from '../destinations.js';
import { resolveTripPlace } from '../places.js';
import { myId, canJoin, joinCard } from './me.js';
import { myTripsFilter, travellersOf, statusOf } from './trip-logic.js';

export const BIG_WINDOWS = ['Flexibility week + Easter', 'Term 1 break'];
const KIND_ORDER = ['holiday', 'break', 'exams', 'busy', 'study', 'orientation', 'teaching'];
const KIND_LABEL = {
  teaching: 'Teaching', orientation: 'O-Week', study: 'Study period', exams: 'Exams', busy: 'Busy', break: 'Break', holiday: 'Public holiday',
};
// Kinds that get a k-<kind> class. Anything else is drawn plain (class names only from this list).
const KIND_CLASS = new Set(KIND_ORDER);

/** The legend and band label for a period kind. */
export const kindLabel = (k) => KIND_LABEL[k] || String(k);
const kindClass = (k) => (KIND_CLASS.has(k) ? `k-${k}` : '');
const MAX_DAYS = 400;
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Kept across re-renders (state updates re-render the view).
const ui = { mode: null, couldMark: false, start: null, end: null, trips: 'all' }; // trips: 'all' | 'mine'

export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Range and periods from settings, falling back to the defaults when malformed. */
export function calendarSettings(settings) {
  const s = settings || {};
  let start = s.start; let end = s.end;
  if (!isDate(start) || !isDate(end) || end < start || nightsBetween(start, end) > MAX_DAYS) {
    ({ start, end } = DEFAULT_RANGE);
  }
  const raw = Array.isArray(s.periods) ? s.periods : UNSW_2027;
  const periods = raw.filter((p) => p && typeof p === 'object' && isDate(p.start) && isDate(p.end)
    && p.start <= p.end && typeof p.kind === 'string');
  return { start, end, periods };
}

/** The strongest period kind on a date (holiday > break > exams > busy > study > orientation > teaching). */
export function kindOn(date, periods) {
  const kinds = periodsOn(date, periods).map((p) => p.kind);
  return KIND_ORDER.find((k) => kinds.includes(k)) || null;
}

const ms = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const mondayIndex = (date) => (new Date(ms(date)).getUTCDay() + 6) % 7;

/**
 * Months covering [start, end]: [{ key:'2027-01', label, weeks:[[iso|null ×7], …] }].
 * Days of the month outside the range are still listed (shown muted); null pads the weeks.
 */
export function monthsBetween(start, end) {
  const out = [];
  let [y, m] = start.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) {
    const first = iso(Date.UTC(y, m - 1, 1));
    const last = iso(Date.UTC(y, m, 0));
    const weeks = [];
    let week = new Array(mondayIndex(first)).fill(null);
    for (const d of daysIn(first, last)) {
      week.push(d);
      if (week.length === 7) { weeks.push(week); week = []; }
    }
    if (week.length) weeks.push(week.concat(new Array(7 - week.length).fill(null)));
    const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    out.push({ key: first.slice(0, 7), label, weeks });
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** Bar segments for one week: [{ id, col (1-7), span, place, going, label: '<place> · <going>', status }]. */
export function barsForWeek(week, trips, placeById = byId) {
  const days = week.filter(Boolean);
  if (!days.length) return [];
  const out = [];
  for (const [id, t] of Object.entries(trips || {})) {
    if (!t || !isDate(t.start) || !isDate(t.end) || t.end < t.start) continue;
    if (t.end < days[0] || t.start > days[days.length - 1]) continue;
    const from = t.start > days[0] ? t.start : days[0];
    const to = t.end < days[days.length - 1] ? t.end : days[days.length - 1];
    const col = week.indexOf(from) + 1;
    const span = week.indexOf(to) - week.indexOf(from) + 1;
    const place = resolveTripPlace(t, placeById)?.name || 'Trip';
    const going = travellersOf(t).length;
    out.push({ id, col, span, place, going, label: `${place} · ${going}`, status: statusOf(t) });
  }
  return out.sort((a, b) => a.col - b.col || b.span - a.span);
}

/** Runs of consecutive free dates, in list order (dates are consecutive days, so runs cross weeks and months). */
export function freeRuns(dates, isFree) {
  const out = [];
  let cur = null;
  for (const d of dates) {
    if (!isFree(d)) { cur = null; continue; }
    if (cur) { cur.end = d; cur.days += 1; } else { cur = { start: d, end: d, days: 1 }; out.push(cur); }
  }
  return out;
}

/** Per cell of a week: null when not free, else where the pill starts (s) and ends (e); week edges always close it. */
export function pillEnds(week, isFree) {
  const free = week.map((d) => !!d && isFree(d));
  return free.map((f, i) => (f ? { s: i === 0 || !free[i - 1], e: i === week.length - 1 || !free[i + 1] } : null));
}

/** 'just you' with no friends in the group, else how many friends are free for the whole stretch. */
export function stretchFriendsText(minFree, friendCount) {
  if (!friendCount) return 'just you';
  if (!minFree) return 'no friends free the whole time';
  return `${minFree} friend${minFree === 1 ? '' : 's'} free the whole time`;
}

export function shortDate(date) {
  return new Date(ms(date)).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function rangeText(a, b) {
  return a === b ? shortDate(a) : `${shortDate(a)} – ${shortDate(b)}`;
}

export function render(root, state, store, ctx) {
  const { start, end, periods } = calendarSettings(state?.settings);
  const members = state?.members || {};
  const memberIds = Object.keys(members);
  const free = freeCountByDate({ ...state, settings: { start, end } }, periods, memberIds);

  const idInfo = myId(ctx.user);
  const uid = idInfo.value;
  if (!idInfo.known) {
    // Re-render once the viewer's id is known, if the calendar is still showing.
    idInfo.promise.then(() => {
      if (root.dataset.route === 'calendar' && marker.isConnected) { clear(root); render(root, state, store, ctx); }
    });
  }
  const canMark = !!(uid && !ctx.viewOnly && members[uid]);
  // Start in "Mark my days" whenever marking becomes possible (e.g. right after joining).
  if (!canMark) ui.mode = 'pick';
  else if (!ui.couldMark) ui.mode = 'mine';
  ui.couldMark = canMark;
  const mine = state?.availability?.[uid]?.overrides || {};
  const mySchedule = state?.schedules?.[uid];
  const amFree = (d) => (mine[d] === 'free' || (mine[d] === undefined && freeByDefault(d, periods, mySchedule)));

  const rerender = () => { clear(root); render(root, state, store, ctx); };
  const marker = el('h2', {}, 'Calendar');
  root.append(marker);

  root.append(el('p', { class: 'muted' },
    memberIds.length
      ? `Numbers show how many of the ${memberIds.length} in the group are free that day.`
      : 'Dates and breaks for your planner. Free-day counts show up once friends join.'));

  if (canJoin(state, ctx, uid)) root.append(joinCard(store, ctx, 'Join to mark the days you’re free and plan trips with the group.'));

  // Big trip windows: one tap selects the whole window.
  const big = periods.filter((p) => BIG_WINDOWS.includes(p.name) && p.end >= start && p.start <= end);
  if (big.length) {
    root.append(el('div', { class: 'card big-windows' },
      el('h3', {}, 'Big trip windows'),
      el('ul', { class: 'plain' }, big.map((p) => el('li', {},
        el('span', {}, el('strong', {}, p.name), el('span', { class: 'muted' }, ` · ${rangeText(p.start, p.end)}`)),
        el('button', { type: 'button', onclick: () => { ui.mode = 'pick'; ui.start = p.start; ui.end = p.end; rerender(); } }, 'Pick these dates'))))));
  }

  if (canMark) {
    const seg = (mode, label) => el('button', {
      type: 'button', class: ui.mode === mode ? 'seg on' : 'seg', 'aria-pressed': ui.mode === mode ? 'true' : 'false',
      onclick: () => { ui.mode = mode; rerender(); },
    }, label);
    root.append(el('div', { class: 'segmented', role: 'group', 'aria-label': 'What tapping a day does' },
      seg('mine', 'Mark my days'), seg('pick', 'Pick trip dates')));
  }
  root.append(el('p', { class: 'muted small' }, ui.mode === 'mine'
    ? 'Tap a day to switch between free and busy for you. Weekends, breaks and (with a class schedule) class-free weekdays start free.'
    : 'Tap a start day, then an end day.'));

  // Selection panel
  if (ui.start && (!isDate(ui.start) || (ui.end && !isDate(ui.end)))) { ui.start = null; ui.end = null; }
  if (ui.mode === 'pick' && ui.start) {
    const a = ui.start; const b = ui.end || ui.start;
    const nights = nightsBetween(a, b);
    const allFree = memberIds.length ? Math.min(...daysIn(a, b).map((d) => free[d] ?? 0)) : null;
    root.append(el('div', { class: 'card selection', 'aria-live': 'polite' },
      el('p', {}, el('strong', {}, rangeText(a, b)),
        el('span', { class: 'muted' }, ui.end ? ` · ${nights} night${nights === 1 ? '' : 's'}` : ' · now tap an end day')),
      allFree != null && ui.end ? el('p', { class: 'muted small' }, `${allFree} of ${memberIds.length} free on every day`) : null,
      el('div', { class: 'row' },
        ui.end ? el('button', {
          type: 'button', class: 'primary',
          onclick: () => ctx.navigate(`#find?start=${encodeURIComponent(a)}&end=${encodeURIComponent(b)}`),
        }, 'Plan a trip for these dates') : null,
        el('button', { type: 'button', onclick: () => { ui.start = null; ui.end = null; rerender(); } }, 'Clear'))));
  }

  // Legend
  const kindsShown = KIND_ORDER.filter((k) => periods.some((p) => p.kind === k));
  root.append(el('ul', { class: 'legend plain', 'aria-label': 'Key' },
    kindsShown.map((k) => el('li', {}, el('span', { class: `swatch ${kindClass(k)}`, 'aria-hidden': 'true' }), kindLabel(k))),
    el('li', {}, el('span', { class: 'swatch trip-swatch', 'aria-hidden': 'true' }), 'Trip')));

  // My trips / All trips: which dated trips are drawn as bars.
  const datedTrips = Object.values(state?.trips || {}).some((t) => t && isDate(t.start) && isDate(t.end));
  if (!uid) ui.trips = 'all';
  if (uid && datedTrips) {
    const seg = (value, label) => el('button', {
      type: 'button', class: ui.trips === value ? 'seg on' : 'seg', 'aria-pressed': ui.trips === value ? 'true' : 'false',
      onclick: () => { if (ui.trips !== value) { ui.trips = value; rerender(); } },
    }, label);
    root.append(el('div', { class: 'segmented n2 trips-toggle', role: 'group', 'aria-label': 'Which trips to show' },
      seg('mine', 'My trips'), seg('all', 'All trips')));
  }
  const shownTrips = ui.trips === 'mine' ? myTripsFilter(state?.trips, uid) : state?.trips;
  const placeById = typeof ctx.placeById === 'function' ? ctx.placeById : byId;

  const onDay = (d) => {
    if (ui.mode === 'mine' && canMark) {
      const next = amFree(d) ? 'busy' : 'free';
      Promise.resolve().then(() => store.setDay(d, next)).catch((e) => ctx.reportError(e));
      return;
    }
    if (!ui.start || ui.end) { ui.start = d; ui.end = null; }
    else if (d < ui.start) { ui.end = ui.start; ui.start = d; }
    else ui.end = d;
    rerender();
  };

  const selA = ui.start; const selB = ui.end || ui.start;
  for (const month of monthsBetween(start, end)) {
    const inMonth = periods.filter((p) => p.start.slice(0, 7) <= month.key && p.end.slice(0, 7) >= month.key
      && p.end >= start && p.start <= end);
    const section = el('section', { class: 'month', 'aria-label': month.label },
      el('h3', {}, month.label),
      inMonth.length ? el('ul', { class: 'bands plain' }, inMonth.map((p) => el('li', { class: `band ${kindClass(p.kind)}` },
        el('span', {}, `${p.name} · ${rangeText(p.start, p.end)}`),
        BIG_WINDOWS.includes(p.name) ? el('span', { class: 'big-label' }, 'Big trip window') : null))) : null,
      el('div', { class: 'dow', 'aria-hidden': 'true' }, DOW.map((d) => el('span', {}, d))));
    for (const week of month.weeks) {
      const days = el('div', { class: 'days' }, week.map((d) => {
        if (!d) return el('span', { class: 'day pad', 'aria-hidden': 'true' });
        const day = String(Number(d.slice(8)));
        if (d < start || d > end) return el('span', { class: 'day out', 'aria-hidden': 'true' }, el('span', { class: 'num' }, day));
        const kind = kindOn(d, periods);
        const names = periodsOn(d, periods).map((p) => p.name);
        const isBig = periodsOn(d, periods).some((p) => BIG_WINDOWS.includes(p.name));
        const n = free[d] ?? 0;
        const cls = ['day', kind ? kindClass(kind) : '', isBig ? 'big' : '',
          selA && d >= selA && d <= selB ? 'sel' : '',
          canMark ? (amFree(d) ? 'me-free' : 'me-busy') : ''].filter(Boolean).join(' ');
        const label = [shortDate(d), ...names,
          memberIds.length ? `${n} of ${memberIds.length} free` : null,
          canMark ? (amFree(d) ? 'you’re free' : 'you’re busy') : null].filter(Boolean).join(', ');
        return el('button', {
          type: 'button', class: cls, 'aria-label': label,
          'aria-pressed': ui.mode === 'mine' && canMark ? String(amFree(d)) : null,
          onclick: () => onDay(d),
        },
        el('span', { class: 'num' }, day),
        memberIds.length ? el('span', { class: n ? 'count' : 'count zero' }, String(n)) : null);
      }));
      const bars = barsForWeek(week, shownTrips, placeById);
      section.append(el('div', { class: 'week' }, days,
        bars.length ? el('div', { class: 'bars' }, bars.map((b) => el('button', {
          type: 'button', class: `bar c${b.col} s${b.span} st-${b.status}`,
          'aria-label': `${b.place} trip, ${b.going} going`, onclick: () => ctx.navigate(`#trip/${encodeURIComponent(b.id)}`),
        }, b.label))) : null));
    }
    root.append(section);
  }
}
