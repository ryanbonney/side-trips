// DOM pieces shared by the Ideas and Trip views: the vote row, the status badge and the budget box.
// Votes write only my own vote, and only on a tap.
import { el } from './dom.js';
import { shortDate } from './calendar.js';
import { VOTES, LEGACY_MEH_LABEL, STATUS_LABEL, statusOf, hasDates, nightsText, myVote, nextVote, tally } from './trip-logic.js';
import { nightsBetween } from '../dates.js';

/** A row of toggle buttons: options = [[value, text], …]. Tapping the current one does nothing. */
export function segmented(options, current, onPick, label, disabled = false) {
  return el('div', { class: `segmented n${options.length}`, role: 'group', 'aria-label': label },
    options.map(([value, text]) => el('button', {
      type: 'button', class: current === value ? 'seg on' : 'seg', 'aria-pressed': current === value ? 'true' : 'false',
      disabled, onclick: () => { if (current !== value) onPick(value); },
    }, text)));
}

export function statusBadge(trip) {
  const s = statusOf(trip); // allow-listed, so safe in a class name
  return el('span', { class: `badge st-${s}` }, STATUS_LABEL[s]);
}

export function datesText(trip) {
  if (!hasDates(trip)) return 'No dates yet';
  const range = trip.start === trip.end ? shortDate(trip.start) : `${shortDate(trip.start)} – ${shortDate(trip.end)}`;
  return `${range} · ${nightsText(nightsBetween(trip.start, trip.end))}`;
}

/**
 * I'm down / Not down / Suggest something else, with counts. Buttons only when I can vote; tapping
 * my current vote clears it. Legacy 'Not fussed' votes show as a read-only count when there are any.
 * With `onAlt` (the trip page), "Suggest something else" opens the suggestion form instead of voting;
 * the vote is saved with the suggestion.
 */
export function voteRow(tripId, state, store, ctx, uid, { onAlt = null, altOpen = false } = {}) {
  const votes = state?.votes || {};
  const t = tally(votes, tripId);
  const mine = myVote(votes, uid, tripId);
  const canVote = !!(uid && !ctx.viewOnly);
  return el('div', { class: 'vote-row', role: 'group', 'aria-label': 'Votes' },
    VOTES.map(([key, label]) => {
      const count = String(t[key]);
      if (!canVote) return el('span', { class: 'vote', 'aria-label': `${label}: ${count}` }, `${label} ${count}`);
      if (key === 'alt' && onAlt) {
        return el('button', {
          type: 'button', class: mine === key || altOpen ? 'vote on' : 'vote',
          'aria-pressed': mine === key ? 'true' : 'false', 'aria-expanded': altOpen ? 'true' : 'false',
          'aria-label': `${label}: ${count}`, onclick: onAlt,
        }, `${label} ${count}`);
      }
      return el('button', {
        type: 'button', class: mine === key ? 'vote on' : 'vote',
        'aria-pressed': mine === key ? 'true' : 'false', 'aria-label': `${label}: ${count}`,
        onclick: (ev) => {
          ev.currentTarget.disabled = true;
          Promise.resolve().then(() => store.vote(tripId, nextVote(mine, key)))
            .catch((e) => ctx.reportError(e));
        },
      }, `${label} ${count}`);
    }),
    t.meh > 0 ? el('span', { class: 'vote', 'aria-label': `${LEGACY_MEH_LABEL}: ${t.meh}` }, `${LEGACY_MEH_LABEL} ${t.meh}`) : null);
}

/** The budget box for a budgetSummary() result. */
export function budgetBox(summary, { estimatedNights = false } = {}) {
  return el('div', { class: 'card budget', 'aria-live': 'polite' },
    el('h3', {}, 'Budget per person'),
    estimatedNights
      ? el('p', { class: 'muted small' }, `Estimate for ${nightsText(summary.nights).toLowerCase()}. Add dates to firm it up.`)
      : null,
    el('dl', { class: 'budget-lines' },
      summary.rows.map((r) => [el('dt', {}, r.label), el('dd', {}, r.text)]),
      el('dt', { class: 'total' }, 'Total'), el('dd', { class: 'total' }, summary.total)),
    el('p', { class: 'muted small' },
      summary.stayModel ? `Stay priced as: ${summary.stayModel}. ` : 'No stay (day trip). ',
      `For ${summary.travellers} ${summary.travellers === 1 ? 'person' : 'people'}, from the ${summary.source}.`),
    el('p', { class: 'small estimate-note' }, 'These are estimates, not quotes. Real prices are on the booking links.'));
}
