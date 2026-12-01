# Class Schedules + Any-City Ideas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each member can import a weekly class timetable (.ics, screenshot, or by hand) that sets their default free days, and anyone can suggest a trip to any typed-in city.

**Architecture:** Two new pure modules: `src/schedule.js` (validation, .ics parsing, free-day rule) and additions to `src/places.js` (custom per-trip places, city-estimate prompt). The store gains `schedules/{self}` docs and a per-trip `place`. The UI adds a schedule card on Group and a type-to-search Where box on Ideas and in the alternative form. All views resolve a trip's place through one helper. The bundle and HANDOFF are updated, and both artifacts are republished with `sample: {images: true}`.

**Tech Stack:** Vanilla JS ES modules, `node --test`, Artifact runtime (db, user, sample incl. images; see `docs/contract/`).

**Spec:** `docs/specs/2026-12-01-class-schedule-import-design.md` (builds on the 2026-11-30 and 2026-11-19 designs).

## Global Constraints

- Everything from `docs/specs/2026-11-30-shareable-planner-design.md` still holds: suggests, never decides; text via textContent only; links http(s) only; class names only from allow-lists; phone-first 375px; no new dependencies; Sydney must keep working.
- Schedules store only `{day, start, end}`, never class names, rooms or teachers. `day` ∈ `mon tue wed thu fri sat sun`, times `HH:MM` 24h, `end > start`, ≤ 40 classes. `source` ∈ `ics image manual`.
- Nothing from a screenshot or .ics is saved until the person taps Save on the review table.
- Hand-marked calendar days always beat the timetable.
- Custom place: `destId: 'custom'` plus `place {name ≤ 80, region ≤ 80, searchName ≤ 120, iata? ^[A-Z]{3}$, ground? train|bus|car, travelMins? 1–2000, minNights? 0–30, bands?}`. If `bands` is present it is the full three-tier shape, validated like destinations.
- The no-estimate budget text is exactly `No estimate yet — see the booking links`.
- The custom option label is exactly `Use "<typed text>"`.
- .ics input cap 2 MB. Screenshot images only (no PDF); the PDF note says to take a screenshot.

## Review Focus

1. **Messy .ics files** (folded lines, TZID times, all-day events, 300 events, junk text): parse to ≤ 40 weekly classes without throwing; all-day and over-12-hour events are skipped. Test in Task 1.
2. **A schedule that conflicts with hand-marked days**: the override wins. Test in Task 1.
3. **Planners with no teaching periods** (new copies): classes apply between start and end except breaks, holidays and exams. Test in Task 1.
4. **A custom place with no bands**: the budget shows the no-estimate text, the finder ignores it, links build from searchName, and nothing throws. Tests in Task 2.
5. **Claude's image or city answers that are malformed or hostile**: validated, failures counted, nothing saved without review. Tests in Tasks 2 and 3.

---

### Task 1: Schedule model, .ics parser, free-day rule

**Files:** Create `src/schedule.js`, `tests/schedule.test.mjs`. Modify `src/store.js` (DB_RULES, COLLECTIONS incl. `schedules`, `setSchedule`, `removeSchedule`, `freeCountByDate` uses schedules), `tests/store.test.mjs`.

**Interfaces (produces):**
- `DAYS = ['mon','tue','wed','thu','fri','sat','sun']`
- `validateSchedule(s) -> {ok, errors}`
- `cleanClasses(rows) -> {classes, dropped}`: validates, dedupes and sorts; invalid rows are dropped and counted.
- `parseIcs(text) -> {classes, dropped}`: weekly patterns from VEVENTs. It never throws, and input over 2 MB returns `{classes: [], dropped: 0, tooBig: true}`.
- `scheduleSummary(classes) -> string`: e.g. `'Classes Mon, Tue, Thu · Fri free'`, mentioning free weekdays Mon–Fri only. Returns `''` when empty.
- `freeByDefault(date, periods, schedule) -> boolean`: breaks and holidays are free; exams, study and busy are busy. On a teaching day (inside a `teaching` period, or, if no teaching periods exist, any day not in break/holiday/exams/study/busy), a weekday is busy if the schedule has a class on that weekday, else free. Weekends follow the existing rule. Without a schedule, the result equals `isFreeByDefault`.
- store: `setSchedule({classes, source})` writes only `schedules/<self>` (validated, `updatedAt`); `removeSchedule()` deletes it.
- DB_RULES: `{path:'schedules',read:'view',write:'owner'},{path:'schedules/{self}',read:'view',write:'interact'}`.
- `freeCountByDate` uses `freeByDefault(date, periods, state.schedules?.[uid])` per member. Overrides still win.

