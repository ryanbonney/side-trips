// Weekly class schedules: validation, .ics import, a one-line summary and the free-day rule.
// Only {day, start, end} is ever kept, never class names, rooms or teachers. Pure functions.
import { periodsOn, isFreeByDefault } from './dates.js';

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const MAX_CLASSES = 40;
export const SOURCES = ['ics', 'image', 'manual'];
const MAX_ICS_BYTES = 2 * 1024 * 1024;
const MAX_CLASS_MINS = 12 * 60;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const CLASS_KEYS = ['day', 'start', 'end'];
const SCHEDULE_KEYS = ['classes', 'source', 'updatedAt'];
const LABEL = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Strict check of one stored class. Returns an error message or ''.
function classError(c) {
  if (!isObj(c)) return 'class must be an object';
  const extra = Object.keys(c).filter((k) => !CLASS_KEYS.includes(k));
  if (extra.length) return `class has unexpected fields: ${extra.join(', ')}`;
  if (!DAYS.includes(c.day)) return 'day must be mon..sun';
  if (typeof c.start !== 'string' || !TIME_RE.test(c.start)) return 'start must be HH:MM';
  if (typeof c.end !== 'string' || !TIME_RE.test(c.end)) return 'end must be HH:MM';
  if (c.end <= c.start) return 'end must be after start';
  return '';
}

export function validateSchedule(s) {
  const errors = [];
  if (!isObj(s)) return { ok: false, errors: ['schedule must be an object'] };
  const extra = Object.keys(s).filter((k) => !SCHEDULE_KEYS.includes(k));
  if (extra.length) errors.push(`unexpected fields: ${extra.join(', ')}`);
  if (!Array.isArray(s.classes)) errors.push('classes must be a list');
  else {
    if (s.classes.length > MAX_CLASSES) errors.push(`at most ${MAX_CLASSES} classes`);
    s.classes.forEach((c, i) => { const e = classError(c); if (e) errors.push(`class ${i + 1}: ${e}`); });
  }
  if (!SOURCES.includes(s.source)) errors.push('source must be ics, image or manual');
  if ('updatedAt' in s && typeof s.updatedAt !== 'string') errors.push('updatedAt must be text');
  return { ok: errors.length === 0, errors };
}

// Lenient reading of one row ('Wed', 'Wednesday', '9:00'); strict result or null.
function normaliseRow(r) {
  if (!isObj(r)) return null;
  const day = typeof r.day === 'string' ? r.day.trim().toLowerCase().slice(0, 3) : '';
  const time = (v) => {
    const m = typeof v === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(v.trim()) : null;
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
  };
  const row = { day, start: time(r.start), end: time(r.end) };
  return classError(row) ? null : row;
}

const order = (a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.start.localeCompare(b.start) || a.end.localeCompare(b.end);

// Invalid rows are dropped and counted; duplicates merge; sorted by day then time; capped at 40.
// Valid rows past the cap are counted in `capped` (present only when > 0), not in `dropped`.
export function cleanClasses(rows) {
  if (!Array.isArray(rows)) return { classes: [], dropped: 0 };
  const seen = new Map();
  let dropped = 0;
  for (const r of rows) {
    const row = normaliseRow(r);
    if (!row) { dropped += 1; continue; }
    const key = `${row.day} ${row.start} ${row.end}`;
    if (!seen.has(key)) seen.set(key, row);
  }
  const all = [...seen.values()].sort(order);
  const out = { classes: all.slice(0, MAX_CLASSES), dropped };
  if (all.length > MAX_CLASSES) out.capped = all.length - MAX_CLASSES;
  return out;
}

// --- .ics ---

function unfoldLines(text) {
  return text.replace(/\r\n[ \t]|\n[ \t]|\r[ \t]/g, '').split(/\r\n|\n|\r/);
}

// "NAME;PARAM=x;PARAM2="a:b":VALUE" -> {name, params, value}. Colons inside quotes are skipped.
function parseLine(line) {
  let inQuote = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ':' && !inQuote) {
      const head = line.slice(0, i).split(';');
      return { name: head[0].toUpperCase(), params: head.slice(1).map((p) => p.toUpperCase()), value: line.slice(i + 1).trim() };
    }
  }
  return null;
}

// Wall-clock date-time from an ICS value. UTC ('Z') values are shown in the viewer's own zone.
// Returns {y, mo, d, h, mi, shift} or null (all-day dates and anything unreadable). shift is the
// local date minus the written date in days (-1/0/+1; always 0 unless the value is UTC), so
// BYDAY weekdays, which are written in UTC too, can be moved the same way.
function readDateTime(prop) {
  if (!prop || prop.params.includes('VALUE=DATE')) return null;
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/.exec(prop.value);
  if (!m) return null;
  let [y, mo, d, h, mi] = m.slice(1, 6).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  let shift = 0;
  if (m[7] === 'Z') {
    const t = new Date(Date.UTC(y, mo - 1, d, h, mi));
    const utcDay = Date.UTC(y, mo - 1, d);
    [y, mo, d, h, mi] = [t.getFullYear(), t.getMonth() + 1, t.getDate(), t.getHours(), t.getMinutes()];
    shift = Math.round((Date.UTC(y, mo - 1, d) - utcDay) / 86400000);
  }
  return { y, mo, d, h, mi, shift };
}

