// #trips: every trip grouped by status. #trip/<id>: one trip with editable dates, travellers, tier,
// tags and status, a live budget box, booking links, research and the guide.
// Suggests, never decides: every write here is one explicit tap (Save dates, a tier, a traveller,
// a tag, a status, a vote, a suggestion, Use this + confirm, Research, Delete).
// Only the trip's proposer gets the editing controls (canEditTrip); everyone else votes, says
// whether they're going, suggests something else and can ask for research. The planner owner can
// also remove a trip (canDeleteTrip). The db rules enforce the same. Nothing writes on
// load or on a timer. Places resolve through ctx.placeById; money is in ctx.config.currency.
import { el, clear, link, toast, inlineError } from './dom.js';
import { byId } from '../destinations.js'; // dev fixture only
import { nightsBetween } from '../dates.js';
import { buildLinks, osmLink } from '../links.js';
import { guideStatus } from '../guide.js';
import { myId, owner, displayNames, airportOf } from './me.js';
import {
  STATUSES, STATUS_LABEL, TIERS, TIER_LABEL, TAGS, statusOf, tierOf, travellersOf, tagsOf, hasDates,
  checkDates, budgetSummary, groupLinks, validGuide, groupTrips, deleteBlockReason,
  flightOrigins, originFor, travellerAirports, voteSummary, tally, altsFor, destinationFromCustom, pendingPlace,
  canEditTrip, canDeleteTrip,
} from './trip-logic.js';
import { altFormCard, altsCard, toggleAltForm, altFormOpen } from './trip-alts.js';
import { statusBadge, datesText, voteRow, budgetBox, segmented } from './trip-parts.js';
import { renderGuide } from './trip-guide.js';
import { researchCard } from './trip-research.js';
import { resolveTripPlace, CUSTOM_ID } from '../places.js';
import { photoImg, photoFor } from '../photos.js';

// Kept across re-renders: unsaved date inputs, and which trip is asking "Delete?".
const edits = { tripId: null, start: '', end: '', baseStart: '', baseEnd: '' };
// addPlace: { tripId, key, asking, busy, error, newId, justAdded }; justAdded = { tripId, newId, place } after a successful add.
const ui = { confirmDelete: null, flightsFrom: null, addPlace: null }; // flightsFrom: { tripId, airport } picked in "Flights from"
// Dev-only fixture (#trip/demo?fixture=1 on localhost).
const fixture = { state: 'idle', guide: null };

const go = (ctx, hash) => () => ctx.navigate(hash);

function tripsList(root, state, ctx) {
  root.append(el('h2', {}, 'Trips'));
  const groups = groupTrips(state?.trips, ctx.placeById);
  if (!groups.length) {
    root.append(el('p', { class: 'muted' }, state?.loading ? 'Loading trips…' : 'No trips yet. Add an idea, or find one for some dates.'),
      el('div', { class: 'row' },
        el('button', { type: 'button', onclick: go(ctx, '#ideas') }, 'Ideas'),
        el('button', { type: 'button', onclick: go(ctx, '#find') }, 'Find a trip')));
    return;
  }
  for (const g of groups) {
    root.append(el('section', { class: 'trip-group', 'aria-label': g.label },
      el('h3', {}, `${g.label} (${g.items.length})`),
      el('ul', { class: 'plain trip-list' }, g.items.map(({ id, trip, dest }) => {
        const summary = voteSummary(tally(state?.votes, id), altsFor(state, id).length);
        return el('li', {},
          el('button', { type: 'button', class: 'card trip-row', onclick: go(ctx, `#trip/${encodeURIComponent(id)}`) },
            el('span', { class: 'trip-row-name' }, dest ? dest.name : 'Unknown place'),
            el('span', { class: 'muted small' }, datesText(trip)),
            summary ? el('span', { class: 'muted small vote-summary' }, summary) : null));
      }))));
  }
}

