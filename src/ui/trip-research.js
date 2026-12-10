// "Research this trip": optionally drafts a guide with `sample` (only on the tap, never at load),
// validates it, saves it with saveDraft, then queues a research request. Shows the request's
// state: Queued / Researching / Ready / Failed. Offered only for trips with valid dates, because
// buildDraftPrompt throws a RangeError without them.
// Planners without research (researchEnabled !== true) get "Get a quick Claude draft" instead:
// sample → validate → saveDraft, and no research request is ever written.
import { el, toast } from './dom.js';
import { buildDraftPrompt, validateGuide } from '../guide.js';
import { hasDates, draftFits, researchButtonLabel, researchLabel, researchOpen, researchModeFor } from './trip-logic.js';

// sample error codes that mean "hide drafting for this view" (sample.d.ts).
const HIDE_CODES = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'];
const hiddenFor = new WeakSet(); // sample functions whose drafting is hidden for this view
const busy = new Map(); // tripId -> 'Drafting a guide…' | 'Queuing research…'

export const canDraft = (sample) => typeof sample?.json === 'function' && !hiddenFor.has(sample);

// Returns { guide } or { guide: null, note } where note is what to tell the viewer (or null to stay quiet).
// The guide is dated here, when it is saved: Claude doesn't know today's date, so its generatedAt is a guess.
export async function draftGuide(sample, trip, dest, prompt, now = () => new Date()) {
  let g;
  try {
    g = await sample.json(buildDraftPrompt(trip, dest, prompt));
  } catch (e) {
    const code = e && e.code;
    if (HIDE_CODES.includes(code)) { hiddenFor.add(sample); return { guide: null, note: null }; }
    if (code === 'rate_limited') return { guide: null, note: 'Claude is busy right now, so there’s no draft this time. Try again later.' };
    return { guide: null, note: 'Couldn’t draft a guide this time.' };
  }
  const ok = g && typeof g === 'object' && g.kind === 'draft' && validateGuide(g).ok
    && g.forDates.start === trip.start && g.forDates.end === trip.end;
  if (!ok) return { guide: null, note: 'Claude’s draft didn’t fit the guide format, so it wasn’t saved.' };
  return { guide: { ...g, generatedAt: now().toISOString() }, note: null };
}

/** Draft only, for planners without research. Null when there is nothing to offer (no sample, view only). */
// The draft is saved on the trip, so only someone who can change the trip (canEdit) gets it.
function quickDraftCard({ tripId, trip, dest, prompt, store, ctx, rerender, canEdit }) {
  const sample = ctx.sample;
  if (ctx.viewOnly || !canEdit || !canDraft(sample)) return null;
  const card = el('div', { class: 'card research' }, el('h3', {}, 'Quick draft'));
  if (!hasDates(trip)) {
    card.append(el('p', { class: 'muted small' }, 'Add dates to get a quick Claude draft.'));
    return card;
  }
  const working = busy.get(tripId);
  card.append(el('p', { class: 'muted small' }, 'Asks Claude for a quick draft guide from what it already knows (it uses your own Claude account). It isn’t researched.'),
    el('button', {
      type: 'button', class: 'primary', disabled: !!working,
      onclick: async () => {
        busy.set(tripId, 'Drafting a guide…');
        rerender();
        try {
          const d = await draftGuide(sample, trip, dest, prompt);
          if (d.guide) {
            try { await store.saveDraft(tripId, d.guide); toast('Draft saved.'); } catch (e) { ctx.reportError(e); }
          } else if (d.note) toast(d.note);
        } finally {
          busy.delete(tripId);
          rerender();
        }
      },
    }, working || 'Get a quick Claude draft'));
  return card;
}

/**
 * The research card. `guide` is the guide shown now (researched or draft) or null;
 * `request` is research/<tripId>. rerender() redraws the view. `prompt` is buildDraftPrompt's
 * options ({ homeCity, currency, airports }). Null when there is nothing to show.
 */
export function researchCard({ tripId, trip, dest, guide, request, store, ctx, rerender, prompt = {}, canEdit = false }) {
  if (researchModeFor(trip, ctx.config) === 'draft-only') {
    const quick = quickDraftCard({ tripId, trip, dest, prompt, store, ctx, rerender, canEdit });
    if (ctx.config?.researchEnabled === true && trip?.destId === 'custom') {
      const note = el('p', { class: 'muted small' }, 'Researched guides work for planner places. The owner can use Add to places first.');
      if (quick) { quick.append(note); return quick; }
      return el('div', { class: 'card research' }, note);
    }
    return quick;
  }
  const label = researchLabel(request);
  const card = el('div', { class: 'card research' }, el('h3', {}, 'Research'));
  if (label) {
    // The failure reason is shown once, in the guideStatus banner.
    card.append(el('p', {}, 'Status: ', el('strong', {}, label)));
  }
  if (!hasDates(trip)) {
    card.append(el('p', { class: 'muted small' }, 'Add dates to research this trip.'));
    return card;
  }
  if (ctx.viewOnly) {
    if (!label) card.append(el('p', { class: 'muted small' }, 'No research yet.'));
    return card;
  }
  const open = researchOpen(request);
  const working = busy.get(tripId);
  const sample = ctx.sample;
  // Anyone can ask for research; only the proposer gets the quick draft saved on the trip first.
  const willDraft = canEdit && canDraft(sample) && !draftFits(trip) && !(guide?.kind === 'researched' && guide.forDates?.start === trip.start && guide.forDates?.end === trip.end);
  card.append(el('p', { class: 'muted small' }, willDraft
    ? 'Asks Claude for a quick draft now (it uses your own Claude account), then queues a researched guide built from recent reviews and threads.'
    : 'Queues a researched guide built from recent reviews and threads. It runs about hourly.'));
  const btn = el('button', {
    type: 'button', class: 'primary', disabled: !!working || open,
    onclick: async () => {
      busy.set(tripId, willDraft ? 'Drafting a guide…' : 'Queuing research…');
      rerender();
      let note = null;
      try {
        if (willDraft) {
          const d = await draftGuide(sample, trip, dest, prompt);
          note = d.note;
          if (d.guide) {
            try { await store.saveDraft(tripId, d.guide); } catch (e) {
              // saveDraft clears the old draft before writing the new one, so it may be gone now.
              // Every failure takes the same path; research is still queued below. (If the viewer
              // can't write at all, requestResearch rejects too and ctx.reportError handles that.)
              note = 'Couldn’t save the draft; try again.';
            }
          }
          busy.set(tripId, 'Queuing research…');
          rerender();
        }
        const r = await store.requestResearch(tripId);
        const queued = r === 'already-open' ? 'Research is already queued for this trip.' : 'Research queued.';
        toast(note ? `${note} ${queued}` : queued);
      } catch (e) {
        ctx.reportError(e);
      } finally {
        busy.delete(tripId);
        rerender();
      }
    },
  }, working || (open ? `${label}…` : researchButtonLabel(trip, guide)));
  card.append(btn);
  return card;
}
