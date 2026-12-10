// The Where box on Ideas' "Suggest a trip" and on "Suggest something else": type to search the
// planner's places, or pick Use "<typed>" for any city. Picking a typed city may ask Claude once
// (sample.json) for its details; the answer is untrusted and goes through fromCityAnswer. Nothing
// here writes: the trip is only created by the form's own Suggest tap. Typed text is set as text only.
import { el, clear } from './dom.js';
import { buildCityPrompt, fromCityAnswer, CUSTOM_ID, buildHomePrompt, cleanCoords } from '../places.js';
import { budgetSummary, formatMins, nightsText, NO_ESTIMATE } from './trip-logic.js';

export const PICKER_MAX = 8;
const NAME_MAX = 80;

// ---- Pure helpers (tested under node) ----

/** Trimmed, lowercased, accents dropped, inner spaces collapsed. */
export function normName(s) {
  return String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const valid = (places) => (Array.isArray(places) ? places.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string') : []);

/** Places whose name or region contains the text: name prefix first, then name, then region. Empty text: every place. */
export function matchPlaces(places, text, max = PICKER_MAX) {
  const q = normName(text);
  const list = valid(places);
  if (!q) return list.slice(0, max);
  const rank = (p) => {
    const n = normName(p.name);
    if (n.startsWith(q)) return 0;
    if (n.includes(q)) return 1;
    return normName(p.region).includes(q) ? 2 : -1;
  };
  return list.map((p, i) => ({ p, i, r: rank(p) })).filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.i - b.i).slice(0, max).map((x) => x.p);
}

/** The place the text names exactly ("Portland" or "Portland (Maine)"), or null. */
export function exactPlace(places, text) {
  const q = normName(text);
  if (!q) return null;
  return valid(places).find((p) => normName(p.name) === q || normName(`${p.name} (${p.region})`) === q) || null;
}

export const useLabel = (name) => `Use "${name}"`;

/**
 * The list under the box: matching places, then Use "<typed>" when nothing matches exactly.
 * known (default: places) is every place in the planner, offered or not: naming one never offers a copy.
 */
export function pickerOptions(places, text, known = places) {
  const name = String(text ?? '').trim();
  const out = matchPlaces(places, name).map((place) => ({ kind: 'place', place }));
  if (name && name.length <= NAME_MAX && !exactPlace(places, name) && !exactPlace(known, name)) out.push({ kind: 'custom', name, label: useLabel(name) });
  return out;
}

/**
 * What a picker value means at submit time: { destId, place, dest }, { empty: true } when blank,
 * or { error } to show. value = { text, destId, place, loading }.
 */
export function resolvePick(places, value) {
  const text = String(value?.text ?? '').trim();
  if (!text) return { empty: true };
  if (value?.destId === CUSTOM_ID) {
    if (value.place && normName(value.place.name) === normName(text)) {
      if (value.loading) return { error: 'Still looking that city up. Try again in a moment.' };
      return { destId: CUSTOM_ID, place: value.place, dest: value.place };
    }
  } else if (value?.destId) {
    const d = valid(places).find((p) => p.id === value.destId);
    if (d && (normName(d.name) === normName(text) || exactPlace(places, text) === d)) return { destId: d.id, place: null, dest: d };
  }
  const exact = exactPlace(places, text);
  if (exact) return { destId: exact.id, place: null, dest: exact };
  return { error: `Pick a place from the list, or tap ${useLabel(text)}.` };
}

/** True when the text names the trip's own place (a planner place by name, or its typed-in city). */
export function sameAsTripPlace(trip, text, places) {
  const q = normName(text);
  if (!q || !trip) return false;
  if (trip.destId === CUSTOM_ID) return !!trip.place && normName(trip.place.name) === q;
  return exactPlace(places, text)?.id === trip.destId;
}

/** One line about a typed city: "Fly to LIS · about 15h · roughly A$… for 3 nights", or the no-estimate line. */
export function previewText(place, currency) {
  const nights = Number.isInteger(place?.minNights) ? place.minNights : 1;
  const s = budgetSummary({ dest: place, tier: 'shoestring', nights, travellers: 1, currency });
  if (s.noEstimate) return NO_ESTIMATE;
  const parts = [];
  if (place.iata) parts.push(`Fly to ${place.iata}`);
  else if (place.ground) parts.push(`By ${place.ground}`);
  if (Number.isInteger(place.travelMins)) parts.push(`about ${formatMins(place.travelMins)}`);
  parts.push(`roughly ${s.total} per person for ${nightsText(nights).toLowerCase()} (shoestring)`);
  return parts.join(' · ');
}

// ---- The box ----

// One Claude lookup per typed city name for this page load, shared by every re-render. A failed
// call is not kept, so picking the city again asks again; it resolves name-only meanwhile.
const lookups = new Map();
export const LOOKUP_TIMEOUT_MS = 20000;

/** Resolves to the promise's value, or to fallback if it hasn't settled within ms. */
export function withTimeout(promise, ms, fallback) {
  let t;
  const timer = new Promise((resolve) => { t = setTimeout(() => resolve(fallback), ms); });
  return Promise.race([promise, timer]).finally(() => clearTimeout(t));
}

export function lookUpCity(name, config, sample, timeoutMs = LOOKUP_TIMEOUT_MS) {
  const key = normName(name);
  const currency = config?.currency || 'AUD';
  const nameOnly = () => fromCityAnswer(null, String(name).trim(), currency);
  if (!lookups.has(key)) {
    lookups.set(key, Promise.resolve()
      .then(() => sample.json(buildCityPrompt(name, config)))
      .then((ans) => fromCityAnswer(ans, String(name).trim(), currency) || nameOnly(), () => { lookups.delete(key); return nameOnly(); }));
  }
  return withTimeout(lookups.get(key), timeoutMs, nameOnly());
}

/** The home city's {lat, lng} from Claude, or null (no sampling, a bad answer, an error, or no answer in time). */
// Setup waits for this before saving, so it gets a shorter wait than a typed-city lookup.
export const HOME_LOOKUP_TIMEOUT_MS = 8000;
export function lookUpHome(city, airport, sample, timeoutMs = HOME_LOOKUP_TIMEOUT_MS) {
  if (!sample || typeof sample.json !== 'function') return Promise.resolve(null);
  const ask = Promise.resolve().then(() => sample.json(buildHomePrompt(city, airport))).then((a) => cleanCoords(a), () => null);
  return withTimeout(ask, timeoutMs, null);
}

let seq = 0;

/**
 * placePicker({ id, places, known, value, onChange, config, sample, placeholder, note }) -> element.
 * value = { text, destId, place, loading }. onChange(next) after every change, including when a
 * lookup finishes (the box repaints its own preview, so callers just store the value; no redraw).
 * known: every planner place (default places), so naming one that isn't offered never offers a copy.
 */
export function placePicker({ id = `place-picker-${++seq}`, places, known = places, value, onChange, config, sample, placeholder = 'Type a city or pick a place', note = null }) {
  let cur = { text: '', destId: '', place: null, loading: false, ...(value || {}) };
  let active = -1;
  let options = [];
  const listId = `${id}-list`;
  const input = el('input', {
    type: 'text', id, value: cur.text, autocomplete: 'off', spellcheck: 'false', maxlength: String(NAME_MAX), placeholder,
    role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': listId,
  });
  const list = el('ul', { class: 'plain picker-list', id: listId, role: 'listbox', 'aria-label': 'Places', hidden: true });
  const preview = el('div', { class: 'picker-preview', 'aria-live': 'polite' });
  const set = (next) => { cur = next; onChange?.(cur); };

  const paintPreview = () => {
    clear(preview);
    if (cur.destId === CUSTOM_ID && cur.place) {
      preview.append(cur.loading
        ? el('p', { class: 'muted small' }, `Looking up ${cur.place.name}…`)
        : [el('p', { class: 'small' }, el('strong', {}, cur.place.name), cur.place.region ? ` · ${cur.place.region}` : ''),
          el('p', { class: 'muted small' }, previewText(cur.place, config?.currency || 'AUD')),
          el('p', { class: 'muted small' }, 'Only on this trip, not added to the places list.')]);
    } else if (note) preview.append(el('p', { class: 'muted small' }, note));
  };

  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
  const highlight = (i) => {
    active = i;
    [...list.children].forEach((li, j) => li.setAttribute('aria-selected', j === i ? 'true' : 'false'));
    if (i >= 0 && list.children[i]) { input.setAttribute('aria-activedescendant', list.children[i].id); list.children[i].scrollIntoView?.({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  };
  const open = () => {
    options = pickerOptions(places, input.value, known);
    clear(list);
    options.forEach((o, i) => {
      const li = el('li', { role: 'option', id: `${listId}-${i}`, class: o.kind === 'custom' ? 'picker-option picker-use' : 'picker-option', 'aria-selected': 'false' },
        o.kind === 'custom' ? o.label : [o.place.name, o.place.region ? el('span', { class: 'muted small' }, ` ${o.place.region}`) : null]);
      li.addEventListener('mousedown', (ev) => ev.preventDefault()); // keep focus in the box
      li.addEventListener('click', () => pick(o));
      list.append(li);
    });
    list.hidden = !options.length;
    input.setAttribute('aria-expanded', options.length ? 'true' : 'false');
    highlight(-1);
  };

  const watch = (name) => {
    lookUpCity(name, config, sample).then((place) => {
      if (!input.isConnected) return; // a newer render's box owns the value now
      if (cur.destId !== CUSTOM_ID || normName(cur.text) !== normName(name)) return; // typed on since
      set({ ...cur, place, loading: false });
      paintPreview();
    });
  };

  function pick(o) {
    close();
    if (o.kind === 'place') {
      input.value = o.place.name;
      set({ text: o.place.name, destId: o.place.id, place: null, loading: false });
    } else {
      input.value = o.name;
      const nameOnly = fromCityAnswer(null, o.name, config?.currency || 'AUD');
      if (!nameOnly) return;
      const canAsk = sample && typeof sample.json === 'function';
      set({ text: o.name, destId: CUSTOM_ID, place: nameOnly, loading: !!canAsk });
      if (canAsk) watch(o.name);
    }
    paintPreview();
  }

  input.addEventListener('input', () => {
    set({ text: input.value, destId: '', place: null, loading: false });
    paintPreview();
    open();
  });
  input.addEventListener('focus', open);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (list.hidden) open();
      if (!options.length) return;
      const d = ev.key === 'ArrowDown' ? 1 : -1;
      highlight((active + d + options.length) % options.length);
    } else if (ev.key === 'Enter' && !list.hidden && active >= 0) {
      ev.preventDefault(); // pick, don't submit the form
      pick(options[active]);
    } else if (ev.key === 'Escape' && !list.hidden) {
      ev.preventDefault();
      close();
    }
  });

  // A re-render while a lookup runs picks the result up from the shared lookup.
  if (cur.destId === CUSTOM_ID && cur.loading && sample && typeof sample.json === 'function') watch(cur.text);
  paintPreview();
  return el('div', { class: 'picker' }, input, list, preview);
}
