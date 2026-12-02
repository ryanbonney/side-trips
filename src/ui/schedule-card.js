// Group -> "My class schedule": import a calendar file, read a screenshot with Claude, or type
// classes by hand. Every way in ends in the same review table; nothing is written until Save.
// Only {day, start, end} is kept. Unsaved rows live in module state so redraws don't lose them.
import { el, clear, toast, inlineError } from './dom.js';
import { DAYS, MAX_CLASSES, cleanClasses, parseIcs, scheduleSummary } from '../schedule.js';

export const PDF_NOTE = 'PDF? Take a screenshot of it and use Read a screenshot.';
const NO_SCREENSHOT_NOTE = 'Got a timetable on paper or in a PDF? Import a calendar file or add classes by hand.';
const MAX_ICS_BYTES = 2 * 1024 * 1024;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_LABEL = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

// ---- Pure helpers (tested under node) ----

const CLASS_SCHEMA = {
  type: 'array',
  maxItems: MAX_CLASSES,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['day', 'start', 'end'],
    properties: {
      day: { enum: DAYS },
      start: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
      end: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
    },
  },
};

export const SCREENSHOT_PROMPT = [
  'The attached image is a screenshot or photo of one student\'s weekly class timetable.',
  'List every weekly class session it shows: the weekday, start time and end time.',
  'Reply with only a JSON array that matches this JSON Schema exactly:',
  JSON.stringify(CLASS_SCHEMA),
  'Use 24-hour HH:MM times and the day codes mon, tue, wed, thu, fri, sat, sun.',
  'One object per session; a class that meets on two days is two objects.',
  'Include no class names, rooms, teachers or any other fields. If you find no classes, reply [].',
  'Example: [{"day":"mon","start":"09:00","end":"10:30"}]',
].join('\n');

/** A sample.json answer -> cleanClasses result. Accepts an array or {classes: [...]}. */
export function readImageAnswer(data) {
  const rows = Array.isArray(data) ? data : (data && typeof data === 'object' && Array.isArray(data.classes) ? data.classes : null);
  if (!rows) return { classes: [], dropped: 0 };
  return cleanClasses(rows);
}

/** Notes to show above the review table (or instead of it). */
export function importNotes({ dropped = 0, capped = 0, tooBig = false } = {}) {
  if (tooBig) return ['That file is too big (max 2 MB).'];
  const out = [];
  if (dropped > 0) out.push(`${dropped} ${dropped === 1 ? 'row' : 'rows'} couldn’t be read`);
  if (capped > 0) out.push(`Only the first ${MAX_CLASSES} classes were kept.`);
  return out;
}

/** Review rows -> { classes, problems }. Strict: every row must be complete (nothing is guessed). */
export function reviewToClasses(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return { classes: [], problems: ['Add at least one class, or Cancel and use Remove schedule.'] };
  const problems = [];
  list.forEach((r, i) => {
    const n = `Row ${i + 1}`;
    if (!DAYS.includes(r?.day)) problems.push(`${n}: pick a day.`);
    else if (!TIME_RE.test(r?.start || '') || !TIME_RE.test(r?.end || '')) problems.push(`${n}: add a start and end time.`);
    else if (r.end <= r.start) problems.push(`${n}: the end must be after the start.`);
  });
  if (problems.length) return { classes: [], problems };
  const { classes, capped } = cleanClasses(list.map((r) => ({ day: r.day, start: r.start, end: r.end })));
  if (capped) return { classes: [], problems: [`Keep it to ${MAX_CLASSES} classes.`] };
  return { classes, problems: [] };
}

const HIDE_CODES = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed', 'images_unavailable'];

/** A sample error code -> what the card does: hide the screenshot option, toast, or an inline note. */
export function sampleErrorAction(code) {
  if (code === 'cancelled') return { hide: false, toast: null, inline: null };
  if (HIDE_CODES.includes(code)) {
    return { hide: true, toast: 'Reading screenshots isn’t available here. Import a calendar file or add classes by hand.', inline: null };
  }
  if (code === 'rate_limited') return { hide: false, toast: 'Claude is busy for you right now. Try again in a little while.', inline: null };
  if (code === 'session_expired') return { hide: false, toast: null, inline: 'Sign in to Claude again, then try once more.' };
  if (code === 'image_rejected') return { hide: false, toast: null, inline: 'That image couldn’t be used. Try a JPEG or PNG screenshot.' };
  if (code === 'invalid_json' || code === 'refused' || code === 'empty_completion') {
    return { hide: false, toast: null, inline: 'Couldn’t find classes in that image. Try a clearer screenshot, or add classes by hand.' };
  }
  return { hide: false, toast: null, inline: 'Couldn’t reach Claude just now. Try again.' };
}

// ---- Card ----