function datesCard(id, trip, store, ctx, rerender) {
  // Follow the saved dates (including a friend's change) unless I have unsaved edits of my own.
  const untouched = edits.start === edits.baseStart && edits.end === edits.baseEnd;
  if (edits.tripId !== id || untouched) {
    edits.tripId = id; edits.start = edits.baseStart = trip.start || ''; edits.end = edits.baseEnd = trip.end || '';
  }
  const errBox = el('div', {});
  const start = el('input', { type: 'date', id: 'trip-start', value: edits.start });
  const end = el('input', { type: 'date', id: 'trip-end', value: edits.end, min: edits.start || null });
  const onEdit = () => { edits.start = start.value; edits.end = end.value; rerender(); };
  start.addEventListener('change', onEdit);
  end.addEventListener('change', onEdit);
  const changed = edits.start !== (trip.start || '') || edits.end !== (trip.end || '');
  const problem = checkDates(edits.start, edits.end);
  if (problem) errBox.append(inlineError(problem));
  const save = el('button', {
    type: 'button', class: 'primary', disabled: !changed || !!problem,
    onclick: () => {
      const p = checkDates(start.value, end.value);
      if (p) { clear(errBox); errBox.append(inlineError(p)); return; }
      const dated = !!(start.value && end.value);
      save.disabled = true;
      Promise.resolve()
        .then(() => store.updateTrip(id, { start: dated ? start.value : null, end: dated ? end.value : null }))
        .then(() => { edits.tripId = null; toast('Dates saved.'); })
        .catch((e) => ctx.reportError(e))
        .finally(rerender);
    },
  }, 'Save dates');
  return el('div', { class: 'card' },
    el('h3', {}, 'Dates'),
    el('div', { class: 'date-pair' },
      el('div', { class: 'field' }, el('label', { for: 'trip-start' }, 'From'), start),
      el('div', { class: 'field' }, el('label', { for: 'trip-end' }, 'To'), end)),
    errBox,
    el('div', { class: 'row' }, save,
      changed ? el('button', { type: 'button', onclick: () => { edits.tripId = null; rerender(); } }, 'Undo') : null));
}

// Each person ticks only themselves (going/<self>); everyone else is shown, not editable.
function travellersCard(id, trip, state, store, ctx, uid) {
  const going = travellersOf(trip);
  const ids = [...new Set([...Object.keys(state?.members || {}), ...going])];
  const slots = {};
  const card = el('div', { class: 'card' }, el('h3', {}, `Who’s going (${going.length})`));
  if (!ids.length) { card.append(el('p', { class: 'muted small' }, 'No one yet.')); return card; }
  const list = el('ul', { class: 'plain people-list' });
  for (const pid of ids) {
    // "Maya · BOS": the name fills in once profiles resolve; the airport is allow-listed to 3 capitals.
    const airport = airportOf(state?.members?.[pid], ctx.config);
    slots[pid] = el('span', {}, '…');
    const where = airport ? el('span', { class: 'muted' }, ` · ${airport}`) : null;
    const on = going.includes(pid);
    if (ctx.viewOnly || pid !== uid) {
      if (on) list.append(el('li', {}, slots[pid], where, pid === uid ? ' (you)' : ''));
      continue;
    }
    const box = el('input', { type: 'checkbox', checked: on });
    box.addEventListener('change', () => {
      if (!box.checked && going.length === 1) { box.checked = true; toast('A trip needs at least one person going.'); return; }
      box.disabled = true;
      Promise.resolve().then(() => store.setGoing(id, box.checked)).catch((e) => { box.disabled = false; box.checked = on; ctx.reportError(e); });
    });
    list.append(el('li', {}, el('label', { class: 'check' }, box, el('span', {}, slots[pid], where), pid === uid ? el('span', { class: 'muted' }, ' (you)') : null)));
  }
  card.append(list);
  displayNames(ctx.user, ids, state?.members).then((names) => { for (const pid of ids) slots[pid].textContent = names[pid].name; });
  return card;
}

