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
import * as setup from './ui/setup.js';
import { plannerConfig, gateFor, headerStatus, capsGate, NO_DB_MESSAGE } from './config.js';
import { placesFor, placeLookup } from './places.js';
import { owner, myId } from './ui/me.js';

const VIEWS = { calendar, ideas, find, trips: trip, trip, group };
// Which tab is lit for each route (#trip/<id> belongs to Trips).
const TAB_FOR = { calendar: 'calendar', ideas: 'ideas', find: 'find', trips: 'trips', trip: 'trips', group: 'group' };

function realUse(name) {
  try {
    const p = globalThis.window?.claude?.use?.(name);
    return Promise.resolve(p).then((v) => v ?? null, () => null);
  } catch {
    return Promise.resolve(null);
  }
}

// Dev-only stubs (fake db, user, sample) for checking setup in a local browser:
// http://localhost:<port>/?stub=owner-new. Never loaded on any other host.
function devStubs() {
  try {
    const loc = globalThis.location;
    if (!loc || loc.hostname !== 'localhost') return Promise.resolve(null);
    const kind = new URLSearchParams(loc.search).get('stub');
    if (!kind) return Promise.resolve(null);
    return import('./dev/stubs.js').then((m) => m.makeStubs(kind), () => null);
  } catch {
    return Promise.resolve(null);
  }
}

