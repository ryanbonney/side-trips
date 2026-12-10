// The owner's choice between quick drafts only and a research job they run themselves.
// Used on the setup page and in Planner settings.
import { el } from './dom.js';

export const RESEARCH_HELP = 'Researched guides need a research job running on your own computer, using your Claude usage. '
  + 'The steps are in HANDOFF.md under "Optional: researched guides". Until your job is running, Research requests just wait.';

/** Two radio buttons. on: true when the owner runs a research job. */
export function researchChoice({ name, on, onChange }) {
  const option = (value, label, hint) => {
    const input = el('input', { type: 'radio', name, value, checked: on === value });
    input.addEventListener('change', () => { if (input.checked) onChange(value); });
    return el('label', { class: 'choice' }, input, ' ', el('span', {}, el('strong', {}, label), el('br'), el('span', { class: 'muted small' }, hint)));
  };
  return el('fieldset', { class: 'research-choice' },
    el('legend', { class: 'muted small' }, 'Trip guides'),
    option(false, 'Quick drafts only', 'Each trip gets a quick Claude draft and booking links. Nothing to set up.'),
    option(true, 'I’ll run my own research job', 'Tap Research on a trip and your job adds a guide built from Reddit, reviews and travel blogs.'),
    el('p', { class: 'muted small' }, RESEARCH_HELP));
}
