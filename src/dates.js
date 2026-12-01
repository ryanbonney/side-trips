// UNSW 2027 calendar and date helpers. All date maths is UTC on ISO strings.

export const UNSW_2027 = [
  { name: 'Before Summer Term', start: '2027-01-01', end: '2027-01-03', kind: 'break' },
  { name: 'Summer Term', start: '2027-01-04', end: '2027-02-08', kind: 'teaching' },
  { name: 'Australia Day', start: '2027-01-26', end: '2027-01-26', kind: 'holiday' },
  { name: 'Term 1 O-Week', start: '2027-02-08', end: '2027-02-14', kind: 'orientation' },
  { name: 'Term 1 teaching', start: '2027-02-15', end: '2027-04-23', kind: 'teaching' },
  { name: 'Flexibility week + Easter', start: '2027-03-20', end: '2027-03-29', kind: 'break' },
  { name: 'Study period', start: '2027-04-24', end: '2027-04-29', kind: 'study' },
  { name: 'Exams', start: '2027-04-30', end: '2027-05-13', kind: 'exams' },
  { name: 'Term 1 break', start: '2027-05-14', end: '2027-05-23', kind: 'break' },
  { name: 'After term', start: '2027-05-24', end: '2027-05-31', kind: 'break' },
];

export const DEFAULT_RANGE = { start: '2027-01-01', end: '2027-05-31' };

const DAY_MS = 86400000;

function toMs(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function toIso(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function nightsBetween(start, end) {
  const diff = toMs(end) - toMs(start);
  if (diff < 0) throw new RangeError('end before start');
  return Math.round(diff / DAY_MS);
}

export function daysIn(start, end) {
  const out = [];
  for (let t = toMs(start); t <= toMs(end); t += DAY_MS) out.push(toIso(t));
  return out;
}

export function periodsOn(date, periods) {
  return periods.filter(p => p.start <= date && date <= p.end);
}

export function isFreeByDefault(date, periods) {
  const on = periodsOn(date, periods);
  if (on.some(p => p.kind === 'break' || p.kind === 'holiday')) return true;
  const dow = new Date(toMs(date)).getUTCDay();
  const weekend = dow === 0 || dow === 6;
  return weekend && !on.some(p => p.kind === 'exams' || p.kind === 'study' || p.kind === 'busy');
}