function optionsCard(id, trip, store, ctx, canEdit) {
  const locked = ctx.viewOnly || !canEdit;
  const write = (patch) => Promise.resolve().then(() => store.updateTrip(id, patch)).catch((e) => ctx.reportError(e));
  const tier = tierOf(trip);
  const tags = tagsOf(trip);
  const status = statusOf(trip);
  return el('div', { class: 'card' },
    el('h3', {}, 'Budget tier'),
    segmented(TIERS.map((t) => [t, TIER_LABEL[t]]), tier, (v) => write({ tier: v }), 'Budget tier', locked),
    el('h3', {}, 'Vibe'),
    el('div', { class: 'chips', role: 'group', 'aria-label': 'Vibe tags' }, TAGS.map((t) => el('button', {
      type: 'button', class: tags.includes(t) ? 'chip on' : 'chip', 'aria-pressed': tags.includes(t) ? 'true' : 'false',
      disabled: locked,
      onclick: () => write({ tags: tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t] }),
    }, t))),
    el('h3', {}, 'Status'),
    segmented(STATUSES.map((s) => [s, STATUS_LABEL[s]]), status, (v) => write({ status: v }), 'Status', locked),
    status === 'idea' && !hasDates(trip) && !locked ? el('p', { class: 'muted small' }, 'Add dates to put it on the calendar.') : null);
}

// Flights are searched from one airport: the viewer's own by default, or any traveller's from the picker.
function linksCard(id, trip, dest, state, ctx, uid, rerender) {
  if (!hasDates(trip)) return el('div', { class: 'card' }, el('h3', {}, 'Booking links'), el('p', { class: 'muted small' }, 'Add dates to get booking searches with them filled in.'));
  const travellers = Math.max(1, travellersOf(trip).length);
  const members = state?.members;
  const { options, viewer } = flightOrigins(trip, members, ctx.config, uid);
  const picked = ui.flightsFrom?.tripId === id && options.includes(ui.flightsFrom.airport) ? ui.flightsFrom.airport : null;
  const from = picked || viewer || options[0] || null;
  const origin = originFor(from, trip, members, ctx.config);
  const groups = groupLinks(buildLinks({ dest, start: trip.start, end: trip.end, travellers, origin, sydney: ctx.config.isSydney === true }));
  let picker = null;
  if (dest.iata && options.length > 1) {
    const sel = el('select', { id: 'flights-from' }, options.map((a) => el('option', { value: a, selected: a === from }, a)));
    sel.addEventListener('change', () => { ui.flightsFrom = { tripId: id, airport: sel.value }; rerender(); });
    picker = el('div', { class: 'field flights-from' }, el('label', { for: 'flights-from' }, 'Flights from'), sel);
  } else if (dest.iata && from) {
    picker = el('p', { class: 'small' }, `Flights from ${from}`);
  }
  return el('div', { class: 'card links' },
    el('h3', {}, 'Booking links'),
    el('p', { class: 'muted small' }, `Searches for ${travellers} ${travellers === 1 ? 'person' : 'people'} on these dates. Nothing is booked from here.`),
    picker,
    groups.map((g) => el('div', { class: 'link-group' },
      el('p', { class: 'small field-label' }, g.label),
      el('ul', { class: 'plain link-list' }, g.links.map((l) => el('li', {}, link(l.url, l.site)))))));
}

function deleteCard(id, dest, store, ctx, rerenderSelf, request, removing = false) {
  // A running research job would write a guide for a trip that no longer exists, so wait for it.
  const blocked = deleteBlockReason(request);
  const asking = ui.confirmDelete === id && !blocked;
  return el('div', { class: 'card danger-zone' },
    asking ? el('p', {}, `${removing ? 'Remove' : 'Delete'} the ${dest.name} trip for everyone? This can’t be undone.`) : null,
    blocked && ui.confirmDelete === id ? el('p', { class: 'inline-error', role: 'alert' }, blocked) : null,
    el('div', { class: 'row' },
      asking ? [
        el('button', {
          type: 'button', class: 'danger', onclick: (ev) => {
            ev.currentTarget.disabled = true;
            Promise.resolve().then(() => store.deleteTrip(id))
              .then(() => { ui.confirmDelete = null; toast('Trip deleted.'); ctx.navigate('#trips'); })
              .catch((e) => { ctx.reportError(e); ui.confirmDelete = null; rerenderSelf(); });
          },
        }, 'Delete for everyone'),
        el('button', { type: 'button', onclick: () => { ui.confirmDelete = null; rerenderSelf(); } }, 'Cancel'),
      ] : el('button', {
        type: 'button', class: 'danger', onclick: () => {
          if (blocked) toast(blocked);
          ui.confirmDelete = id; rerenderSelf();
        },
      }, removing ? 'Remove trip' : 'Delete trip')));
}

