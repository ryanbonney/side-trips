// Booking links. Pure URL builders: the page links out, nothing is fetched or scraped.
// All URLs are built with URL / URLSearchParams / encodeURIComponent.

const yymmdd = (iso) => iso.replaceAll('-', '').slice(2);
const place = (dest) => dest.searchName.split(',')[0].trim();

function make(origin, path, params) {
  const url = new URL(path, origin);
  if (params) for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  return url.toString();
}

export function buildLinks({ dest, start, end, travellers, origin = { airport: 'SYD', city: 'Sydney' }, sydney = true }) {
  const links = [];
  const add = (site, category, url) => links.push({ site, category, url });
  const city = place(dest);
  const from = origin && origin.airport ? String(origin.airport).toUpperCase() : null;
  const fromCity = origin && origin.city ? String(origin.city).trim() : '';

  if (dest.iata && from && from !== dest.iata.toUpperCase()) {
    const to = dest.iata;
    add('Google Flights', 'flights', make('https://www.google.com', '/travel/flights', {
      q: `Flights from ${from} to ${to} on ${start} through ${end}`,
    }));
    const sky = new URL(`/transport/flights/${encodeURIComponent(from.toLowerCase())}/${encodeURIComponent(to.toLowerCase())}/${yymmdd(start)}/${yymmdd(end)}/`, sydney ? 'https://www.skyscanner.com.au' : 'https://www.skyscanner.net');
    sky.searchParams.set('adultsv2', String(travellers));
    add('Skyscanner', 'flights', sky.toString());
  }

  if (!dest.iata && !dest.ground && from) {
    add('Google Flights', 'flights', make('https://www.google.com', '/travel/flights', {
      q: `Flights from ${from} to ${city} on ${start} through ${end}`,
    }));
  }

  add('Airbnb', 'stays', make(sydney ? 'https://www.airbnb.com.au' : 'https://www.airbnb.com', `/s/${encodeURIComponent(dest.searchName.replace(/,\s*/g, '--'))}/homes`, {
    checkin: start, checkout: end, adults: travellers,
  }));
  add('VRBO', 'stays', make('https://www.vrbo.com', '/search', {
    destination: dest.searchName, startDate: start, endDate: end, adults: travellers,
  }));
  add('Hostelworld', 'stays', make('https://www.hostelworld.com', '/search', {
    search_keywords: dest.searchName, date_from: start, date_to: end, number_of_guests: travellers,
  }));
  add('Booking.com', 'stays', make('https://www.booking.com', '/searchresults.html', {
    ss: dest.searchName, checkin: start, checkout: end, group_adults: travellers,
  }));

  add('GetYourGuide', 'activities', make('https://www.getyourguide.com', '/s/', { q: city }));

  if (sydney && (dest.ground === 'train' || dest.ground === 'bus')) {
    add('Transport NSW', 'ground', 'https://transportnsw.info/trip');
  }
  if (fromCity) {
    add('Rome2Rio', 'ground', new URL(`/map/${encodeURIComponent(fromCity)}/${encodeURIComponent(city)}`, 'https://www.rome2rio.com').toString());
  }
  return links;
}

export function mapsLink(placeName, dest) {
  return make('https://www.google.com', '/maps/search/', {
    api: 1, query: `${placeName}, ${dest.searchName}`,
  });
}

/** OpenStreetMap search for a place, opened outside the page for street-level detail. */
export function osmLink(dest) {
  return make('https://www.openstreetmap.org', '/search', { query: dest.searchName });
}
