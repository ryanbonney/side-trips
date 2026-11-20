// Page shell: resolves capabilities, owns the store, routes on location.hash
// and hands each view render(root, state, store, ctx).
//
// The page renders straight away from defaults (a read-only store) and
// lights features up as capabilities resolve. claude.use() may resolve null,
// late, or only after ~10 s, so nothing here waits on it before first paint.
// Capability members are only ever reached through the use() promise.

import { createStore } from './store.js';
import { el, clear, parseHash, reportWriteError, READ_ONLY_BANNER } from './ui/dom.js';
import * as calendar from './ui/calendar.js';
import * as ideas from './ui/ideas.js';
import * as find from './ui/find.js';
import * as trip from './ui/trip.js';
import * as group from './ui/group.js';

const VIEWS = { calendar, ideas, find, trips: trip, trip, group };
// Which tab is lit for each route (#trip/<id> belongs to Trips).
const TAB_FOR = { calendar: 'calendar', ideas: 'ideas', find: 'find', trips: 'trips', trip: 'trips', group: 'group' };

function use(name) {
  try {
    const p = globalThis.window?.claude?.use?.(name);
    return Promise.resolve(p).then((v) => v ?? null, () => null);
  } catch {
    return Promise.resolve(null);
  }
}

export function boot() {
  const view = document.getElementById('view');
  const banners = document.getElementById('banners');
  const tabs = document.getElementById('tabs');

  let store = createStore(null, null);
  let state = null;
  let unsubscribe = () => {};
  let userId = null;
  let canWrite = null;      // user.can('data.write'): true | false | null (unknown)
  let writeBlocked = false; // a well-formed write rejected invalid_argument this visit
  let joinTried = false;
  let lastRoute = null;

  const ctx = {
    user: null,
    sample: null,
    route: 'calendar',
    params: {},
    viewOnly: true,
    navigate(hash) {
      const h = String(hash).startsWith('#') ? String(hash) : `#${hash}`;
      if (location.hash === h) render(); else location.hash = h;
    },
    // Views call this from a write's catch. Returns the error code.
    reportError(err) {
      const code = reportWriteError(err);
      // db.d.ts: a viewer below the write level gets invalid_argument on a
      // well-formed set(), indistinguishable from a bad call. The contract says
      // to render shared-data inputs read-only for the rest of the visit then.
      if (code === 'invalid_argument' && !writeBlocked) { writeBlocked = true; render(); }
      return code;
    },
  };

  function renderBanners() {
    clear(banners);
    if (ctx.viewOnly) banners.appendChild(el('p', { class: 'banner readonly' }, READ_ONLY_BANNER));
    if (state?.loading) banners.appendChild(el('p', { class: 'banner loading' }, 'Loading the group’s plans…'));
    if (state?.couldntLoad) {
      banners.appendChild(el('p', { class: 'banner error' },
        "Couldn't load some of the group's plans. Showing what's here; reload to try again."));
    }
  }

  function renderTabs() {
    const active = TAB_FOR[ctx.route];
    for (const a of tabs.querySelectorAll('a')) {
      if (a.getAttribute('href') === `#${active}`) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  }

  function render() {
    const { route, params } = parseHash(location.hash);
    ctx.route = route;
    ctx.params = params;
    ctx.viewOnly = store.readOnly || canWrite === false || writeBlocked;
    renderBanners();
    renderTabs();
    if (!state) return;
    const mod = VIEWS[route] || calendar;
    clear(view);
    view.dataset.route = route;
    try {
      mod.render(view, state, store, ctx);
    } catch (e) {
      clear(view);
      view.appendChild(el('p', { class: 'banner error' }, "This section couldn't be shown. Try another tab or reload."));
      if (typeof globalThis.reportError === 'function') globalThis.reportError(e); else console.error(e);
    }
    if (route !== lastRoute) { lastRoute = route; globalThis.scrollTo?.(0, 0); }
  }

  function maybeJoin() {
    if (joinTried || ctx.viewOnly || !state || state.loading || !userId) return;
    if (state.members && state.members[userId]) { joinTried = true; return; }
    joinTried = true;
    store.joinGroup().catch((e) => ctx.reportError(e));
  }

  function attach(nextStore) {
    unsubscribe();
    store = nextStore;
    unsubscribe = store.watchAll((s) => { state = s; render(); maybeJoin(); });
  }

  globalThis.addEventListener('hashchange', render);
  attach(store);
  render();

  // db and user together: the store needs both to be writable.
  Promise.all([use('db'), use('user')]).then(async ([db, user]) => {
    ctx.user = user;
    if (user) {
      try { userId = (await user.id()) ?? null; } catch { userId = null; }
      try { canWrite = await user.can('data.write'); } catch { canWrite = null; }
    }
    if (db) attach(createStore(db, userId));
    else render();
  }).catch((e) => {
    // Fall back to the read-only defaults rather than leave an unhandled rejection.
    if (typeof globalThis.reportError === 'function') globalThis.reportError(e); else console.error(e);
    try { attach(createStore(null, null)); } catch { /* keep whatever is showing */ }
    render();
  });

  // sample is optional and independent; it only enables draft guides.
  use('sample').then((sample) => { ctx.sample = sample; if (sample) render(); });
}