- [ ] **Step 1: Failing tests:**
  - A folded-line .ics with `RRULE:FREQ=WEEKLY;BYDAY=MO,WE` 10:00–12:00 gives mon and wed 10:00–12:00.
  - `DTSTART;TZID=Australia/Sydney:20270215T140000` gives mon 14:00 (wall clock).
  - An all-day `VALUE=DATE` event is skipped; a 13-hour event is skipped.
  - 300 events are capped at 40 classes.
  - Garbage text gives `{classes: []}` with no throw.
  - `freeByDefault('2027-03-05' /*Fri*/, UNSW_2027, {classes: [{day: 'mon', …}]})` is true; Mon 2027-03-01 is false.
  - Break days stay free with classes.
  - With no teaching periods, a Fri inside `{start, end}` with no class is free.
  - An override 'busy' on a class-free Friday counts busy in `freeCountByDate`.
  - The schedule rejects `end <= start`, a bad day, and 41 classes.
  - `setSchedule` writes only `schedules/<self>`; DB_RULES include schedules.
- [ ] **Step 2–4:** FAIL → implement → PASS (`npm test`).
- [ ] **Step 5:** Commit `feat: class schedules and timetable-aware free days`.

### Task 2: Custom per-trip places (model + budget + links)

**Files:** Modify `src/places.js`, `src/store.js` (addTrip/updateTrip/suggestAlt accept `place`), `src/ui/trip-logic.js`, `src/links.js` (no change expected — verify), tests.

**Interfaces (produces):**
- places: `validateCustomPlace(p) -> {ok, errors}`; `resolveTripPlace(trip, placeById) -> Destination|null` (returns `trip.place` when `destId === 'custom'` and valid, else `placeById(destId)`); `buildCityPrompt(name, config) -> string` (asks for one JSON object for that city, travel time from home, prices in the planner currency); `fromCityAnswer(obj, name, currency) -> place|null` (returns a full place when bands are valid, otherwise a name-only place `{name, region, searchName}` or null).
- store: `addTrip({destId: 'custom', place, …})` validates `place`; `updateTrip` allows `place`; `suggestAlt(tripId, {destId: 'custom', place, …})` stores `place` on the alt; `useAlt` copies `place`.
- trip-logic: `budgetSummary` with a destination that has no `bands` returns `{rows: [], total: 'No estimate yet — see the booking links', noEstimate: true}`; `sortIdeas` and `groupTrips` take `resolve(trip)` (defaulting to the existing byId behaviour); `altProposal` handles a custom alt place name; `placesInUse` ignores custom.

