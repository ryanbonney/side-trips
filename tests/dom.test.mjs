import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { safeUrl, el, parseHash, writeErrorMessage, READ_ONLY_BANNER } from '../src/ui/dom.js';

test('safeUrl drops javascript: urls', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl(' JavaScript:alert(1)'), null);
});

test('safeUrl drops data: urls', () => {
  assert.equal(safeUrl('data:text/html,x'), null);
});

test('safeUrl keeps https urls unchanged', () => {
  assert.equal(safeUrl('https://reddit.com/r/sydney'), 'https://reddit.com/r/sydney');
  assert.equal(safeUrl('http://example.com/a?b=1'), 'http://example.com/a?b=1');
});

test('safeUrl drops relative, other schemes and non-strings', () => {
  for (const u of ['/r/sydney', 'mailto:a@b.c', 'vbscript:x', 'ftp://x.y', '', null, undefined, 42, {}]) {
    assert.equal(safeUrl(u), null, String(u));
  }
});

// A minimal fake document: enough for el(), with no innerHTML setter at all
// so any use of it would be visible.
function fakeDocument() {
  const make = (tag) => {
    const node = {
      tagName: tag.toUpperCase(), attrs: {}, children: [], listeners: {}, textContent: '',
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild(c) { this.children.push(c); return c; },
      addEventListener(t, fn) { this.listeners[t] = fn; },
    };
    Object.defineProperty(node, 'innerHTML', { set() { throw new Error('innerHTML used'); } });
    return node;
  };
  return {
    createElement: make,
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
  };
}

const realDoc = globalThis.document;
afterEach(() => { globalThis.document = realDoc; });

test('el renders hostile text as text and drops unsafe hrefs', () => {
  globalThis.document = fakeDocument();
  const a = el('a', { href: 'javascript:alert(1)', class: 'x', onclick: 'alert(1)' }, '<img src=x onerror=alert(1)>');
  assert.equal(a.attrs.href, undefined);
  assert.equal(a.attrs.onclick, undefined);
  assert.equal(a.attrs.class, 'x');
  assert.equal(a.children[0].textContent, '<img src=x onerror=alert(1)>');
  const ok = el('a', { href: 'https://reddit.com/r/sydney' }, 'r/sydney');
  assert.equal(ok.attrs.href, 'https://reddit.com/r/sydney');
  assert.equal(ok.attrs.rel, 'noopener noreferrer');
  let clicked = false;
  const b = el('button', { onclick: () => { clicked = true; } }, 'Go', null, false, ['!']);
  b.listeners.click();
  assert.equal(clicked, true);
  assert.deepEqual(b.children.map((c) => c.textContent), ['Go', '!']);
});

test('safeUrl drops protocol-relative, smuggled and slashless urls', () => {
  assert.equal(safeUrl('//evil.com'), null);
  assert.equal(safeUrl('java\tscript:alert(1)'), null);
  assert.equal(safeUrl('http:foo'), null);
  assert.equal(safeUrl('HTTPS://Example.com/x'), 'HTTPS://Example.com/x');
});

test('el matches attribute names case-insensitively and drops dangerous ones', () => {
  globalThis.document = fakeDocument();
  const a = el('a', {
    ONCLICK: 'alert(1)', OnMouseOver: 'alert(1)', HREF: 'javascript:alert(1)',
    style: 'background:url(https://evil.example/beacon)', STYLE: 'display:none',
    srcdoc: '<script>alert(1)</script>', 'xlink:href': 'javascript:alert(1)', title: 'ok',
  }, 'x');
  assert.deepEqual(Object.keys(a.attrs), ['title']);
  assert.deepEqual(a.listeners, {});
  const b = el('a', { HREF: 'https://reddit.com/r/sydney' }, 'r/sydney');
  assert.equal(b.attrs.href, 'https://reddit.com/r/sydney');
  let hit = false;
  el('button', { ONCLICK: () => { hit = true; } }).listeners.click();
  assert.equal(hit, true);
});

test('parseHash routes tabs, trips and params', () => {
  assert.deepEqual(parseHash(''), { route: 'calendar', params: {} });
  assert.deepEqual(parseHash('#ideas'), { route: 'ideas', params: {} });
  assert.deepEqual(parseHash('#trip/abc123'), { route: 'trip', params: { id: 'abc123' } });
  assert.deepEqual(parseHash('#find?start=2027-03-05&end=2027-03-07'),
    { route: 'find', params: { start: '2027-03-05', end: '2027-03-07' } });
  assert.deepEqual(parseHash('#nonsense'), { route: 'calendar', params: {} });
});

test('writeErrorMessage branches on code', () => {
  assert.equal(writeErrorMessage(new Error('read-only')), READ_ONLY_BANNER);
  assert.match(writeErrorMessage({ code: 'invalid_argument' }), /didn't save/);
  assert.match(writeErrorMessage({ code: 'not_granted' }), /isn't available/);
  assert.match(writeErrorMessage({ code: 'quota_exceeded' }), /full/);
  assert.match(writeErrorMessage({ code: 'something_new' }), /try again/i);
  assert.equal(READ_ONLY_BANNER, 'View only. Sign in and ask the owner for an invite to plan.');
});

// ---- svg(): SVG elements with the same refusals as el() ----
import { svg } from '../src/ui/dom.js';

function fakeDocumentNS() {
  const d = fakeDocument();
  return { ...d, createElementNS: (ns, tag) => Object.assign(d.createElement(tag), { ns }) };
}

test('svg makes namespaced nodes and refuses scripts, styles and links', () => {
  globalThis.document = fakeDocumentNS();
  const n = svg('path', { d: 'M0 0', onclick: () => {}, style: 'x', href: 'https://x', 'xlink:href': 'y', class: 'land' }, '<b>t</b>');
  assert.equal(n.ns, 'http://www.w3.org/2000/svg');
  assert.deepEqual(Object.keys(n.attrs).sort(), ['class', 'd']);
  assert.equal(n.children[0].textContent, '<b>t</b>');
  assert.equal(n.listeners.click, undefined);
});
