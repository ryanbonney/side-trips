// Per-person trip budget by tier. All figures AUD, rounded to $5.

const round5 = (n) => Math.round(n / 5) * 5;

function stayFor(tier, [lo, hi], nights, travellers) {
  if (tier === 'shoestring') {
    return { range: [lo * nights, hi * nights], model: 'hostel bed' };
  }
  if (tier === 'mid') {
    return {
      range: [(lo * nights) / travellers, (hi * nights) / travellers],
      model: `shared apartment for ${travellers}`,
    };
  }
  if (tier === 'comfort') {
    const rooms = Math.ceil(travellers / 2);
    return {
      range: [(rooms * lo * nights) / travellers, (rooms * hi * nights) / travellers],
      model: 'hotel, 2 per room',
    };
  }
  throw new RangeError(`unknown tier: ${tier}`);
}

export function computeBudget({ bands, tier, nights, travellers }) {
  if (!Number.isInteger(travellers) || travellers < 1) throw new RangeError('travellers must be an integer >= 1');
  if (!Number.isInteger(nights) || nights < 0) throw new RangeError('nights must be an integer >= 0');
  const days = nights + 1;
  const scale = (r, k) => [round5(r[0] * k), round5(r[1] * k)];
  const stay = stayFor(tier, bands.stayNight, nights, travellers);
  const lines = {
    transport: scale(bands.transport, 1),
    stay: scale(stay.range, 1),
    food: scale(bands.food, days),
    activities: scale(bands.activities, days),
    nightlife: scale(bands.nightlife, days),
  };
  const total = [0, 1].map((i) => Object.values(lines).reduce((s, l) => s + l[i], 0));
  return { lines, total, stayModel: stay.model };
}

export function formatRange([lo, hi]) {
  return lo === hi ? `about $${lo}` : `$${lo}–${hi}`;
}