export function boot() {
  const stubs = devStubs();
  const use = (name) => stubs.then((st) => (st ? st[name] ?? null : realUse(name)));
  const view = document.getElementById('view');
  const banners = document.getElementById('banners');
  const tabs = document.getElementById('tabs');
  const tabbar = tabs.closest('nav') || tabs;
  const brand = document.querySelector('.brand');
  const brandSub = document.querySelector('.brand-sub');

  let store = createStore(null, null);
  let state = null;
  let unsubscribe = () => {};
  let userId = null;
  let canWrite = null;      // user.can('data.write'): true | false | null (unknown)
  let writeBlocked = false; // a well-formed write rejected invalid_argument this visit
  let lastRoute = null;
  let capsKnown = false;    // db and user have resolved (to a capability or null)
  let dbPresent = false;

  const ctx = {
    user: null,
    sample: null,
    config: plannerConfig(undefined),
    places: [],
    placeById: () => undefined,
    route: 'calendar',
    params: {},
    // Views redraw through here so they always get the latest shared state.
    refresh() { render(); },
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

  // What the settings say. Without a db nothing past the no-db card is shown.
  function currentConfig() {
    return plannerConfig(state?.settingsStatus === 'found' ? state.settings : undefined);
  }

  // 'loading' | 'no-db' | 'checking' | 'error' | 'app' | 'setup' | 'not-set-up'. Setup is never chosen until the
  // settings collection has confirmed there is no finished setup and loading is over.
  function decideGate(config) {
    const early = capsGate(capsKnown, !!state, dbPresent);
    if (early) return early;
    if (setup.holding()) return 'setup';
    const st = state.settingsStatus;
    if (st === 'unknown') return state.couldntLoad ? 'error' : 'loading';
    if (config.setup === 'done') return 'app';
    if (state.loading) return 'loading';
    const o = owner(ctx.user);
    if (!o.known) { o.promise.then(() => render()); return 'checking'; }
    return gateFor(config, o.value === true);
  }

  function renderHeader(config, gate) {
    const name = gate === 'loading' || gate === 'error' || gate === 'no-db' ? 'Side Trips' : config.plannerName;
    if (brand) brand.textContent = name;
    if (brandSub) {
      let sub = '';
      if (gate === 'app') {
        // Friends and my next free stretch once the viewer's id is known (a later render fills them in).
        const uid = myId(ctx.user).value;
        const member = !!(uid && state?.members?.[uid]);
        sub = headerStatus({
          config, start: state?.settings?.start, end: state?.settings?.end,
          friendCount: Object.keys(state?.members || {}).filter((id) => id !== uid).length,
          nextRun: member ? calendar.nextFreeRun(state, uid) : null,
        });
      }
      brandSub.textContent = sub;
      brandSub.hidden = !sub;
    }
    document.title = name;
  }

  function showOnly(gate, ...nodes) {
    clear(view);
    view.dataset.route = gate;
    view.append(...nodes);
  }

  function render() {
    deferred = false;
    const { route, params } = parseHash(location.hash);
    ctx.route = route;
    ctx.params = params;
    ctx.viewOnly = store.readOnly || canWrite === false || writeBlocked;
    const config = currentConfig();
    ctx.config = config;
    if (state) {
      ctx.places = placesFor(config, state.destinations);
      ctx.placeById = placeLookup(ctx.places, state.destinations, config);
    }
    const gate = decideGate(config);
    renderHeader(config, gate);
    if (gate === 'no-db') clear(banners); else renderBanners();
    tabbar.hidden = gate !== 'app';
    if (gate !== 'app') {
      if (gate === 'setup') {
        try { setup.render(view, state, store, ctx); } catch (e) {
          showOnly('error', el('p', { class: 'banner error' }, "Setup couldn't be shown. Reload to try again."));
          if (typeof globalThis.reportError === 'function') globalThis.reportError(e); else console.error(e);
        }
      } else if (gate === 'not-set-up') {
        const ownerName = typeof state?.settings?.ownerName === 'string' ? state.settings.ownerName.trim() : '';
        showOnly(gate, el('div', { class: 'card not-set-up' },
          el('p', {}, `This planner isn't set up yet. Ask ${ownerName || 'the owner'} to finish setup.`)));
      } else if (gate === 'no-db') {
        showOnly(gate, el('div', { class: 'card not-set-up' }, el('p', {}, NO_DB_MESSAGE)));
      } else if (gate === 'checking') {
        showOnly(gate, el('p', { class: 'muted' }, 'Checking this planner…'));
      } else if (gate === 'error') {
        showOnly(gate, el('p', { class: 'muted' }, "This planner couldn't be loaded. Reload to try again."));
      } else if (view.dataset.route !== 'loading') {
        showOnly('loading', el('p', { class: 'muted' }, 'Loading…'));
      }
      lastRoute = gate;
      return;
    }
    renderTabs();
    const mod = VIEWS[route] || calendar;
    // A redraw on the same tab (a vote, a save) keeps the reader's place: clearing the view
    // shrinks the page for a moment, which would otherwise drop the scroll back to the top.
    const keepY = route === lastRoute ? (globalThis.scrollY || 0) : 0;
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
    else if (keepY) globalThis.scrollTo?.(0, keepY);
  }

  // No auto-join: joining is a write, so it only happens when the person taps
  // "Join the group" (Calendar and Group views).

  // Forms keep focus: while someone is typing in the Group view, or in a Where box on Ideas or a
  // trip page, a shared-state change waits until focus leaves (and any tap in progress has finished),
  // then redraws.
  let deferred = false;
  let pointerDown = false;
  const editingGroup = () => {
    const route = view.dataset.route;
    const a = document.activeElement;
    if (!a || a === document.body || !view.contains(a)) return false;
    if (route === 'group') return !!a.closest('form, input, select, textarea');
    if (route === 'ideas' || route === 'trip') return !!a.closest('.picker');
    return false;
  };
  const flushDeferred = () => {
    if (!deferred || editingGroup()) return;
    if (pointerDown) return; // pointerup flushes once the tap's click has landed
    deferred = false;
    render();
  };
  view.addEventListener('focusout', () => setTimeout(flushDeferred, 0));
  document.addEventListener('focusin', () => setTimeout(flushDeferred, 0));
  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  document.addEventListener('pointerup', () => { pointerDown = false; setTimeout(flushDeferred, 0); }, true);
  document.addEventListener('pointercancel', () => { pointerDown = false; setTimeout(flushDeferred, 0); }, true);

  function attach(nextStore) {
    unsubscribe();
    store = nextStore;
    unsubscribe = store.watchAll((s) => {
      state = s;
      if (editingGroup()) { deferred = true; return; }
      render();
    });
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
    capsKnown = true;
    dbPresent = !!db;
    if (db) attach(createStore(db, userId));
    else render();
  }).catch((e) => {
    // Fall back to the read-only defaults rather than leave an unhandled rejection.
    if (typeof globalThis.reportError === 'function') globalThis.reportError(e); else console.error(e);
    capsKnown = true;
    dbPresent = false;
    try { attach(createStore(null, null)); } catch { /* keep whatever is showing */ }
    render();
  });

  // sample is optional and independent; it only enables draft guides.
  use('sample').then((sample) => { ctx.sample = sample; if (sample) render(); });
}
