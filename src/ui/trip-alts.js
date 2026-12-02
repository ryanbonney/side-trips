// "Suggest something else" on the trip page: my own alternative (an inline form that saves,
// edits or withdraws it) and everyone's alternatives with "I'd go for this" and "Use this".
// Suggests, never decides: every write is one tap about myself, and "Use this" needs a confirm tap.
// Friend text (notes, names, place names) goes in as textContent through el().
import { el, clear, toast, inlineError } from './dom.js';
import { displayNames } from './me.js';
import {
  altsFor, altProposal, altBackerIds, canUseAlt, checkAlt, useAltError, backAltError, altPlaceUsable, myVote, NOTE_MAX,
} from './trip-logic.js';
import { placePicker, resolvePick, sameAsTripPlace } from './place-picker.js';
import { CUSTOM_ID, validateCustomPlace } from '../places.js';

// Kept across re-renders: the open form and its unsaved values, and which alternative is asking to switch.
// where = the Where box: { text, destId, place, loading }; blank text means "same place".
const blankWhere = () => ({ text: '', destId: '', place: null, loading: false });
const form = { tripId: null, open: false, start: '', end: '', where: blankWhere(), note: '', busy: false };
const ui = { confirm: null, error: null }; // confirm/error keys are `${tripId}:${author}`

const placeName = (ctx, id) => (id ? ctx.placeById(id)?.name || null : null);
// "Use this" accepts only places still offered in this planner (hidden or deleted ones are refused).
const placeExists = (ctx) => (id) => altPlaceUsable({ destId: id }, ctx.places);

/** Opens (or closes) my alternative form for this trip, prefilled from my saved alternative. */
export function toggleAltForm(tripId, state, uid) {
  if (form.open && form.tripId === tripId) { form.open = false; return; }
  openAltForm(tripId, state, uid);
}

/** Opens my alternative form for this trip (Ideas → the trip page), prefilled from my saved alternative. */
export function openAltForm(tripId, state, uid) {
  if (form.open && form.tripId === tripId) return;
  const mine = uid ? state?.alts?.[uid]?.[tripId] : null;
  Object.assign(form, {
    tripId, open: true, busy: false,
    start: mine?.start || '', end: mine?.end || '', where: savedWhere(mine), note: typeof mine?.note === 'string' ? mine.note : '',
  });
}

// My saved alternative's place as a Where value. A saved planner place keeps its id even when it has
// since been hidden (saving then doesn't drop it); its name is filled in at render.
function savedWhere(alt) {
  if (alt?.destId === CUSTOM_ID && validateCustomPlace(alt.place).ok) return { text: alt.place.name, destId: CUSTOM_ID, place: alt.place, loading: false };
  if (typeof alt?.destId === 'string' && alt.destId) {
    return { text: '', destId: alt.destId, place: null, loading: false, saved: true };
  }
  return blankWhere();
}

export const altFormOpen = (tripId) => form.open && form.tripId === tripId;