const minsOf = (t) => Date.UTC(t.y, t.mo - 1, t.d, t.h, t.mi) / 60000;
const hhmm = (h, mi) => `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;

function durationMins(value) {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value || '');
  if (!m || value === 'P' || value.endsWith('T')) return null;
  const [w, d, h, mi] = m.slice(1, 5).map((x) => Number(x || 0));
  return ((w * 7 + d) * 24 + h) * 60 + mi;
}

const ICS_DAYS = { MO: 'mon', TU: 'tue', WE: 'wed', TH: 'thu', FR: 'fri', SA: 'sat', SU: 'sun' };

function eventRows(props) {
  if ((props.STATUS?.value || '').toUpperCase() === 'CANCELLED') return [];
  const start = readDateTime(props.DTSTART);
  if (!start) return [];
  let mins;
  if (props.DTEND) {
    const end = readDateTime(props.DTEND);
    if (!end) return [];
    mins = minsOf(end) - minsOf(start);
  } else mins = durationMins(props.DURATION?.value);
  if (!mins || mins <= 0 || mins > MAX_CLASS_MINS) return [];
  const endMins = start.h * 60 + start.mi + mins;
  if (endMins >= 24 * 60) return [];
  const startDay = DAYS[(new Date(Date.UTC(start.y, start.mo - 1, start.d)).getUTCDay() + 6) % 7];
  let days = [startDay];
  const rule = props.RRULE?.value?.toUpperCase();
  if (rule) {
    const parts = Object.fromEntries(rule.split(';').map((p) => p.split('=')));
    if ((parts.FREQ === 'WEEKLY' || parts.FREQ === 'DAILY') && parts.BYDAY) {
      const byDay = parts.BYDAY.split(',').map((x) => ICS_DAYS[x.replace(/^[+-]?\d+/, '')]).filter(Boolean)
        .map((day) => DAYS[(DAYS.indexOf(day) + start.shift + 7) % 7]);
      if (byDay.length) days = byDay;
    }
  }
  const s = hhmm(start.h, start.mi);
  const e = hhmm(Math.floor(endMins / 60), endMins % 60);
  return days.map((day) => ({ day, start: s, end: e }));
}

// Weekly class pattern from a calendar file. Never throws.
export function parseIcs(text) {
  try {
    if (typeof text !== 'string') return { classes: [], dropped: 0 };
    if (text.length > MAX_ICS_BYTES || new TextEncoder().encode(text).length > MAX_ICS_BYTES) {
      return { classes: [], dropped: 0, tooBig: true };
    }
    const rows = [];
    let props = null;
    for (const raw of unfoldLines(text)) {
      const line = raw.trim();
      if (/^BEGIN:VEVENT$/i.test(line)) { props = {}; continue; }
      if (/^END:VEVENT$/i.test(line)) { if (props) rows.push(...eventRows(props)); props = null; continue; }
      if (!props) continue;
      const p = parseLine(line);
      if (p && !(p.name in props)) props[p.name] = p;
    }
    return cleanClasses(rows);
  } catch {
    return { classes: [], dropped: 0 };
  }
}

// e.g. 'Classes Mon, Tue, Thu · Wed, Fri free'. Free days are weekdays (Mon–Fri) only.
export function scheduleSummary(classes) {
  if (!Array.isArray(classes) || !classes.length) return '';
  const has = new Set(classes.map((c) => c?.day));
  const on = DAYS.filter((d) => has.has(d));
  if (!on.length) return '';
  const free = DAYS.slice(0, 5).filter((d) => !has.has(d));
  const text = `Classes ${on.map((d) => LABEL[d]).join(', ')}`;
  return free.length ? `${text} · ${free.map((d) => LABEL[d]).join(', ')} free` : text;
}

// Default free/busy for one person. Breaks and holidays free; exams, study and busy periods busy.
// On a teaching weekday, busy only if the schedule has a class that weekday. Everything else (and
// anyone without a schedule) follows isFreeByDefault.
export function freeByDefault(date, periods, schedule) {
  const classes = schedule?.classes;
  if (!Array.isArray(classes) || !classes.length) return isFreeByDefault(date, periods);
  const on = periodsOn(date, periods);
  if (on.some((p) => p.kind === 'break' || p.kind === 'holiday')) return true;
  if (on.some((p) => p.kind === 'exams' || p.kind === 'study' || p.kind === 'busy')) return false;
  const [y, m, d] = date.split('-').map(Number);
  const day = DAYS[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7];
  if (day === 'sat' || day === 'sun') return isFreeByDefault(date, periods);
  const teaching = periods.some((p) => p.kind === 'teaching') ? on.some((p) => p.kind === 'teaching') : true;
  if (!teaching) return isFreeByDefault(date, periods);
  return !classes.some((c) => c?.day === day);
}
