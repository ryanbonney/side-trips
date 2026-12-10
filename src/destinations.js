// Destinations reachable from Sydney. Estimates, not quotes.
// All values are AUD, rough 2027 student-trip figures.
// travelMins = typical door-to-door minutes from central Sydney using the mode the
// transport band prices (train/bus/car when iata is null, otherwise flight plus
// airport and transfer time, plus any onward drive for 'car' entries).
// transport = per-person return trip. stayNight = per bed (shoestring hostel),
// per whole apartment for a small group (mid), per room (comfort).
// food, activities and nightlife = per person per day.
// Ground-only trips (iata null) keep the same fare in every tier; flight trips scale.
// Tiers are derived from the shoestring figures with fixed multipliers, so
// shoestring <= mid <= comfort always holds; stay is given explicitly per tier.

export const scale = ([lo, hi], k) => [Math.round(lo * k), Math.round(hi * k)];

export const MULT = {
  shoestring: { transport: 1, food: 1, activities: 1, nightlife: 1 },
  mid: { transport: 1.15, food: 1.7, activities: 1.4, nightlife: 1.5 },
  comfort: { transport: 1.4, food: 2.8, activities: 2, nightlife: 2.2 },
};

function dest(id, name, region, country, iata, ground, travelMins, minNights, tags, searchName, base) {
  const bands = {};
  for (const tier of ['shoestring', 'mid', 'comfort']) {
    const m = MULT[tier];
    const k = iata === null ? 1 : m.transport;
    bands[tier] = {
      transport: scale(base.transport, k),
      stayNight: base.stay[tier],
      food: scale(base.food, m.food),
      activities: scale(base.activities, m.activities),
      nightlife: scale(base.nightlife, m.nightlife),
    };
  }
  const at = COORDS[id];
  const out = { id, name, region, country, iata, ground, travelMins, minNights, tags, searchName, bands };
  return at ? { ...out, lat: at[0], lng: at[1] } : out;
}

const stay = (s, m, c) => ({ shoestring: s, mid: m, comfort: c });

// Map positions [lat, lng]: the town or city a trip there usually centres on.
const COORDS = {
  'blue-mountains': [-33.71, 150.31], 'hunter-valley': [-32.79, 151.29], 'jervis-bay': [-35.04, 150.67],
  'port-stephens': [-32.72, 152.14], newcastle: [-32.93, 151.78], canberra: [-35.28, 149.13],
  'byron-bay': [-28.64, 153.61], 'gold-coast': [-28.0, 153.43], brisbane: [-27.47, 153.03], noosa: [-26.39, 153.09],
  melbourne: [-37.81, 144.96], 'great-ocean-road': [-38.54, 143.97], 'hobart-tasmania': [-42.88, 147.33],
  adelaide: [-34.93, 138.6], 'cairns-gbr': [-16.92, 145.77], whitsundays: [-20.27, 148.72], uluru: [-25.34, 131.04],
  perth: [-31.95, 115.86], auckland: [-36.85, 174.76], queenstown: [-45.03, 168.66], rotorua: [-38.14, 176.25],
  wellington: [-41.29, 174.78], fiji: [-17.8, 177.42], bali: [-8.65, 115.22], tokyo: [35.68, 139.69], singapore: [1.35, 103.82],
};

