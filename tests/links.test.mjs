import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLinks, mapsLink } from '../src/links.js';
import { byId } from '../src/destinations.js';

const args = (dest) => ({ dest, start: '2027-03-20', end: '2027-03-29', travellers: 4 });
const melb = byId('melbourne');
const find = (links, site) => links.find((l) => l.site === site);
const u = (links, site) => new URL(find(links, site).url);

test('Melbourne links', () => {
  const links = buildLinks(args(melb));
  let g = u(links, 'Google Flights');
  assert.equal(g.host, 'www.google.com');
  assert.equal(g.pathname, '/travel/flights');
  assert.equal(g.searchParams.get('q'), 'Flights from SYD to MEL on 2027-03-20 through 2027-03-29');
  assert.equal(find(links, 'Skyscanner').url, 'https://www.skyscanner.com.au/transport/flights/syd/mel/270320/270329/?adultsv2=4');
  const a = u(links, 'Airbnb');
  assert.equal(a.host, 'www.airbnb.com.au');
  assert.equal(a.searchParams.get('checkin'), '2027-03-20');
  assert.equal(a.searchParams.get('checkout'), '2027-03-29');
  assert.equal(a.searchParams.get('adults'), '4');
  const v = u(links, 'VRBO');
  assert.ok(v.host.endsWith('vrbo.com'));
  assert.equal(v.searchParams.get('startDate'), '2027-03-20');
  assert.equal(v.searchParams.get('endDate'), '2027-03-29');
  assert.equal(v.searchParams.get('adults'), '4');
  const h = find(links, 'Hostelworld').url;
  assert.ok(new URL(h).host.endsWith('hostelworld.com'));
  assert.ok(h.includes('Melbourne') && h.includes('2027-03-20') && h.includes('2027-03-29'));
  const b = u(links, 'Booking.com');
  assert.equal(b.searchParams.get('checkin'), '2027-03-20');
  assert.equal(b.searchParams.get('checkout'), '2027-03-29');
  assert.equal(b.searchParams.get('group_adults'), '4');
  const y = u(links, 'GetYourGuide');
  assert.ok(y.host.endsWith('getyourguide.com'));
  assert.equal(y.searchParams.get('q'), 'Melbourne');
  assert.equal(find(links, 'Rome2Rio').url, 'https://www.rome2rio.com/map/Sydney/Melbourne');
  assert.deepEqual([...new Set(links.map((l) => l.category))].sort(), ['activities', 'flights', 'ground', 'stays']);
});

test('Blue Mountains: no flights, has Transport NSW ground link', () => {
  const links = buildLinks(args(byId('blue-mountains')));
  assert.equal(links.some((l) => l.category === 'flights'), false);
  const g = links.find((l) => l.category === 'ground' && l.site === 'Transport NSW');
  assert.equal(new URL(g.url).host, 'transportnsw.info');
});

test('car destinations only get Rome2Rio as ground', () => {
  const ground = buildLinks(args(byId('hunter-valley'))).filter((l) => l.category === 'ground');
  assert.deepEqual(ground.map((l) => l.site), ['Rome2Rio']);
});

test('mapsLink encodes the query', () => {
  const url = mapsLink('Lune Croissanterie', melb);
  assert.ok(url.startsWith('https://www.google.com/maps/search/?api=1&query='));
  assert.equal(new URL(url).searchParams.get('query'), 'Lune Croissanterie, Melbourne, Australia');
  const tricky = new URL(mapsLink('A&B #1', melb));
  assert.equal(tricky.searchParams.get('query'), 'A&B #1, Melbourne, Australia');
});
