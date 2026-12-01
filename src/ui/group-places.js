// Group → Places (owner of a set-up planner): every place in the planner database with Hide or
// Delete, a hand-entered "Add a place", and "Suggest more places" from Claude, reviewed first.
// A place any trip or alternative uses is only ever hidden, never deleted. Every write is one tap.
// Claude's suggestions are untrusted: each is validated (fromSuggestion) before it is shown.
import { el, toast, inlineError } from './dom.js';
import { validateDestination, buildPlacesPrompt } from '../places.js';
import { DESTINATIONS } from '../destinations.js';
import { placesInUse } from './trip-logic.js';
import { manualPlaceForm, blankManual, placeLine, suggestionsFrom } from './setup.js';

// Kept across re-renders.
const ui = {
  confirmDelete: null, busy: null, // busy: a place id (Hide/Delete/Show) or 'add' / 'suggest-save'
  manual: blankManual(), manualOpen: false,
  asking: false, suggestNote: '', suggestions: null, // { places, keep: boolean[], unusable, added: Set }
};

const nameKey = (s) => String(s || '').trim().toLowerCase();

/** Valid destination docs (hidden ones too) as [{ id, ...place }], by name. */
function storedPlaces(docs) {
  return Object.entries(docs || {})
    .filter(([, d]) => d && validateDestination(d).ok)
    .map(([id, d]) => ({ ...d, id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function run(key, work, done, rerender, ctx) {
  ui.busy = key; rerender();
  Promise.resolve().then(work)
    .then((msg) => { toast(msg || done); })
    .catch((e) => ctx.reportError(e))
    .finally(() => { ui.busy = null; rerender(); });
}

function placeRow(p, inUse, store, ctx, rerender) {
  const busy = ui.busy === p.id;
  const asking = ui.confirmDelete === p.id && !inUse;
  const actions = [];
  if (p.hidden) {
    actions.push(el('button', { type: 'button', disabled: busy, onclick: () => run(p.id, () => store.updateDestination(p.id, { hidden: false }), `${p.name} is back on the list.`, rerender, ctx) }, 'Show again'));
  } else if (inUse) {
    actions.push(el('button', { type: 'button', disabled: busy, onclick: () => run(p.id, () => store.hideDestination(p.id), `${p.name} is hidden. Its trips still work.`, rerender, ctx) }, 'Hide'));
  }
  if (!inUse && !asking) {
    actions.push(el('button', { type: 'button', class: 'danger', disabled: busy, onclick: () => { ui.confirmDelete = p.id; rerender(); } }, 'Delete'));
  }
  return el('li', { class: p.hidden ? 'place-row hidden-place' : 'place-row' },
    placeLine(p),
    p.hidden ? el('span', { class: 'badge' }, 'Hidden') : null,
    inUse ? el('span', { class: 'muted small' }, p.hidden ? 'Used by a trip, so it’s kept.' : 'Used by a trip, so it can be hidden but not deleted.') : null,
    asking ? el('div', { class: 'confirm-inline' },
      el('p', {}, `Delete ${p.name}? This can’t be undone.`),
      el('div', { class: 'row' },
        el('button', {
          type: 'button', class: 'danger', disabled: busy,
          onclick: () => { ui.confirmDelete = null; run(p.id, () => store.deleteDestination(p.id), `${p.name} deleted.`, rerender, ctx); },
        }, 'Delete'),
        el('button', { type: 'button', onclick: () => { ui.confirmDelete = null; rerender(); } }, 'Cancel'))) : null,
    actions.length ? el('div', { class: 'row place-actions' }, actions) : null);
}

async function suggest(ctx, existing, rerender) {
  ui.suggestNote = '';
  ui.asking = true;
  rerender();
  const currency = ctx.config?.currency || 'AUD';
  try {
    const data = await ctx.sample.json(buildPlacesPrompt(ctx.config));
    const r = suggestionsFrom(data, currency);
    if (r.notAList) ui.suggestNote = 'Claude’s answer couldn’t be used. Try again, or add places by hand.';
    else if (!r.places.length) ui.suggestNote = 'None of the suggestions could be used. Try again, or add places by hand.';
    else {
      // Places already on the list start unticked.
      const have = new Set(existing.map((p) => nameKey(p.name)));
      ui.suggestions = { places: r.places, keep: r.places.map((p) => !have.has(nameKey(p.name))), unusable: r.unusable, added: new Set() };
    }
  } catch (e) {
    ui.suggestNote = e && e.code === 'not_granted'
      ? 'Claude wasn’t allowed to help on this page. Add places by hand below.'
      : 'Couldn’t get suggestions right now. Try again, or add places by hand.';
  } finally {
    ui.asking = false;
    rerender();
  }
}

function suggestionsBox(existing, store, ctx, rerender) {
  const s = ui.suggestions;
  const have = new Set(existing.map((p) => nameKey(p.name)));
  const box = el('div', { class: 'suggestions' });
  const left = () => s.places.filter((p, i) => s.keep[i] && !s.added.has(p));
  const count = el('p', { class: 'small' });
  const save = el('button', { type: 'button', class: 'primary' });
  const sync = () => {
    const n = left().length;
    count.textContent = `${n} of ${s.places.length} suggested places ticked. Prices are estimates in ${ctx.config?.currency || 'AUD'}.`;
    save.textContent = ui.busy === 'suggest-save' ? 'Adding…' : `Add ${n} place${n === 1 ? '' : 's'}`;
    save.disabled = !n || ui.busy === 'suggest-save';
  };
  box.append(count);
  if (s.unusable > 0) box.append(el('p', { class: 'muted small unusable-note' }, `${s.unusable} couldn't be used`));
  box.append(el('ul', { class: 'plain place-list' }, s.places.map((p, i) => {
    const done = s.added.has(p);
    const tick = el('input', { type: 'checkbox', checked: !!s.keep[i], disabled: done, 'aria-label': `Keep ${p.name}` });
    tick.addEventListener('change', () => { s.keep[i] = tick.checked; sync(); });
    return el('li', {}, el('label', { class: 'place-pick' }, tick, placeLine(p),
      done ? el('span', { class: 'muted small' }, ' Added') : (have.has(nameKey(p.name)) ? el('span', { class: 'muted small' }, ' Already on your list') : null)));
  })));
  save.addEventListener('click', () => {
    const todo = left();
    run('suggest-save', async () => {
      for (const p of todo) {
        await store.addDestination(p);
        s.added.add(p);
      }
      ui.suggestions = null;
      return `${todo.length} place${todo.length === 1 ? '' : 's'} added.`;
    }, '', rerender, ctx);
  });
  const discard = el('button', { type: 'button', onclick: () => { ui.suggestions = null; rerender(); } }, 'Discard the rest');
  sync();
  box.append(el('div', { class: 'row' }, save, discard));
  return box;
}

/** The Places card on the Group tab. */
export function placesCard(state, store, ctx, rerender) {
  const list = storedPlaces(state?.destinations);
  const used = placesInUse(state?.trips, state?.alts);
  if (ui.confirmDelete && (used.has(ui.confirmDelete) || !list.some((p) => p.id === ui.confirmDelete))) ui.confirmDelete = null;
  const invalid = ctx.places?.invalidCount || 0;
  const builtIn = ctx.config?.isSydney ? DESTINATIONS.length : 0;
  // Suggestions are checked against everything on the list, built-ins included.
  const known = [...list, ...(Array.isArray(ctx.places) ? ctx.places : [])];
  const card = el('section', { class: 'card places-manager', 'aria-label': 'Places' },
    el('h3', {}, `Places (${list.filter((p) => !p.hidden).length})`),
    el('p', { class: 'muted small' }, 'Where the group can go. Hidden places leave Find and Ideas, but trips to them still work.'),
    invalid ? el('p', { class: 'banner warn' }, `${invalid} place${invalid === 1 ? '' : 's'} couldn't be shown`) : null,
    list.length
      ? el('ul', { class: 'plain place-list' }, list.map((p) => placeRow(p, used.has(p.id), store, ctx, rerender)))
      : (builtIn ? null : el('p', { class: 'muted small' }, 'No places yet. Add one below.')),
    builtIn ? el('p', { class: 'muted small' }, `Plus ${builtIn} built-in Sydney places.`) : null);

  const suggestArea = el('div', { class: 'suggest-row' });
  if (ctx.sample) {
    suggestArea.append(
      el('button', { type: 'button', disabled: ui.asking || !!ui.busy, onclick: () => suggest(ctx, known, rerender) }, ui.asking ? 'Thinking…' : 'Suggest more places'),
      el('p', { class: 'muted small' }, `Claude suggests places from ${ctx.config?.homeCity || 'home'} with rough prices. You pick which to add.`));
  } else {
    suggestArea.append(el('p', { class: 'muted small' }, 'Claude suggestions aren’t available here. Add places by hand below.'));
  }
  card.append(suggestArea);
  if (ui.suggestNote) card.append(inlineError(ui.suggestNote));
  if (ui.suggestions) card.append(suggestionsBox(known, store, ctx, rerender));

  card.append(manualPlaceForm({
    m: ui.manual, open: ui.manualOpen, onToggle: (open) => { ui.manualOpen = open; },
    currency: () => ctx.config?.currency || 'AUD',
    onAdd: (place, button) => {
      if (ui.busy) return;
      button.disabled = true;
      run('add', async () => {
        await store.addDestination(place);
        ui.manual = blankManual();
        return `${place.name} added.`;
      }, '', rerender, ctx);
    },
  }));
  return card;
}
