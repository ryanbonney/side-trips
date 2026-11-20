// Placeholder view; replaced in Tasks 8–9.
import { el } from './dom.js';

export function render(root, state, store, ctx) {
  root.append(el('h2', {}, 'Find'), el('p', { class: 'muted' }, "Find a trip for your dates here."));
}