// Owner only: copy a typed-in city with full estimates into the planner's places, then point this
// trip at the new place, both on the same confirmed tap. If the second write fails, retrying only
// repeats that write (newId is kept), so the place is never added twice.
function addPlaceCard(id, dest, store, ctx, rerender) {
  const body = destinationFromCustom(dest, ctx.config?.currency);
  if (!body) return null;
  // Keyed on the trip and its place, so a retry never reuses an id added for a different city.
  const key = `${id}|${dest.searchName}`;
  const s = ui.addPlace?.key === key ? ui.addPlace : (ui.addPlace = { tripId: id, key, asking: false, busy: false, error: null, newId: null, justAdded: null });
  const addNow = (ev) => {
    ev.currentTarget.disabled = true;
    s.busy = true; s.error = null;
    Promise.resolve()
      .then(async () => {
        if (!s.newId) s.newId = await store.addDestination(body);
        await store.updateTrip(id, { destId: s.newId, place: null });
      })
      .then(() => { toast(`${dest.name} added to places.`); s.asking = false; s.justAdded = { tripId: id, newId: s.newId, place: dest }; })
      .catch((e) => {
        s.error = s.newId ? `${dest.name} was added to places, but this trip still uses its own copy. Tap Try again.` : `Couldn’t add ${dest.name} to places. Try again.`;
        if (e && e.code) ctx.reportError(e);
      })
      .finally(() => { s.busy = false; rerender(); });
  };
  return el('div', { class: 'card add-place' },
    el('h3', {}, 'Planner places'),
    s.asking
      ? [el('p', {}, `Add ${dest.name} to the planner’s places? Everyone can then pick it, and Find can rank it.`),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'primary', disabled: s.busy, onclick: addNow }, s.error && s.newId ? 'Try again' : 'Add'),
          el('button', { type: 'button', disabled: s.busy, onclick: () => { s.asking = false; s.error = null; rerender(); } }, 'Cancel'))]
      : [el('p', { class: 'muted small' }, 'This city is only on this trip.'),
        el('button', { type: 'button', onclick: () => { s.asking = true; rerender(); } }, 'Add to places')],
    s.error ? inlineError(s.error) : null);
}