/** The inline form under the vote row. */
export function altFormCard(tripId, trip, state, store, ctx, uid, rerender) {
  const mine = uid ? state?.alts?.[uid]?.[tripId] : null;
  const voted = myVote(state?.votes, uid, tripId);
  const errBox = el('div', {});
  const start = el('input', { type: 'date', id: 'alt-start', value: form.start });
  const end = el('input', { type: 'date', id: 'alt-end', value: form.end, min: form.start || null });
  const offered = (ctx.places || []).filter((p) => p && p.id !== trip.destId);
  // My saved place may since have been hidden: it stays as is (not pickable again) until the box is edited.
  if (form.where.saved && !form.where.text) form.where = { ...form.where, text: placeName(ctx, form.where.destId) || '' };
  const isStale = () => !!form.where.saved && form.where.destId !== CUSTOM_ID && !offered.some((p) => p.id === form.where.destId);
  const stale = isStale();
  const place = placePicker({
    id: 'alt-place', places: offered, known: ctx.places || [], value: form.where, config: ctx.config, sample: ctx.sample,
    placeholder: 'Same place, or type a city',
    note: stale ? `${placeName(ctx, form.where.destId) || 'Your saved place'} is no longer offered.` : 'Leave blank to keep the same place.',
    onChange: (v) => { form.where = v; },
  });
  const note = el('textarea', { id: 'alt-note', rows: '2', maxlength: String(NOTE_MAX), placeholder: 'e.g. cheap flights that weekend' });
  note.value = form.note;
  const sync = () => { form.start = start.value; form.end = end.value; form.note = note.value; };
  for (const input of [start, end, note]) { input.addEventListener('input', sync); input.addEventListener('change', sync); }
  start.addEventListener('change', () => { end.min = start.value || ''; });

  const run = (work, done) => {
    form.busy = true; rerender();
    Promise.resolve().then(work)
      .then(() => { form.open = false; toast(done); })
      .catch((e) => ctx.reportError(e))
      .finally(() => { form.busy = false; rerender(); });
  };
  const save = el('button', { type: 'submit', class: 'primary', disabled: form.busy }, form.busy ? 'Saving…' : (mine ? 'Save changes' : 'Suggest this'));
  const f = el('form', { class: 'card alt-form', 'aria-label': 'Suggest something else' },
    el('h3', {}, mine ? 'Your suggestion' : 'Suggest something else'),
    el('p', { class: 'muted small' }, 'Different dates, another place, or both.'),
    el('div', { class: 'date-pair' },
      el('div', { class: 'field' }, el('label', { for: 'alt-start' }, 'From'), start),
      el('div', { class: 'field' }, el('label', { for: 'alt-end' }, 'To'), end)),
    el('div', { class: 'field' }, el('label', { for: 'alt-place' }, 'Where'), place),
    el('div', { class: 'field' }, el('label', { for: 'alt-note' }, 'Note (optional)'), note),
    errBox,
    el('div', { class: 'row' }, save,
      mine || voted === 'alt' ? el('button', {
        type: 'button', class: 'danger', disabled: form.busy,
        onclick: () => run(async () => {
          await store.withdrawAlt(tripId);
          if (myVote(state?.votes, uid, tripId) === 'alt') await store.vote(tripId, null);
        }, 'Suggestion withdrawn.'),
      }, 'Withdraw') : null,
      el('button', { type: 'button', disabled: form.busy, onclick: () => { form.open = false; rerender(); } }, 'Cancel')));
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    sync();
    clear(errBox);
    // A saved but no-longer-offered place is kept as is while its box is untouched.
    // Naming the trip's own place (or a typed copy of it) isn't another place.
    if (!isStale() && sameAsTripPlace(trip, form.where.text, ctx.places)) {
      errBox.append(inlineError('That’s already this trip’s place. Leave Where blank to keep it, or pick another place.'));
      return;
    }
    const pick = isStale() ? { destId: form.where.destId, place: null } : resolvePick(offered, form.where);
    const problem = pick.error || checkAlt({ ...form, destId: pick.empty ? null : pick.destId });
    if (problem) { errBox.append(inlineError(problem)); return; }
    const dated = !!(form.start && form.end);
    const alt = { start: dated ? form.start : null, end: dated ? form.end : null, destId: pick.empty ? null : pick.destId, note: form.note.trim() };
    if (alt.destId === CUSTOM_ID) alt.place = pick.place;
    run(async () => {
      await store.suggestAlt(tripId, alt);
      if (myVote(state?.votes, uid, tripId) !== 'alt') await store.vote(tripId, 'alt');
    }, mine ? 'Suggestion updated.' : 'Suggestion added.');
  });
  return f;
}

