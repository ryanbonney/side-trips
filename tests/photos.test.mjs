import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { PHOTO_KEYS, PHOTOS, PHOTO_CREDITS, photoFor, photoImg } from '../src/photos.js';

const realDoc = globalThis.document;
afterEach(() => { globalThis.document = realDoc; });
const fakeDocument = () => ({
  createElement: (tag) => ({ tagName: tag.toUpperCase(), attrs: {}, style: {}, setAttribute(k, v) { this.attrs[k] = String(v); } }),
});

test('there is one photo per tag plus a neutral travel photo', () => {
  assert.deepEqual(PHOTO_KEYS, ['beach', 'city', 'food', 'nightlife', 'nature', 'adventure', 'chill', 'travel']);
  for (const k of PHOTO_KEYS) assert.match(PHOTOS[k], /^data:image\/(webp|jpeg|svg\+xml)/, k);
});

test('photoFor uses the first known tag, else travel', () => {
  assert.equal(photoFor({ tags: ['chill', 'beach'] }), 'chill');
  assert.equal(photoFor({ tags: ['nope', 'city'] }), 'city');
  assert.equal(photoFor({ tags: [] }), 'travel');
  assert.equal(photoFor({}), 'travel');
  assert.equal(photoFor(null), 'travel');
});

test('photoImg only ever uses a built-in photo', () => {
  globalThis.document = fakeDocument();
  assert.equal(photoImg('javascript:alert(1)').src, PHOTOS.travel);
  const img = photoImg('beach', 'Beach');
  assert.equal(img.src, PHOTOS.beach);
  assert.equal(img.alt, 'Beach');
  assert.equal(img.attrs.loading, 'lazy');
});

test('credits name a source and licence for each real photo', () => {
  for (const c of PHOTO_CREDITS) {
    assert.ok(PHOTO_KEYS.includes(c.key));
    for (const f of ['title', 'author', 'licence', 'source']) assert.ok(typeof c[f] === 'string' && c[f], `${c.key}.${f}`);
    assert.match(c.source, /^https:\/\//);
  }
});

test('photoImg frames each photo on its subject', async () => {
  const { PHOTO_FOCUS } = await import('../src/photos.js');
  globalThis.document = fakeDocument();
  assert.equal(photoImg('beach').style.objectPosition, PHOTO_FOCUS.beach);
  assert.match(PHOTO_FOCUS.beach, /^center \d+%$/);
  assert.equal(photoImg('city').style.objectPosition, PHOTO_FOCUS.city || '');
});