/** One trip. `override` (dev fixture only) shows a guide without the validity gate. */
function tripPage(root, { id, trip, state, store, ctx, rerender, override = null }) {
  // Right after Add to places, show the copied place until the new destination arrives.
  const pend = pendingPlace(id, trip, ui.addPlace?.justAdded, ctx.placeById);
  if (!pend.keep && ui.addPlace?.justAdded) ui.addPlace = null;
  const dest = resolveTripPlace(trip, ctx.placeById) || pend.place;
  if (!dest) { root.append(el('h2', {}, 'Trip'), el('p', { class: 'muted' }, 'This trip’s destination isn’t on the list.')); return; }
  const idInfo = myId(ctx.user);
  const ownerInfo = owner(ctx.user);
  if (!idInfo.known || !ownerInfo.known) Promise.all([idInfo.promise, ownerInfo.promise]).then(rerender);
  const uid = idInfo.value;
  const isOwner = ownerInfo.value === true;
  const canEdit = !ctx.viewOnly && canEditTrip(trip, uid, isOwner);

  const researched = validGuide(state?.guides?.[id], 'researched');
  const draft = validGuide(trip.draft, 'draft');
  const request = state?.research?.[id];
  const gs = guideStatus(trip, state?.guides?.[id], request);
  const guide = override || (gs.show === 'researched' ? researched : gs.show === 'draft' ? draft : null);
  const config = ctx.config || {};
  const members = state?.members || {};

  const suggester = typeof trip.createdBy === 'string' && trip.createdBy ? el('span', {}, '…') : null;
  if (suggester) displayNames(ctx.user, [trip.createdBy], members).then((n) => { suggester.textContent = n[trip.createdBy].name; });
  const note = typeof trip.note === 'string' && trip.note.trim() ? trip.note : '';
  root.append(
    el('div', { class: 'trip-head' },
      el('button', { type: 'button', class: 'linkish small', onclick: go(ctx, '#trips') }, '← All trips'),
      el('div', { class: 'trip-photo', 'aria-hidden': 'true' }, photoImg(photoFor(trip.destId === CUSTOM_ID ? { tags: trip.tags } : dest))),
      el('h2', {}, dest.name, ' ', statusBadge(trip)),
      el('p', { class: 'muted' }, [dest.region, datesText(trip)].filter(Boolean).join(' · ')),
      dest.searchName ? el('a', { class: 'small', href: osmLink(dest) }, 'Open in map') : null,
      trip.destId === CUSTOM_ID ? el('p', { class: 'muted small' }, 'A typed-in city, not on the planner’s places list.') : null,
      suggester ? el('p', { class: 'small' }, 'Suggested by ', suggester) : null,
      !ctx.viewOnly && uid && !canEdit
        ? el('p', { class: 'muted small' }, trip.legacy ? 'Only the planner owner can change this trip.' : 'Only the person who suggested it can change this trip. You can vote, say if you’re going, or suggest something else.')
        : null,
      note ? el('p', { class: 'trip-note' }, note) : null),
    voteRow(id, state, store, ctx, uid, override ? {} : {
      altOpen: altFormOpen(id),
      onAlt: () => { toggleAltForm(id, state, uid); rerender(); },
    }));
  if (!override && uid && !ctx.viewOnly && altFormOpen(id)) root.append(altFormCard(id, trip, state, store, ctx, uid, rerender));
  if (!override) {
    const alts = altsCard({ tripId: id, trip, state, store, ctx, uid, isOwner, rerender });
    if (alts) root.append(alts);
  }

  if (canEdit) root.append(datesCard(id, trip, store, ctx, rerender));

  // The budget follows unsaved date edits straight away, so people can compare before saving.
  const pending = edits.tripId === id && !checkDates(edits.start, edits.end) && edits.start && edits.end
    ? { start: edits.start, end: edits.end } : (hasDates(trip) ? { start: trip.start, end: trip.end } : null);
  const nights = pending ? nightsBetween(pending.start, pending.end) : (Number.isInteger(dest.minNights) ? dest.minNights : 1);
  // The viewer's own numbers: getting there is priced from the planner's airport, so someone
  // flying from elsewhere sees the guide's option for their airport or "see flight links".
  const currency = config.currency || 'AUD';
  const summary = budgetSummary({
    dest, tier: tierOf(trip), nights, travellers: Math.max(1, travellersOf(trip).length),
    draft, researched: override || researched,
    currency, viewerAirport: airportOf(uid ? members[uid] : null, config) || null, homeAirport: config.homeAirport || null, guide,
  });
  // A typed-in city without estimates (and no guide bands): just say so; booking links still work.
  root.append(summary.noEstimate
    ? el('div', { class: 'card budget', 'aria-live': 'polite' }, el('h3', {}, 'Budget per person'), el('p', { class: 'muted' }, summary.total))
    : budgetBox(summary, { estimatedNights: !pending }));
  if (!override && canEdit && isOwner && trip.destId === CUSTOM_ID) {
    const card = addPlaceCard(id, dest, store, ctx, rerender);
    if (card) root.append(card);
  }

  root.append(travellersCard(id, trip, state, store, ctx, uid), optionsCard(id, trip, store, ctx, canEdit), linksCard(id, trip, dest, state, ctx, uid, rerender));
  if (!override) {
    const prompt = { homeCity: config.homeCity || '', currency, airports: travellerAirports(trip, members, config) };
    const card = researchCard({ tripId: id, trip, dest, guide, request, store, ctx, rerender, prompt, canEdit });
    if (card) root.append(card);
  }

  if (guide) root.append(renderGuide(guide, dest, { banner: override ? null : gs.banner, currency }));
  else {
    root.append(el('div', { class: 'card' }, el('h3', {}, 'Guide'),
      gs.banner ? el('p', { class: 'banner warn' }, gs.banner) : null,
      el('p', { class: 'muted small' }, config.researchEnabled === true ? 'No guide yet. Tap Research to get one.' : 'No guide yet.')));
  }

  // The proposer deletes their own trip; the planner owner can remove anyone's (the db rules agree).
  if (!ctx.viewOnly && !override && canDeleteTrip(trip, uid, isOwner)) root.append(deleteCard(id, dest, store, ctx, rerender, request, !canEdit));
}