function altItem({ entry, tripId, trip, store, ctx, uid, isOwner, names, rerender }) {
  const { author, alt, backers } = entry;
  const key = `${tripId}:${author}`;
  const proposal = altProposal(alt, placeName(ctx, alt.destId));
  const usable = altPlaceUsable(alt, ctx.places);
  const count = altBackerIds(entry).length;
  const name = el('strong', {}, names[author]?.name || '…');
  const canWrite = !!(uid && !ctx.viewOnly);
  const mineToBack = canWrite && author !== uid;
  const backing = backers.includes(uid);
  const asking = ui.confirm === key;
  const err = ui.error?.key === key ? ui.error.msg : null;

  const back = mineToBack ? el('button', {
    type: 'button', class: backing ? 'vote on' : 'vote', 'aria-pressed': backing ? 'true' : 'false',
    'aria-label': `I’d go for this: ${count}`,
    onclick: (ev) => {
      ev.currentTarget.disabled = true;
      ui.error = null;
      Promise.resolve().then(() => store.backAlt(tripId, author, !backing))
        .catch((e) => {
          const msg = backAltError(e);
          if (msg) { ui.error = { key, msg }; rerender(); } else ctx.reportError(e);
        });
    },
  }, `I’d go for this ${count}`) : el('span', { class: 'vote', 'aria-label': `Would go: ${count}` }, `${count} would go`);

  const use = canWrite && usable && canUseAlt(trip, uid, isOwner) ? (asking
    ? el('div', { class: 'confirm-inline' },
      el('p', {}, `Switch this trip to ${proposal}?`),
      el('div', { class: 'row' },
        el('button', {
          type: 'button', class: 'primary', onclick: (ev) => {
            ev.currentTarget.disabled = true;
            Promise.resolve().then(() => store.useAlt(tripId, author, placeExists(ctx)))
              .then(() => { ui.confirm = null; ui.error = null; toast('Trip switched.'); })
              .catch((e) => {
                ui.confirm = null;
                ui.error = { key, msg: useAltError(e) };
                if (e && e.code) ctx.reportError(e); // a database refusal also goes through the shared handler
              })
              .finally(rerender);
          },
        }, 'Switch'),
        el('button', { type: 'button', onclick: () => { ui.confirm = null; rerender(); } }, 'Cancel')))
    : el('button', { type: 'button', onclick: () => { ui.confirm = key; ui.error = null; rerender(); } }, 'Use this')) : null;

  return el('li', { class: 'alt' },
    el('p', {}, name, author === uid ? el('span', { class: 'muted' }, ' (you)') : null, ' suggests'),
    el('p', { class: 'alt-proposal' }, proposal, usable ? null : el('span', { class: 'muted' }, ' (no longer offered)')),
    typeof alt.note === 'string' && alt.note.trim() ? el('p', { class: 'small alt-note' }, alt.note) : null,
    el('div', { class: 'row alt-actions' }, back, asking ? null : use),
    asking ? use : null,
    err ? inlineError(err) : null);
}

/** Everyone's alternatives for one trip, most backed first. Null when there are none. */
export function altsCard({ tripId, trip, state, store, ctx, uid, isOwner, rerender }) {
  const entries = altsFor(state, tripId);
  // Forget a confirm or error left over from an alternative that has since gone.
  const keys = new Set(entries.map((e) => `${tripId}:${e.author}`));
  if (ui.confirm && ui.confirm.startsWith(`${tripId}:`) && !keys.has(ui.confirm)) ui.confirm = null;
  if (ui.error && ui.error.key.startsWith(`${tripId}:`) && !keys.has(ui.error.key)) ui.error = null;
  if (!entries.length) return null;
  const ids = [...new Set(entries.map((e) => e.author))];
  const names = {};
  const card = el('div', { class: 'card alts' }, el('h3', {}, `Other suggestions (${entries.length})`));
  const list = el('ul', { class: 'plain alt-list' });
  const paint = () => {
    clear(list);
    for (const entry of entries) list.append(altItem({ entry, tripId, trip, store, ctx, uid, isOwner, names, rerender }));
  };
  paint();
  displayNames(ctx.user, ids, state?.members).then((n) => { Object.assign(names, n); paint(); });
  card.append(list);
  return card;
}