export const DESTINATIONS = [
  dest('blue-mountains', 'Blue Mountains', 'NSW', 'AU', null, 'train', 120, 0, ['nature', 'adventure', 'chill'], 'Blue Mountains, Australia',
    { transport: [10, 20], stay: stay([35, 55], [160, 260], [180, 300]), food: [30, 50], activities: [0, 40], nightlife: [0, 30] }),
  dest('hunter-valley', 'Hunter Valley', 'NSW', 'AU', null, 'car', 150, 1, ['food', 'chill'], 'Hunter Valley, Australia',
    { transport: [40, 80], stay: stay([45, 70], [180, 300], [200, 350]), food: [35, 60], activities: [20, 60], nightlife: [10, 50] }),
  dest('jervis-bay', 'Jervis Bay', 'NSW', 'AU', null, 'car', 180, 1, ['beach', 'nature', 'chill'], 'Jervis Bay, Australia',
    { transport: [40, 80], stay: stay([40, 65], [200, 350], [220, 380]), food: [30, 50], activities: [0, 60], nightlife: [0, 25] }),
  dest('port-stephens', 'Port Stephens', 'NSW', 'AU', null, 'car', 180, 1, ['beach', 'adventure', 'chill'], 'Port Stephens, Australia',
    { transport: [45, 90], stay: stay([40, 65], [180, 320], [200, 350]), food: [30, 50], activities: [10, 70], nightlife: [0, 30] }),
  dest('newcastle', 'Newcastle', 'NSW', 'AU', null, 'train', 165, 1, ['beach', 'city', 'food'], 'Newcastle, Australia',
    { transport: [20, 35], stay: stay([35, 60], [150, 260], [170, 300]), food: [30, 55], activities: [0, 35], nightlife: [15, 50] }),
  dest('canberra', 'Canberra', 'ACT', 'AU', null, 'bus', 240, 1, ['city', 'chill'], 'Canberra, Australia',
    { transport: [45, 90], stay: stay([35, 60], [150, 250], [170, 280]), food: [30, 55], activities: [0, 30], nightlife: [10, 45] }),
  dest('byron-bay', 'Byron Bay', 'NSW', 'AU', 'BNK', null, 180, 2, ['beach', 'chill', 'nightlife'], 'Byron Bay, Australia',
    { transport: [140, 320], stay: stay([40, 70], [200, 380], [250, 450]), food: [35, 65], activities: [10, 80], nightlife: [20, 70] }),
  dest('gold-coast', 'Gold Coast', 'QLD', 'AU', 'OOL', null, 235, 2, ['beach', 'nightlife', 'adventure'], 'Gold Coast, Australia',
    { transport: [130, 280], stay: stay([35, 60], [180, 320], [200, 380]), food: [30, 55], activities: [20, 120], nightlife: [20, 70] }),
  dest('brisbane', 'Brisbane', 'QLD', 'AU', 'BNE', null, 240, 2, ['city', 'food', 'nightlife'], 'Brisbane, Australia',
    { transport: [130, 280], stay: stay([35, 60], [170, 300], [190, 340]), food: [30, 55], activities: [0, 50], nightlife: [20, 70] }),
  dest('noosa', 'Noosa', 'QLD', 'AU', 'MCY', null, 270, 3, ['beach', 'nature', 'chill'], 'Noosa, Australia',
    { transport: [160, 320], stay: stay([40, 65], [220, 400], [260, 480]), food: [35, 65], activities: [10, 70], nightlife: [10, 50] }),
  dest('melbourne', 'Melbourne', 'VIC', 'AU', 'MEL', null, 245, 2, ['city', 'food', 'nightlife'], 'Melbourne, Australia',
    { transport: [100, 260], stay: stay([35, 60], [170, 300], [200, 360]), food: [30, 60], activities: [0, 50], nightlife: [20, 80] }),
  dest('great-ocean-road', 'Great Ocean Road', 'VIC', 'AU', 'MEL', 'car', 280, 3, ['nature', 'adventure', 'beach'], 'Great Ocean Road, Australia',
    { transport: [160, 340], stay: stay([40, 65], [180, 320], [200, 360]), food: [30, 55], activities: [10, 70], nightlife: [0, 30] }),
  dest('hobart-tasmania', 'Hobart / Tasmania', 'TAS', 'AU', 'HBA', null, 265, 3, ['nature', 'food', 'adventure'], 'Hobart, Australia',
    { transport: [150, 340], stay: stay([40, 65], [180, 320], [210, 380]), food: [35, 65], activities: [10, 80], nightlife: [10, 50] }),
  dest('adelaide', 'Adelaide', 'SA', 'AU', 'ADL', null, 280, 2, ['city', 'food', 'chill'], 'Adelaide, Australia',
    { transport: [130, 300], stay: stay([35, 60], [160, 280], [180, 330]), food: [30, 55], activities: [0, 50], nightlife: [10, 50] }),
  dest('cairns-gbr', 'Cairns / Great Barrier Reef', 'QLD', 'AU', 'CNS', null, 345, 4, ['beach', 'nature', 'adventure'], 'Cairns, Australia',
    { transport: [250, 520], stay: stay([35, 60], [170, 300], [200, 380]), food: [30, 55], activities: [30, 220], nightlife: [10, 50] }),
  dest('whitsundays', 'Whitsundays', 'QLD', 'AU', 'PPP', null, 330, 3, ['beach', 'nature', 'adventure'], 'Whitsundays, Australia',
    { transport: [250, 520], stay: stay([40, 70], [200, 380], [250, 500]), food: [35, 65], activities: [30, 250], nightlife: [10, 50] }),
  dest('uluru', 'Uluru', 'NT', 'AU', 'AYQ', null, 330, 3, ['nature', 'adventure'], 'Uluru, Australia',
    { transport: [350, 700], stay: stay([45, 80], [250, 450], [350, 700]), food: [40, 75], activities: [20, 180], nightlife: [0, 30] }),
  dest('perth', 'Perth', 'WA', 'AU', 'PER', null, 450, 4, ['city', 'beach', 'food'], 'Perth, Australia',
    { transport: [250, 550], stay: stay([35, 60], [170, 300], [200, 360]), food: [30, 55], activities: [0, 60], nightlife: [15, 60] }),
  dest('auckland', 'Auckland', 'North Island', 'NZ', 'AKL', null, 360, 4, ['city', 'nature', 'food'], 'Auckland, New Zealand',
    { transport: [350, 650], stay: stay([40, 65], [180, 300], [210, 380]), food: [35, 65], activities: [10, 100], nightlife: [15, 60] }),
  dest('queenstown', 'Queenstown', 'South Island', 'NZ', 'ZQN', null, 380, 4, ['adventure', 'nature', 'nightlife'], 'Queenstown, New Zealand',
    { transport: [400, 750], stay: stay([45, 75], [220, 380], [260, 480]), food: [40, 70], activities: [30, 250], nightlife: [20, 70] }),
  dest('rotorua', 'Rotorua', 'North Island', 'NZ', 'ROT', null, 420, 3, ['nature', 'adventure', 'chill'], 'Rotorua, New Zealand',
    { transport: [380, 700], stay: stay([40, 65], [170, 290], [200, 360]), food: [35, 60], activities: [20, 150], nightlife: [0, 40] }),
  dest('wellington', 'Wellington', 'North Island', 'NZ', 'WLG', null, 360, 3, ['city', 'food', 'nightlife'], 'Wellington, New Zealand',
    { transport: [350, 650], stay: stay([40, 65], [180, 300], [210, 380]), food: [35, 65], activities: [0, 60], nightlife: [15, 60] }),
  dest('fiji', 'Fiji', 'Pacific', 'FJ', 'NAN', null, 420, 5, ['beach', 'chill', 'adventure'], 'Nadi, Fiji',
    { transport: [450, 850], stay: stay([30, 55], [150, 280], [220, 500]), food: [25, 55], activities: [20, 150], nightlife: [10, 50] }),
  dest('bali', 'Bali', 'Indonesia', 'ID', 'DPS', null, 540, 6, ['beach', 'chill', 'nightlife', 'food'], 'Bali, Indonesia',
    { transport: [450, 850], stay: stay([15, 30], [80, 180], [140, 350]), food: [15, 35], activities: [10, 70], nightlife: [10, 50] }),
  dest('tokyo', 'Tokyo', 'Honshu', 'JP', 'HND', null, 750, 6, ['city', 'food', 'nightlife'], 'Tokyo, Japan',
    { transport: [700, 1300], stay: stay([40, 70], [180, 320], [220, 420]), food: [35, 65], activities: [10, 80], nightlife: [15, 70] }),
  dest('singapore', 'Singapore', 'Singapore', 'SG', 'SIN', null, 660, 4, ['city', 'food', 'nightlife'], 'Singapore',
    { transport: [450, 850], stay: stay([35, 65], [200, 360], [250, 450]), food: [20, 50], activities: [10, 90], nightlife: [20, 90] }),
];

const INDEX = new Map(DESTINATIONS.map((d) => [d.id, d]));

export function byId(id) {
  return INDEX.get(id);
}
