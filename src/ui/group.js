// Group: who's in the group (names via user.profiles, never stored), the
// semester dates and breaks, and the departure date. The owner can edit the
// dates; everyone else sees them read-only. Writes only on Save.
import { el, clear, toast, inlineError } from './dom.js';
import { nightsBetween } from '../dates.js';
import { calendarSettings, isDate, shortDate, BIG_WINDOWS } from './calendar.js';
import { myId, owner, displayNames, canJoin, joinCard } from './me.js';
import { TIERS } from '../store.js';

const TIER_LABEL = { shoestring: 'Shoestring', mid: 'Mid', comfort: 'Comfort' };
const MAX_DAYS = 400;
// Unsaved edits survive the re-renders that every shared-state change causes.
const draft = {};
const kept = (key, fallback) => (typeof draft[key] === 'string' ? draft[key] : fallback);
function track(input, key) { input.addEventListener('input', () => { draft[key] = input.value; }); input.addEventListener('change', () => { draft[key] = input.value; }); return input; }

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

function periodsReadOnly(settings) {
  const { start, end, periods } = calendarSettings(settings);
  return el('div', { class: 'card' },
    el('h3', {}, 'Semester dates'),
    el('ul', { class: 'period-list plain' },
      el('li', {}, el('span', {}, 'Arrive Sydney'), el('span', { class: 'muted' }, shortDate(start))),
      periods.map((p) => el('li', {},
        el('span', {}, p.name, BIG_WINDOWS.includes(p.name) ? el('span', { class: 'big-label' }, 'Big trip window') : null),
        el('span', { class: 'muted' }, p.start === p.end ? shortDate(p.start) : `${shortDate(p.start)} – ${shortDate(p.end)}`))),
      el('li', {}, el('span', {}, 'Leave Sydney'), el('span', { class: 'muted' }, shortDate(end)))),
    el('p', { class: 'muted small' },
      `Default budget: ${TIER_LABEL[settings?.defaultTier] || 'Shoestring'}. Only the owner can change these.`));
}

function settingsForm(state, store, ctx) {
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

export function render(root, state, store, ctx) {
  const idInfo = myId(ctx.user);
  const ownerInfo = owner(ctx.user);
  const marker = el('h2', {}, 'Group');
  root.append(marker);
  if (!idInfo.known || !ownerInfo.known) {
    Promise.all([idInfo.promise, ownerInfo.promise]).then(() => {
      if (root.dataset.route === 'group' && marker.isConnected) { clear(root); render(root, state, store, ctx); }
    });
  }
  const uid = idInfo.value;
  if (canJoin(state, ctx, uid)) root.append(joinCard(store, ctx, 'You’re not in the group yet. Join so friends can see when you’re free.'));
  root.append(membersCard(state, ctx, uid));
  const isOwner = ownerInfo.value === true;
  root.append(isOwner && !ctx.viewOnly ? settingsForm(state, store, ctx) : periodsReadOnly(state?.settings));
}