function fixturePage(root, state, ctx) {
  if (fixture.state === 'idle') {
    fixture.state = 'loading';
    fetch('tests/fixtures/guide-researched.json').then((r) => r.json()).then((g) => {
      // Hostile Rec and source, injected here only (never in the committed fixture file).
      const sources = [...g.sources, { title: 'Bad link test', url: 'javascript:alert(1)' }];
      g.seeDo = [...g.seeDo, {
        name: 'Hostile test rec', why: '<img src=x onerror=alert(1)>', tradeoff: '<b>not bold</b>', price: '$0', day: 1, sourceIdx: [sources.length - 1, 0],
      }];
      g.sources = sources;
      fixture.guide = g; fixture.state = 'ready';
    }).catch(() => { fixture.state = 'error'; }).finally(rerender);
  }
  if (fixture.state !== 'ready') {
    root.append(el('h2', {}, 'Trip'), el('p', { class: 'muted' }, fixture.state === 'error' ? 'Couldn’t load the fixture.' : 'Loading fixture…'));
    return;
  }
  const g = fixture.guide;
  const trip = { destId: 'melbourne', start: g.forDates.start, end: g.forDates.end, status: 'planned', tier: g.tier, travellers: ['demo-1', 'demo-2', 'demo-3', 'demo-4'], tags: ['city', 'food'] };
  root.append(el('p', { class: 'banner warn' }, 'Dev fixture (localhost only). Nothing here saves.'));
  const placeById = (x) => ctx.placeById(x) || byId(x); // the fixture is a built-in Sydney place
  tripPage(root, { id: 'demo', trip, state: { ...state, guides: {}, research: {} }, store: null, ctx: { ...ctx, placeById, viewOnly: true }, rerender, override: g });
}

// The latest render's arguments. Async work (a fetch, a sample call, a write) redraws with these,
// so it never paints stale state over a newer render, nor gets lost when a newer render replaced it.
let latest = null;
const rerender = () => {
  const L = latest;
  if (L && (L.root.dataset.route === 'trip' || L.root.dataset.route === 'trips')) { clear(L.root); render(L.root, L.state, L.store, L.ctx); }
};

export function render(root, state, store, ctx) {
  const route = ctx.route;
  latest = { root, state, store, ctx };
  const id = ctx.params?.id;
  if (route === 'trips' || !id) { tripsList(root, state, ctx); return; }
  if (id === 'demo' && ctx.params.fixture === '1' && globalThis.location?.hostname === 'localhost') { fixturePage(root, state, ctx); return; }
  const trip = state?.trips?.[id];
  if (!trip || typeof trip !== 'object') {
    root.append(el('h2', {}, 'Trip'),
      el('p', { class: 'muted' }, state?.loading ? 'Loading this trip…' : 'This trip isn’t here any more.'),
      el('button', { type: 'button', onclick: go(ctx, '#trips') }, 'All trips'));
    return;
  }
  tripPage(root, { id, trip, state, store, ctx, rerender });
}

