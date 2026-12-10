// Safe rendering helpers. Everything that comes from guides, the web or
// friends goes through el() (textContent only, never innerHTML) and any link
// goes through safeUrl() (http:/https: only). The DOM-free parts (safeUrl,
// parseHash, writeErrorMessage) are importable under node for tests.

export const READ_ONLY_BANNER = 'View only. Sign in and ask the owner for an invite to plan.';

/** Returns the url (trimmed) when it is an absolute http:/https: url, else null. */
export function safeUrl(u) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  // Require an explicit "http(s)://" so forms like "http:foo" are refused too.
  if (!/^https?:\/\//i.test(s)) return null;
  let parsed;
  try { parsed = new URL(s); } catch { return null; }
  return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? s : null;
}

const doc = () => globalThis.document;

function append(node, child) {
  if (child == null || child === false || child === true) return;
  if (Array.isArray(child)) { for (const c of child) append(node, c); return; }
  if (typeof child === 'object' && ('nodeType' in child || 'tagName' in child)) { node.appendChild(child); return; }
  node.appendChild(doc().createTextNode(String(child)));
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * svg(tag, attrs, ...children): an SVG element for the map. Same refusals as el(): no on<event>,
 * style, href or namespaced attributes (so no links or scripts); strings become text nodes.
 */
export function svg(tag, attrs, ...children) {
  const node = doc().createElementNS(SVG_NS, tag);
  for (const [rawKey, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    const k = String(rawKey).toLowerCase();
    if (k.startsWith('on') || k === 'style' || k === 'href' || k.includes(':')) continue;
    node.setAttribute(rawKey, String(v));
  }
  append(node, children);
  return node;
}

/**
 * el(tag, attrs, ...children). Strings become text nodes. `on<event>` attrs
 * must be functions (strings are dropped). `href`/`src` pass through
 * safeUrl and are dropped when unsafe; http links open in a new tab.
 * `text` sets textContent. Booleans: true sets an empty attribute, false/null skips.
 */
export function el(tag, attrs, ...children) {
  const node = doc().createElement(tag);
  for (const [rawKey, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    // HTML lowercases attribute names, so match on the lowercased key:
    // "ONCLICK" or "HREF" must not slip past the checks below.
    const k = String(rawKey).toLowerCase();
    if (k.startsWith('on')) {
      if (typeof v === 'function') node.addEventListener(k.slice(2), v);
      continue;
    }
    // Never set these from attrs: style allows CSS injection (url() beacons,
    // overlays over the read-only banner); srcdoc and xlink:href carry markup or urls.
    if (k === 'style' || k === 'srcdoc' || k === 'xlink:href' || k.includes(':')) continue;
    if (k === 'text') { node.textContent = String(v); continue; }
    if (k === 'href' || k === 'src' || k === 'action' || k === 'formaction') {
      const url = safeUrl(v);
      if (!url) continue;
      node.setAttribute(k, url);
      if (k === 'href' && String(tag).toLowerCase() === 'a') {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
      continue;
    }
    if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') {
      node[k] = v;
      if (k !== 'value' && v === true) node.setAttribute(k, '');
      continue;
    }
    node.setAttribute(k, v === true ? '' : String(v));
  }
  append(node, children);
  return node;
}

/** A link when the url is safe, plain text otherwise. */
export function link(url, text, attrs = {}) {
  const href = safeUrl(url);
  return href ? el('a', { ...attrs, href }, text ?? href) : el('span', attrs, text ?? '');
}

/** Removes every child of a node. */
export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

// Routes: #calendar #ideas #find?start=…&end=… #trips #trip/<id> #group
export const ROUTES = ['calendar', 'ideas', 'find', 'trips', 'trip', 'group'];

export function parseHash(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  const [pathPart, query = ''] = raw.split('?');
  const [name, id] = pathPart.split('/');
  if (!ROUTES.includes(name)) return { route: 'calendar', params: {} };
  const params = {};
  if (id) params.id = safeDecode(id);
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const [k, v = ''] = pair.split('=');
    params[safeDecode(k)] = safeDecode(v);
  }
  return { route: name, params };
}

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

/** Words for a rejected write. Branches on DbError `.code`, never on message text. */
export function writeErrorMessage(err) {
  if (err instanceof Error && err.message === 'read-only' && !err.code) return READ_ONLY_BANNER;
  switch (err && err.code) {
    case 'invalid_argument':
    case 'transform_error':
      return "That didn't save. You may only have view access here. Ask the owner for an invite to plan.";
    case 'resource_exhausted':
      return 'Too many changes at once. Wait a moment, then try again.';
    case 'quota_exceeded':
      return "The group's planner is full, so that didn't save. Ask the owner to clear out old trips.";
    case 'revoked':
    case 'not_granted':
    case 'capability_disabled':
    case 'capability_removed':
      return "Saving isn't available on this page right now. Reload to try again.";
    default:
      if (err instanceof TypeError) return "That didn't save. Check the details and try again.";
      return "Couldn't reach the planner, so that didn't save. Check your connection and try again.";
  }
}

let toastTimer = null;

/** Shows a short message in the page's live region. */
export function toast(message) {
  const d = doc();
  if (!d) return;
  let box = d.getElementById('toast');
  if (!box) {
    box = el('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' });
    d.body.appendChild(box);
  }
  box.textContent = String(message);
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 5000);
}

/** toast() the words for a rejected write; returns the error's code (or 'read-only'). */
export function reportWriteError(err) {
  toast(writeErrorMessage(err));
  if (!(err && err.code) && err instanceof Error && err.message === 'read-only') return 'read-only';
  return (err && err.code) || 'unknown';
}

/** Inline error next to a control: a short paragraph with role=alert. */
export function inlineError(message) {
  return el('p', { class: 'inline-error', role: 'alert' }, message);
}
