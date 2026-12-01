// Facts about the viewer shared by the Calendar and Group views, plus the
// one-tap "Join the group" card. Nothing here writes unless the person taps.
import { el } from './dom.js';
import { normaliseAirport } from '../config.js';

// id() and isOwner() are fixed for the life of a view, so cache them per user
// object. profiles() is NOT cached here: the contract says call it every render.
const idCache = new WeakMap();
const ownerCache = new WeakMap();

function cached(cache, user, read) {
  if (!user || typeof user !== 'object') return { known: true, value: null, promise: Promise.resolve(null) };
  if (!cache.has(user)) {
    const entry = { known: false, value: null, promise: null };
    entry.promise = Promise.resolve()
      .then(read)
      .then((v) => v ?? null, () => null)
      .then((v) => { entry.known = true; entry.value = v; return v; });
    cache.set(user, entry);
  }
  return cache.get(user);
}

/** { known, value, promise } for the viewer's id. value null = no identity here. */
export function myId(user) {
  return cached(idCache, user, () => user.id());
}

/** { known, value, promise } for user.isOwner(). value false/null = not the owner. */
export function owner(user) {
  return cached(ownerCache, user, () => user.isOwner());
}

/**
 * Names for ids: the member's self-entered displayName, else user.profiles(), else 'Someone'.
 * Never rejects. Shape: { [id]: { name, isMe } }.
 */
export async function displayNames(user, ids, members) {
  const out = {};
  let ps = {};
  if (user && ids.length) {
    try { ps = (await user.profiles(ids)) || {}; } catch { ps = {}; }
  }
  for (const id of ids) {
    const own = typeof members?.[id]?.displayName === 'string' ? members[id].displayName.trim() : '';
    out[id] = { name: own || ps[id]?.name || 'Someone', isMe: !!ps[id]?.isMe };
  }
  return out;
}

/** A member's home airport (upper-case), else the planner's, else ''. */
export function airportOf(member, config) {
  return normaliseAirport(member?.homeAirport) || normaliseAirport(config?.homeAirport) || '';
}

/** True when the viewer could join: signed in, able to write, loaded, not yet a member. */
export function canJoin(state, ctx, uid) {
  return !!(uid && !ctx.viewOnly && state && !state.loading && !(state.members && state.members[uid]));
}

/** The one-tap join card. Writes only when the button is tapped. */
export function joinCard(store, ctx, text) {
  const btn = el('button', { type: 'button', class: 'primary' }, 'Join the group');
  btn.addEventListener('click', () => {
    btn.disabled = true;
    Promise.resolve()
      .then(() => store.joinGroup())
      .catch((e) => { btn.disabled = false; ctx.reportError(e); });
  });
  return el('div', { class: 'card join-card' }, el('p', {}, text), btn);
}