// review: null, or { rows: [{id, day, start, end}], source, notes: [] } (unsaved until Save).
const ui = { review: null, seq: 0, busy: null, note: null, confirmRemove: false };
const caps = new WeakMap(); // sample -> 'pending' | ImageLimits | null
const hidden = new WeakSet(); // samples whose screenshot option is hidden for this view

const row = (c) => ({ id: ++ui.seq, day: c?.day || 'mon', start: c?.start || '', end: c?.end || '' });
function openReview(classes, source, notes) {
  ui.review = { rows: classes.map(row), source, notes: notes || [] };
  ui.note = null; ui.confirmRemove = false;
}

function imageLimits(sample, rerender) {
  if (!sample || typeof sample.json !== 'function' || hidden.has(sample)) return null;
  if (!caps.has(sample)) {
    caps.set(sample, 'pending');
    Promise.resolve()
      .then(() => (typeof sample.limits === 'function' ? sample.limits() : null))
      .catch(() => null)
      .then((l) => { caps.set(sample, l?.images ? l.images : null); if (l?.images) rerender(); });
  }
  const v = caps.get(sample);
  return v && v !== 'pending' ? v : null;
}

function readFileText(file) {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

async function importIcs(file, rerender) {
  if (!file) return;
  if (file.size > MAX_ICS_BYTES) { ui.note = importNotes({ tooBig: true })[0]; rerender(); return; }
  ui.busy = 'reading'; ui.note = null; rerender();
  let result;
  try { result = parseIcs(await readFileText(file)); } catch { result = { classes: [], dropped: 0 }; }
  ui.busy = null;
  if (result.tooBig) ui.note = importNotes(result)[0];
  else if (!result.classes.length) ui.note = 'No weekly classes found in that file. Try another export, or add classes by hand.';
  else openReview(result.classes, 'ics', importNotes(result));
  rerender();
}

async function importImage(file, sample, limits, rerender) {
  if (!file) return;
  if (limits?.maxInputBytes && file.size > limits.maxInputBytes) {
    ui.note = 'That image is too big. Try a smaller screenshot.'; rerender(); return;
  }
  ui.busy = 'image'; ui.note = null; rerender();
  try {
    const data = await sample.json(SCREENSHOT_PROMPT, { images: [file] });
    const result = readImageAnswer(data);
    if (!result.classes.length) {
      ui.note = result.dropped
        ? `${importNotes(result)[0]}, and no classes were found. Try a clearer screenshot, or add classes by hand.`
        : 'Couldn’t find classes in that image. Try a clearer screenshot, or add classes by hand.';
    } else openReview(result.classes, 'image', importNotes(result));
  } catch (e) {
    const act = sampleErrorAction(e?.code);
    if (act.hide) hidden.add(sample);
    if (act.toast) toast(act.toast);
    if (act.inline) ui.note = act.inline;
  } finally {
    ui.busy = null;
    rerender();
  }
}

function reviewTable(store, ctx, rerender) {
  const r = ui.review;
  const errBox = el('div', {});
  const list = el('div', { class: 'class-rows' });
  if (!r.rows.length) list.append(el('p', { class: 'muted small' }, 'No classes yet. Add a row for each class.'));
  r.rows.forEach((x, i) => {
    const n = i + 1;
    const bind = (node, key) => {
      node.value = x[key];
      const on = () => { x[key] = node.value; };
      node.addEventListener('input', on);
      node.addEventListener('change', on);
      return node;
    };
    const day = bind(el('select', { 'aria-label': `Class ${n} day` }, DAYS.map((d) => el('option', { value: d }, DAY_LABEL[d]))), 'day');
    const start = bind(el('input', { type: 'time', 'aria-label': `Class ${n} start` }), 'start');
    const end = bind(el('input', { type: 'time', 'aria-label': `Class ${n} end` }), 'end');
    const remove = el('button', { type: 'button', class: 'linkish', 'aria-label': `Remove class ${n}` }, 'Remove');
    remove.addEventListener('click', () => { r.rows = r.rows.filter((y) => y.id !== x.id); rerender(); });
    list.append(el('div', { class: 'class-row' }, day, start, end, remove));
  });
  const add = el('button', { type: 'button', disabled: r.rows.length >= MAX_CLASSES }, 'Add row');
  add.addEventListener('click', () => { r.rows.push(row(null)); rerender(); });
  const saving = ui.busy === 'saving';
  const save = el('button', { type: 'submit', class: 'primary', disabled: saving }, saving ? 'Saving…' : 'Save');
  const cancel = el('button', { type: 'button', disabled: saving }, 'Cancel');
  cancel.addEventListener('click', () => { ui.review = null; rerender(); });

  const form = el('form', { class: 'schedule-review' },
    r.notes.map((t) => el('p', { class: 'banner warn small', role: 'status' }, t)),
    el('p', { class: 'muted small' }, 'Check each class, then Save. Times are 24-hour, your local time.'),
    el('div', { class: 'class-head muted small', 'aria-hidden': 'true' }, el('span', {}, 'Day'), el('span', {}, 'Start'), el('span', {}, 'End'), el('span', {})),
    list, el('div', {}, add), errBox, el('div', { class: 'row' }, save, cancel));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    clear(errBox);
    const { classes, problems } = reviewToClasses(r.rows);
    if (problems.length) { errBox.append(el('ul', { class: 'plain', role: 'alert' }, problems.map((p) => el('li', { class: 'inline-error' }, p)))); return; }
    ui.busy = 'saving'; save.disabled = true;
    Promise.resolve()
      .then(() => store.setSchedule({ classes, source: r.source }))
      .then(() => { ui.review = null; toast('Your class schedule is saved.'); })
      .catch((e) => ctx.reportError(e))
      .finally(() => { ui.busy = null; rerender(); });
  });
  return form;
}

