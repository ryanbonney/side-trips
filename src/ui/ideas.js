// Placeholder view; replaced in Tasks 8–9.
import { el } from './dom.js';

export function render(root, state, store, ctx) {
  root.append(el('h2', {}, 'Ideas'), el('p', { class: 'muted' }, "Trip ideas and votes go here."));
}
