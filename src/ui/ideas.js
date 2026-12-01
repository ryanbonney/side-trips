// Ideas: trips with status 'idea', most net votes first, plus a form to add one.
// Writes only on a tap: Add idea (addTrip) and the vote buttons (my own vote).
import { el, clear, toast, inlineError } from './dom.js';
import { DESTINATIONS, byId } from '../destinations.js';
import { myId } from './me.js';
import { sortIdeas, checkDates, TAGS } from './trip-logic.js';
import { voteRow, datesText } from './trip-parts.js';

// Unsaved form values survive the re-render that every shared-state change causes.
const form = { destId: '', start: '', end: '', busy: false };

function addForm(store, ctx, rerender) {
  const errBox = el('div', {});
  const dest = el('select', { id: 'idea-dest', required: true },
    el('option', { value: '', selected: !form.destId }, 'Pick a destination'),
    DESTINATIONS.map((d) => el('option', { value: d.id, selected: form.destId === d.id }, `${d.name} (${d.region})`)));
  const start = el('input', { type: 'date', id: 'idea-start', value: form.start });
  const end = el('input', { type: 'date', id: 'idea-end', value: form.end });
  dest.addEventListener('change', () => { form.destId = dest.value; });
  for (const [input, key] of [[start, 'start'], [end, 'end']]) {
    input.addEventListener('input', () => { form[key] = input.value; });
    input.addEventListener('change', () => { form[key] = input.value; });
  }
  const add = el('button', { type: 'submit', class: 'primary', disabled: form.busy }, form.busy ? 'Adding…' : 'Add idea');
  const f = el('form', { class: 'card add-idea' },
    el('h3', {}, 'Add an idea'),
    el('div', { class: 'field' }, el('label', { for: 'idea-dest' }, 'Where'), dest),
    el('div', { class: 'date-pair' },
      el('div', { class: 'field' }, el('label', { for: 'idea-start' }, 'From (optional)'), start),
      el('div', { class: 'field' }, el('label', { for: 'idea-end' }, 'To (optional)'), end)),
    errBox, add);
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    clear(errBox);
    const d = byId(dest.value);
    const problem = !d ? 'Pick a destination.' : checkDates(start.value, end.value);
    if (problem) { errBox.append(inlineError(problem)); return; }
    const dated = !!(start.value && end.value);
    form.busy = true; add.disabled = true;
    Promise.resolve()
      .then(() => store.addTrip({
        destId: d.id, start: dated ? start.value : null, end: dated ? end.value : null,
        tags: d.tags.filter((t) => TAGS.includes(t)),
      }))
      .then(() => { form.destId = ''; form.start = ''; form.end = ''; toast(`${d.name} added to ideas.`); })
      .catch((e) => ctx.reportError(e))
      .finally(() => { form.busy = false; rerender(); });
  });
  return f;
}

// Async work redraws with the latest render's arguments, never a stale closure's.
let latest = null;
const rerender = () => { const L = latest; if (L && L.root.dataset.route === 'ideas') { clear(L.root); render(L.root, L.state, L.store, L.ctx); } };

export function render(root, state, store, ctx) {
  latest = { root, state, store, ctx };
  root.append(el('h2', {}, 'Ideas'));
  const idInfo = myId(ctx.user);
  if (!idInfo.known) idInfo.promise.then(rerender);
  const uid = idInfo.value;

  root.append(el('p', { class: 'muted' }, 'Places someone might like to go. Tap I’m down, Not down or Suggest something else; tap your choice again to take it back.'));
  if (!ctx.viewOnly) root.append(addForm(store, ctx, rerender));

  const ideas = sortIdeas(state?.trips, state?.votes);
  if (!ideas.length) {
    root.append(el('p', { class: 'muted' }, state?.loading ? 'Loading ideas…' : 'No ideas yet.'));
    return;
  }
  root.append(el('ul', { class: 'plain idea-list' }, ideas.map(({ id, trip, dest }) => el('li', { class: 'card idea' },
    el('div', { class: 'idea-head' },
      // el() only keeps http(s) hrefs, so in-page routes are buttons that navigate.
      el('button', { type: 'button', class: 'linkish idea-name', onclick: () => ctx.navigate(`#trip/${encodeURIComponent(id)}`) }, dest.name),
      el('span', { class: 'muted small' }, `${dest.region} · ${datesText(trip)}`)),
    voteRow(id, state, store, ctx, uid)))));
}