export function scheduleCard(state, store, ctx, uid, rerender) {
  const saved = uid ? state?.schedules?.[uid] : null;
  const savedClasses = Array.isArray(saved?.classes) ? saved.classes : [];
  if (!savedClasses.length) ui.confirmRemove = false; // removed elsewhere: don't leave a stale confirm
  const card = el('div', { class: 'card schedule-card' }, el('h3', {}, 'My class schedule'));
  const summary = scheduleSummary(savedClasses);
  card.append(el('p', {}, summary || 'No class schedule yet. Add one so your free days follow your timetable.'));

  if (ui.review) {
    card.append(reviewTable(store, ctx, rerender));
    return card;
  }

  const busy = !!ui.busy;
  const limits = imageLimits(ctx.sample, rerender);
  const icsInput = el('input', { type: 'file', accept: '.ics,text/calendar', hidden: true, 'aria-label': 'Calendar file' });
  icsInput.addEventListener('change', () => { const f = icsInput.files?.[0]; icsInput.value = ''; importIcs(f, rerender); });
  const icsBtn = el('button', { type: 'button', disabled: busy }, ui.busy === 'reading' ? 'Reading…' : 'Import calendar file');
  icsBtn.addEventListener('click', () => icsInput.click());

  let imgInput = null; let imgBtn = null;
  if (limits) {
    imgInput = el('input', { type: 'file', accept: (limits.mediaTypes || []).join(',') || 'image/*', hidden: true, 'aria-label': 'Timetable screenshot' });
    imgInput.addEventListener('change', () => { const f = imgInput.files?.[0]; imgInput.value = ''; importImage(f, ctx.sample, limits, rerender); });
    imgBtn = el('button', { type: 'button', disabled: busy }, ui.busy === 'image' ? 'Reading the screenshot…' : 'Read a screenshot');
    imgBtn.addEventListener('click', () => imgInput.click());
  }
  const handBtn = el('button', { type: 'button', disabled: busy }, 'Add classes by hand');
  handBtn.addEventListener('click', () => { openReview([], 'manual', []); ui.review.rows.push(row(null)); rerender(); });

  card.append(el('div', { class: 'row' }, icsBtn, imgBtn, handBtn), icsInput, imgInput);
  if (ui.note) card.append(inlineError(ui.note));
  card.append(el('p', { class: 'muted small' }, limits ? PDF_NOTE : NO_SCREENSHOT_NOTE));

  if (savedClasses.length) {
    const edit = el('button', { type: 'button', disabled: busy }, 'Edit');
    edit.addEventListener('click', () => {
      openReview(savedClasses, ['ics', 'image', 'manual'].includes(saved.source) ? saved.source : 'manual', []);
      rerender();
    });
    const actions = el('div', { class: 'row' }, edit);
    if (!ui.confirmRemove) {
      actions.append(el('button', { type: 'button', class: 'danger', disabled: busy, onclick: () => { ui.confirmRemove = true; rerender(); } }, 'Remove schedule'));
    }
    card.append(actions);
    if (ui.confirmRemove) {
      card.append(el('div', { class: 'confirm-inline' },
        el('p', {}, 'Remove your class schedule? Your free days go back to the planner’s defaults.'),
        el('div', { class: 'row' },
          el('button', {
            type: 'button', class: 'danger', disabled: ui.busy === 'removing',
            onclick: () => {
              ui.busy = 'removing';
              Promise.resolve()
                .then(() => store.removeSchedule())
                .then(() => toast('Class schedule removed.'))
                .catch((e) => ctx.reportError(e))
                .finally(() => { ui.busy = null; ui.confirmRemove = false; rerender(); });
              rerender();
            },
          }, 'Remove'),
          el('button', { type: 'button', onclick: () => { ui.confirmRemove = false; rerender(); } }, 'Cancel'))));
    }
  }
  card.append(el('p', { class: 'muted small' }, 'Only class days and times are saved, never class names, rooms or teachers.'));
  return card;
}
