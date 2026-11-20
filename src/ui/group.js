// Placeholder view; replaced in Tasks 8–9.
import { el } from './dom.js';

export function render(root, state, store, ctx) {
  root.append(el('h2', {}, 'Group'), el('p', { class: 'muted' }, "Who's in the group goes here."));
}
