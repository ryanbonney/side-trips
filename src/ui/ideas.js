// Ideas: trips with status 'idea', most net votes first, plus "Suggest a trip" (a place, optional
// dates and an optional note). Writes only on a tap: Suggest a trip (addTrip) and I'm down / Not down
// (my own vote). "Suggest something else" opens that trip's page with its suggestion form.
// Places come from ctx.places / ctx.placeById, so any planner's own list works; Where also takes any
// typed city (a per-trip custom place), and trips resolve through resolveTripPlace (sortIdeas).
import { el, clear, toast, inlineError } from './dom.js';
import { myId, displayNames } from './me.js';
import { sortIdeas, checkDates, TAGS, NOTE_MAX, voteSummary, altsFor } from './trip-logic.js';
import { voteRow, datesText } from './trip-parts.js';
import { openAltForm } from './trip-alts.js';
import { placePicker, resolvePick } from './place-picker.js';
import { photoImg, photoFor } from '../photos.js';

// Unsaved form values survive the re-render that every shared-state change causes.
// where = the Where box: { text, destId, place, loading } (a planner place, or a typed city).
const blankWhere = () => ({ text: '', destId: '', place: null, loading: false });
const form = { where: blankWhere(), start: '', end: '', note: '', busy: false };

function addForm(store, ctx, rerender) {
  const errBox = el('div', {});
  const places = ctx.places || [];
  const dest = placePicker({
    id: 'idea-dest', places, value: form.where, config: ctx.config, sample: ctx.sample,
    onChange: (v) => { form.where = v; },
  });
  const start = el('input', { type: 'date', id: 'idea-start', value: form.start });
  const end = el('input', { type: 'date', id: 'idea-end', value: form.end });
  const note = el('textarea', { id: 'idea-note', rows: '2', maxlength: String(NOTE_MAX), placeholder: 'e.g. cheap flights that weekend' });
  note.value = form.note;
  for (const [input, key] of [[start, 'start'], [end, 'end'], [note, 'note']]) {
    input.addEventListener('input', () => { form[key] = input.value; });
    input.addEventListener('change', () => { form[key] = input.value; });
  }
  const add = el('button', { type: 'submit', class: 'primary', disabled: form.busy }, form.busy ? 'Adding…' : 'Suggest a trip');
  const f = el('form', { class: 'card add-idea' },
    el('h3', {}, 'Suggest a trip'),
    el('div', { class: 'field' }, el('label', { for: 'idea-dest' }, 'Where'), dest),
    el('div', { class: 'date-pair' },
      el('div', { class: 'field' }, el('label', { for: 'idea-start' }, 'From (optional)'), start),
      el('div', { class: 'field' }, el('label', { for: 'idea-end' }, 'To (optional)'), end)),
    el('div', { class: 'field' }, el('label', { for: 'idea-note' }, 'Note (optional)'), note),
    errBox, add);
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    clear(errBox);
    const pick = resolvePick(places, form.where);
    const d = pick.dest;
    const text = note.value.trim();
    const problem = pick.empty ? 'Pick a destination.' : pick.error ? pick.error
      : checkDates(start.value, end.value) || (text.length > NOTE_MAX ? `Keep the note to ${NOTE_MAX} characters.` : null);
    if (problem) { errBox.append(inlineError(problem)); return; }
    const dated = !!(start.value && end.value);
    form.busy = true; add.disabled = true;
    Promise.resolve()
      .then(() => store.addTrip({
        destId: pick.destId, place: pick.place, start: dated ? start.value : null, end: dated ? end.value : null,
        tags: (Array.isArray(d.tags) ? d.tags : []).filter((t) => TAGS.includes(t)), note: text || null,
      }))
      .then(() => { form.where = blankWhere(); form.start = ''; form.end = ''; form.note = ''; toast(`${d.name} suggested.`); })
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

  const ideas = sortIdeas(state?.trips, state?.votes, ctx.placeById);
  if (!ideas.length) {
    root.append(el('p', { class: 'muted' }, state?.loading ? 'Loading ideas…' : 'No ideas yet.'));
    return;
  }
  // Suggesters' names fill in once profiles resolve.
  const by = [...new Set(ideas.map(({ trip }) => trip.createdBy).filter((x) => typeof x === 'string' && x))];
  const slots = [];
  const open = (id) => ctx.navigate(`#trip/${encodeURIComponent(id)}`);
  root.append(el('ul', { class: 'plain idea-list' }, ideas.map(({ id, trip, dest, votes }) => {
    const who = typeof trip.createdBy === 'string' && trip.createdBy ? el('span', {}, '…') : null;
    if (who) slots.push([trip.createdBy, who]);
    const summary = voteSummary(votes, altsFor(state, id).length);
    const note = typeof trip.note === 'string' && trip.note.trim() ? trip.note : '';
    return el('li', { class: 'card idea' },
      el('div', { class: 'idea-photo', 'aria-hidden': 'true' }, photoImg(photoFor(dest))),
      el('div', { class: 'idea-head' },
        // el() only keeps http(s) hrefs, so in-page routes are buttons that navigate.
        el('button', { type: 'button', class: 'linkish idea-name', onclick: () => open(id) }, dest.name),
        el('span', { class: 'muted small' }, [dest.region, datesText(trip)].filter(Boolean).join(' · '))),
      who ? el('p', { class: 'small idea-by' }, 'Suggested by ', who) : null,
      note ? el('p', { class: 'small trip-note' }, note) : null,
      summary ? el('p', { class: 'muted small vote-summary' }, summary) : null,
      // "Suggest something else" never votes from here: it opens the trip with the suggestion form.
      voteRow(id, state, store, ctx, uid, { onAlt: () => { openAltForm(id, state, uid); open(id); } }));
  })));
  if (by.length) {
    displayNames(ctx.user, by, state?.members).then((names) => {
      for (const [pid, node] of slots) node.textContent = names[pid]?.name || 'Someone';
    });
  }
}
