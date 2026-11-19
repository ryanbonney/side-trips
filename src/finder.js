// Last-minute finder. Pure: returns a new array, never mutates its inputs.
import { nightsBetween, daysIn } from './dates.js';
import { computeBudget } from './budget.js';

export function rankDestinations({ destinations, start, end, tier, travellers, freeCountByDate, votesByDest, sort }) {
  const nights = nightsBetween(start, end); // throws RangeError if end < start
  const days = daysIn(start, end);
  const freeCount = Math.min(...days.map((d) => freeCountByDate?.[d] ?? 0));

  const rows = destinations
    .filter((dest) => dest.minNights <= nights)
    .map((dest) => ({
      dest,
      nights,
      total: [...computeBudget({ bands: dest.bands[tier], tier, nights, travellers }).total],
      freeCount,
      votes: votesByDest?.[dest.id] ?? 0,
    }));

  const cmp = {
    group: (a, b) => b.freeCount - a.freeCount || b.votes - a.votes || a.total[0] - b.total[0],
    cheapest: (a, b) => a.total[0] - b.total[0],
    closest: (a, b) => a.dest.travelMins - b.dest.travelMins,
  }[sort];
  if (!cmp) throw new RangeError(`unknown sort: ${sort}`);
  return rows.sort(cmp);
}