- [ ] **Step 1: Failing tests:**
  - A custom place without bands validates.
  - Custom place `{name: 'x'.repeat(81)}` fails.
  - `resolveTripPlace` returns the custom place.
  - `fromCityAnswer` with valid bands gives a full place; with junk it gives the name-only place; with a hostile 5,000-char name it gives null.
  - `budgetSummary` with no bands gives the exact no-estimate text.
  - `buildLinks` with a name-only custom place gives stays and activities links and no flights.
  - The store rejects `destId: 'custom'` without a place.
  - `useAlt` copies a custom place.
  - `sortIdeas` includes custom trips.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat: trips to any typed-in city`.

### Task 3: "My class schedule" card (Group)

**Files:** Create `src/ui/schedule-card.js`; modify `src/ui/group.js`, `src/ui/styles.css`, `src/dev/stubs.js` (stub sample with an `images` limit + a canned answer).

Behaviour:
- **Card contents:** the summary, then three buttons: **Import calendar file** (`<input type=file accept=".ics,text/calendar">`, read as text, run through `parseIcs`), **Read a screenshot** (image input, shown only when `await sample.limits()` reports images; call `sample.json(prompt, {images: [blob]})` with a strict JSON schema, then `cleanClasses`), and **Add classes by hand** (empty table).
- **Review table:** rows with day select, start and end time inputs and Remove, plus Add row. It shows "N rows couldn't be read" when rows were dropped, and Save (`setSchedule`) / Cancel. Saved schedules show **Edit** and **Remove schedule** (with confirm).
- **Notes:** the PDF note reads "PDF? Take a screenshot of it and use Read a screenshot." Errors use inline messages; `rate_limited` and `not_granted` from sample hide the screenshot option or show a toast.
- **Rules:** nothing writes until Save; text via el().
- [ ] **Step 1:** Implement; unit-test any new pure helpers.
- [ ] **Step 2: Browser verify** with stubs (serve via a background job, stop with TaskStop only):
  - An .ics fixture import goes to review, then Save, and the Calendar free days change.
  - The screenshot path with the stub sample works.
  - Manual rows work.
  - Remove with confirm works.
  - No console errors; fits 375px.
- [ ] **Step 3:** Commit `feat: import class schedules (calendar file, screenshot, by hand)`.

### Task 4: Type-any-city Where box

**Files:** Create `src/ui/place-picker.js`; modify `src/ui/ideas.js`, `src/ui/trip-alts.js`, `src/ui/trip.js`, `src/ui/calendar.js`, `src/ui/group-places.js` (owner "Add to places" on custom trips lives on the trip page), styles.

Behaviour:
- **Picker:** `placePicker({places, value, onChange, config, sample})` is a text input with a filtered list of matching places (keyboard and tap). When nothing matches exactly, it adds `Use "<typed>"`.
- **Picking a typed city:** if `sample` is available, call `sample.json(buildCityPrompt(name, config))` → `fromCityAnswer` and show a preview (airport, travel time, a rough budget range, or "no estimate"). The trip is created only on the existing Suggest tap.
- **Where it appears:** Ideas' Suggest form and the alternative form use the picker.
- **Rendering:** the trip page, calendar bars, Trips list and Ideas list resolve with `resolveTripPlace`.
- **Owner extra:** on a custom trip with full bands, the owner sees **Add to places**, which calls `addDestination` (with confirm) and then updates the trip to the new destId via `updateTrip({destId, place: null})` on the same tap.
- [ ] **Step 1:** Implement; unit-test the picker's pure filter/match helper.
- [ ] **Step 2: Browser verify** with stubs:
  - Typing "Lisbon" offers `Use "Lisbon"`; the preview comes from the stub sample; the trip is created and appears on the calendar and Trips list.
  - Without sample, the name-only budget text shows.
  - An alternative to a custom city works; Use this switches the trip.
  - Add to places works for the owner.
  - No console errors; fits 375px.
- [ ] **Step 3:** Commit `feat: suggest a trip to any city`.

### Task 5: Bundle, hand-off, republish (controller)

- [ ] **Step 1 (implementer):** update `HANDOFF.md` capabilities (`sample: {images: true}`, the new schedules rules from DB_RULES); `npm test`; `node scripts/bundle.mjs`; bundle tests pass. Commit `chore: hand-off capabilities for schedules`.
- [ ] **Step 2 (controller):** read the bundle delta, then republish Sydney and the test copy with the full capability set (db rules incl. schedules, `user` profile scope, `sample: {images: true}`). Check at `interact` that another person's `schedules/<uid>` is refused and your own is allowed (remove the test doc).
- [ ] **Step 3:** final whole-branch review, one fix wave if needed.
