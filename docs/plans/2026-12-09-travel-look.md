# Travel look, calendar, map and photos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Side Trips the boarding-pass look, a calendar led by "my free days", a drawn map of destinations on Find, and a generic photo for every place.

**Architecture:** Plain ES modules in `src/`, bundled by `scripts/bundle.mjs` into one offline HTML file. New pure modules (`src/map.js`, `src/photos.js`, `src/world.js`) hold maths and data and are unit-tested under `node --test`; UI files in `src/ui/` render with `el()` plus two new trusted helpers for SVG and built-in images. Coordinates are optional `lat`/`lng` on places and home.

**Tech Stack:** Vanilla JS (ES modules), CSS custom properties, inline SVG, `node:test`. No new runtime dependencies.

**Spec:** `docs/specs/2026-12-09-travel-look-design.md` (mockups in `docs/specs/mockups/`).

## Global Constraints

- One file, offline: nothing loads from other hosts at run time except Google Fonts. No npm packages in `src/`.
- `el()` must keep refusing `data:` URLs from attrs. Built-in images and SVG go through new helpers that accept only trusted constants (Task 4, Task 6).
- Colours: ground `#f4f7fb`, surface `#ffffff`, ink `#0f1b2d`, muted `#5b6b80`, line `#d6e0ee`, accent `#1a73e8`, free green `#0f7b6c`, holiday gold `#f2b705`.
- Fonts: Space Grotesk (headings and body), IBM Plex Mono (times, prices, codes, dates, counts). Bricolage Grotesque and Inter are removed.
- Layout stays one phone-width column (`.wrap` max 40rem) on all widths.
- Both dark-mode paths keep working: `prefers-color-scheme: dark` without `data-theme="light"`, and `data-theme="dark"`.
- Size budget: world outline module ≤ 150 KB, each photo ≤ 24 KB as WebP (about 640×400), whole bundle < 800 KB (raise the limit in `tests/bundle.test.mjs` from 400 KB in Task 4).
- Coordinates: `lat` in [-90, 90], `lng` in [-180, 180], both finite numbers, both or neither. Bad coordinates drop the coordinates, never the place.
- Map positions only for new planners and the built-in Sydney list; no back-fill. Changing the home city clears `homeLat`/`homeLng`.
- Downloads (Natural Earth outline, photos) need the user's OK in chat first: name file, source and size.
- Run all tests with `node --test`; build with `node scripts/bundle.mjs`.

## Review Focus

1. Destinations across the antimeridian (home Auckland, pin in Tahiti or Hawaii): the map should show the short way round, not stretch across the whole world. Test in Task 5.
2. Only home, a single pin, or all pins at one spot: the map shows a sensible regional zoom instead of dividing by zero. Test in Task 5.
3. Claude returns `lat`/`lng` as strings, swapped, or out of range: the place still saves, just without a pin. Test in Task 3.
4. A free stretch crossing a week or month boundary: the pill ends at the week edge, but the stretches list counts it as one stretch (Mar 27 – Apr 2). Test in Task 2.
5. The viewer is the only member: no "0" counts on days, and stretches read "just you" instead of "0 friends free". Test in Task 2.

---

### Task 1: Boarding-pass tokens, fonts and header

**Files:**
- Modify: `src/ui/styles.css` (tokens at top, dark blocks, header, cards, buttons, tab bar)
- Modify: `index.html` (Google Fonts link)
- Modify: `src/config.js` (`subtitleFor`)
- Test: `tests/styles.test.mjs`, `tests/config.test.mjs`

**Interfaces:**
- Produces: CSS tokens `--accent`, `--free`, `--free-fg`, `--holiday`, `--font-display`, `--font-body`, `--font-data`; utility class `.data` (mono caps for ticket data); `.ticket` card with `.ticket-data` row under a dashed perforation. Later tasks use these class names.
- Produces: `subtitleFor(config, start, end) -> string`, now `'SYD · JAN–MAY 2027'` (airport code if set, else city; caps).

- [ ] **Step 1: Write failing tests**

```js
test('boarding-pass tokens', () => {
  assert.match(css, /--accent:\s*#1a73e8/);
  assert.match(css, /--free:\s*#0f7b6c/);
  assert.match(css, /--font-data:[^;]*IBM Plex Mono/);
  assert.doesNotMatch(css + html, /Bricolage|family=Inter/);
});
test('dark mode set by both paths', () => {
  assert.match(css, /prefers-color-scheme:\s*dark[\s\S]*:root:not\(\[data-theme="light"\]\)[\s\S]*--accent:/);
  assert.match(css, /:root\[data-theme="dark"\][\s\S]*--accent:/);
});
// config.test.mjs
test('subtitle uses the airport code in caps', () => {
  assert.equal(subtitleFor({ homeCity: 'Sydney', homeAirport: 'SYD' }, '2027-01-05', '2027-05-30'), 'SYD · JAN–MAY 2027');
  assert.equal(subtitleFor({ homeCity: 'Lisbon', homeAirport: null }, '2027-01-05', '2027-01-30'), 'LISBON · JAN 2027');
});
```
(`html` = `readFileSync('index.html')` in styles.test.mjs. Update existing subtitle tests to the new form.)

- [ ] **Step 2: Run `node --test tests/styles.test.mjs tests/config.test.mjs`.** Expected: the new tests FAIL.
- [ ] **Step 3: Restyle.** Replace the tokens and dark blocks with the Global Constraints values (dark: deep navy ground, lighter blue accent, keep `--free` readable). Header becomes a blue band (`--accent` ground, white text, subtitle in `--font-data`). Cards get the ticket look; primary buttons and active tab use `--accent`. Swap the fonts link to `Space+Grotesk:wght@500;700&family=IBM+Plex+Mono:wght@500`. Keep the existing `.research-choice` rule the current test pins.
- [ ] **Step 4: Run `node --test`.** Expected: all PASS.
- [ ] **Step 5: Check it in the browser:** `node scripts/bundle.mjs`, open `dist/side-trips.html` in the preview with dev stubs (as the repo's dev flow does), screenshot light and dark.
- [ ] **Step 6: Commit** `feat: boarding-pass look`.

### Task 2: Calendar logic: free stretches and friends-free count

**Files:**
- Modify: `src/ui/calendar.js` (new exported pure functions)
- Test: `tests/calendar.test.mjs`

**Interfaces:**
- Produces: `freeRuns(dates: string[], isFree: (d) => boolean) -> Array<{ start, end, days }>`: runs of consecutive free dates in list order (list is consecutive ISO dates, so runs cross weeks and months).
- Produces: `pillEnds(week: Array<string|null>, isFree) -> Array<{ s: boolean, e: boolean } | null>`: per cell, null when not free; `s`/`e` true at the start/end of a run *or* at a week edge.
- Produces: `stretchFriendsText(minFree: number, friendCount: number) -> string`: `'just you'` when `friendCount === 0`, `'no friends free the whole time'` when `minFree === 0`, `'1 friend free the whole time'`, `'3 friends free the whole time'`.

- [ ] **Step 1: Write failing tests**

```js
const days = daysIn('2027-03-25', '2027-04-03');
const free = (d) => ['2027-03-27','2027-03-28','2027-03-29','2027-03-30','2027-03-31','2027-04-01','2027-04-02'].includes(d);
test('freeRuns joins across week and month edges', () => {
  assert.deepEqual(freeRuns(days, free), [{ start: '2027-03-27', end: '2027-04-02', days: 7 }]);
});
test('pillEnds breaks at week edges', () => {
  const wk = ['2027-03-22','2027-03-23','2027-03-24','2027-03-25','2027-03-26','2027-03-27','2027-03-28'];
  const ends = pillEnds(wk, free);
  assert.equal(ends[4], null);
  assert.deepEqual(ends[5], { s: true, e: false });
  assert.deepEqual(ends[6], { s: false, e: true });
});
test('stretch text with no friends', () => {
  assert.equal(stretchFriendsText(0, 0), 'just you');
  assert.equal(stretchFriendsText(0, 4), 'no friends free the whole time');
  assert.equal(stretchFriendsText(1, 4), '1 friend free the whole time');
});
```

- [ ] **Step 2: Run `node --test tests/calendar.test.mjs`.** Expected: FAIL (not exported).
- [ ] **Step 3: Implement the three functions in `src/ui/calendar.js`.**
- [ ] **Step 4: Run `node --test tests/calendar.test.mjs`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: calendar free-stretch logic`.

### Task 3: Calendar view

**Files:**
- Modify: `src/ui/calendar.js` (`render`), `src/ui/styles.css` (calendar rules)

**Interfaces:**
- Consumes: Task 2 functions; Task 1 tokens.

Rules (from spec):
- Friends count = `freeCountByDate(state, periods, memberIds.filter((id) => id !== uid))`; friendCount = that list's length. If friendCount is 0, show no count on days.
- With `canMark`: my free day → `.day.free` (+ `.s`/`.e` from `pillEnds`), my busy day → `.day.busy` (hatched, struck date). Count shows on free days in "Mark my days", on every day in "Pick trip dates".
- Without `canMark`: no free/busy classes; count shows on every day; no stretches list.
- Holiday: `.day.hol` gold corner dot. Period kinds no longer colour days; each month gets one `.periods` line: names and ranges joined with ` · `. Big-window shortcut card stays.
- Below the grid: "Your free stretches", runs from `freeRuns(daysIn(start, end), amFree)` with `days >= 2`, each: length, `rangeText`, `stretchFriendsText(min friends over the run, friendCount)`, and a **Plan a trip** button → `#find?start=…&end=…`.
- Keep modes, trip bars, My/All toggle, selection panel. Update each day's `aria-label` to say "you’re free/busy" first, then friends.
- Legend: You're free, You're busy, Holiday, Trip.

- [ ] **Step 1: Implement the render changes and calendar CSS.**
- [ ] **Step 2: Run `node --test`.** Expected: PASS.
- [ ] **Step 3: Check in the browser:** bundle, open with dev stubs, screenshot both modes and the view-only state, and one month where a stretch crosses a week edge.
- [ ] **Step 4: Commit** `feat: calendar led by my free days`.

### Task 4: Coordinates on places, home and setup

**Files:**
- Modify: `src/places.js` (`validateDestination`, `validateCustomPlace`, `CUSTOM_KEYS`, `fromSuggestion`, `PLACES_SCHEMA_TEXT`, `CITY_SCHEMA_TEXT`; new `cleanCoords`, `buildHomePrompt`)
- Modify: `src/destinations.js` (coords for every built-in place)
- Modify: `src/store.js` (`DEST_KEYS`, `SETTINGS_KEYS` add `homeLat`, `homeLng`; `completeSetup` accepts them)
- Modify: `src/config.js` (`plannerConfig` adds `home`)
- Modify: `src/ui/setup.js` (`finish` looks up home coords), `src/ui/group.js` (clear on home change)
- Test: `tests/places.test.mjs`, `tests/custom-place.test.mjs`, `tests/destinations.test.mjs`, `tests/config.test.mjs`, `tests/store.test.mjs`, `tests/setup.test.mjs`

**Interfaces:**
- Produces: `cleanCoords(obj) -> { lat: number, lng: number } | null`: accepts finite numbers in range; numeric strings and out-of-range or one-sided values → null.
- Produces: places may carry `lat`, `lng` (numbers). `validateDestination`/`validateCustomPlace` reject a place whose `lat`/`lng` are present but invalid; `fromSuggestion`/`fromCityAnswer` run `cleanCoords` first and keep the place without coords when invalid.
- Produces: `plannerConfig(doc).home -> { lat, lng } | null` (from `homeLat`/`homeLng`; Sydney legacy/built-in default `{ lat: -33.87, lng: 151.21 }` when unset).
- Produces: `buildHomePrompt(city, airport) -> string` asking for ONE JSON object `{"lat": number, "lng": number}`; `lookUpHome(city, airport, sample, timeoutMs = 20000) -> Promise<{lat,lng}|null>` in `src/ui/place-picker.js` beside `lookUpCity`, using `withTimeout`.

- [ ] **Step 1: Write failing tests**

```js
test('suggestion keeps the place when coords are bad', () => {
  const ok = fromSuggestion({ ...SAMPLE, lat: '-33.7', lng: 150.3 }, 'AUD');
  assert.ok(ok); assert.equal(ok.lat, undefined);
  assert.equal(fromSuggestion({ ...SAMPLE, lat: -33.7, lng: 150.3 }, 'AUD').lat, -33.7);
  assert.equal(fromSuggestion({ ...SAMPLE, lat: 151, lng: -33 }, 'AUD').lat, undefined); // swapped → lat out of range
});
test('validateDestination refuses one-sided coords', () => {
  assert.equal(validateDestination({ ...VALID_DEST, lat: 10 }).ok, false);
});
test('every built-in place has coords', () => {
  for (const d of DESTINATIONS) assert.ok(cleanCoords(d), d.id);
});
test('plannerConfig home', () => {
  assert.deepEqual(plannerConfig({ setupDone: true, homeCity: 'Lisbon', homeLat: 38.72, homeLng: -9.14 }).home, { lat: 38.72, lng: -9.14 });
  assert.equal(plannerConfig({ setupDone: true, homeCity: 'Lisbon' }).home, null);
});
test('planner settings clear home coords only when the city changes', () => {
  const saved = { ...SAVED_SETTINGS, homeCity: 'Lisbon', homeLat: 38.72, homeLng: -9.14 };
  const moved = settingsChanges({ ...FORM_FROM(saved), homeCity: 'Porto' }, saved).patch;
  assert.equal(moved.homeLat, null); assert.equal(moved.homeLng, null);
  const same = settingsChanges({ ...FORM_FROM(saved), plannerName: 'Trips' }, saved).patch;
  assert.ok(!('homeLat' in same));
});
```
(`SAMPLE`/`VALID_DEST`/`SAVED_SETTINGS`/`FORM_FROM` stand for the fixtures those test files already use or a small local helper building a form from saved settings. `settingsChanges` is in `src/ui/group.js`. `cleanSettingsPatch` and `plannerConfig` must treat `null` as unset.)

- [ ] **Step 2: Run `node --test`.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Add coords to the two schema texts as `"lat": decimal degrees, "lng": decimal degrees`. Put built-in coords in a `COORDS` map keyed by id in `destinations.js` that `dest()` attaches. In `setup.js` `finish`, call `lookUpHome` (when `ctx.sample`) before `completeSetup` and pass `homeLat`/`homeLng` when it resolves; setup still finishes with null.
- [ ] **Step 4: Run `node --test`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: optional coordinates for places and home`.

### Task 5: Map maths and world outline

**Files:**
- Create: `scripts/build-outline.mjs` (Natural Earth GeoJSON → `src/world.js`)
- Create: `src/world.js` (generated; `export const LAND = [...]` rings as flat arrays of lng/lat × 100, rounded integers)
- Create: `src/map.js`
- Test: `tests/map.test.mjs`

**Interfaces:**
- Produces: `project(lng, lat) -> [x, y]` Web Mercator in unit space (x 0–1, y 0–1, lat clamped to ±85).
- Produces: `unwrap(lng, refLng) -> number`: shifts `lng` by ±360 so it sits within 180° of `refLng`.
- Produces: `fitView(points: Array<{lat,lng}>, width, height, pad = 32, refLng = points[0].lng) -> { scale, tx, ty, refLng }`; minimum span 2° so one point or identical points give a regional view.
- Produces: `toScreen(view, lng, lat) -> [px, py]` (uses `unwrap` against `view.refLng`).
- Produces: `landPath(view, width, height) -> string` SVG path `d` for `LAND`, skipping rings fully off-screen.

- [ ] **Step 1: Ask the user before downloading** Natural Earth `ne_50m_land` (or `ne_110m_land`) GeoJSON from naturalearthdata.com / its GitHub mirror (public domain; state file and size).
- [ ] **Step 2: Write failing tests**

```js
test('fitView with one point gives a finite regional view', () => {
  const v = fitView([{ lat: -33.87, lng: 151.21 }], 600, 300);
  assert.ok(Number.isFinite(v.scale) && v.scale > 0);
  const [x, y] = toScreen(v, 151.21, -33.87);
  assert.ok(Math.abs(x - 300) < 1 && Math.abs(y - 150) < 1);
});
test('antimeridian: Auckland to Tahiti fits the short way', () => {
  const pts = [{ lat: -36.85, lng: 174.76 }, { lat: -17.53, lng: -149.57 }];
  const v = fitView(pts, 600, 300);
  const a = toScreen(v, 174.76, -36.85), b = toScreen(v, -149.57, -17.53);
  assert.ok(b[0] > a[0], 'Tahiti is east of Auckland on screen');
  assert.ok(b[0] - a[0] < 600);
});
test('world outline fits the size budget', () => {
  assert.ok(statSync('src/world.js').size <= 150 * 1024);
});
```

- [ ] **Step 3: Run `node --test tests/map.test.mjs`.** Expected: FAIL.
- [ ] **Step 4: Write `build-outline.mjs`** (Douglas–Peucker simplify to meet 150 KB; drop tiny islands below a threshold) and generate `src/world.js`; **implement `src/map.js`.**
- [ ] **Step 5: Run `node --test`.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: world outline and map projection`.

### Task 6: Map on Find, Open in map links

**Files:**
- Modify: `src/ui/dom.js` (new `svg(tag, attrs, ...children)`)
- Create: `src/ui/map-view.js`
- Modify: `src/ui/find.js`, `src/links.js`, `src/ui/trip.js`, `src/ui/styles.css`
- Test: `tests/dom.test.mjs`, `tests/links.test.mjs`

**Interfaces:**
- Consumes: Task 5 `fitView`, `toScreen`, `landPath`; Task 4 `config.home`, place `lat`/`lng`.
- Produces: `svg(tag, attrs, ...children)` in `dom.js`: `createElementNS('http://www.w3.org/2000/svg', tag)`; refuses `on*`, `style`, `href`, `xlink:href`, any `:`-name, like `el()`; text children as text nodes.
- Produces: `mapView({ home, places, selectedId, onPick }) -> HTMLElement` (returns null when no point has coords). Pins: home dark, places `--accent` with name; drag/pinch pan-zoom plus +/- buttons; tapping a pin calls `onPick(id)`.
- Produces: `osmLink(dest) -> string` = `https://www.openstreetmap.org/search?query=<encoded searchName>`.

- [ ] **Step 1: Write failing tests**

```js
test('svg helper refuses scripts, styles and hrefs', () => {
  globalThis.document = fakeDocumentNS(); // fake with createElementNS, same shape as fakeDocument
  const n = svg('path', { d: 'M0 0', onclick: () => {}, style: 'x', href: 'https://x', 'xlink:href': 'y' });
  assert.deepEqual(Object.keys(n.attrs), ['d']);
});
test('osmLink encodes the search name', () => {
  assert.equal(osmLink({ searchName: 'Byron Bay, NSW, Australia' }), 'https://www.openstreetmap.org/search?query=Byron%20Bay%2C%20NSW%2C%20Australia');
});
```

- [ ] **Step 2: Run `node --test tests/dom.test.mjs tests/links.test.mjs`.** Expected: FAIL.
- [ ] **Step 3: Implement** `svg()`, `osmLink`, and `map-view.js`. In `find.js`, put `mapView` at the top of the results with the ranked rows' places; `onPick` sets `ui.highlight = id` and scrolls that card into view; each card gets a small map button that sets `ui.highlight` and redraws the map with that pin selected, and an **Open in map** link (`osmLink`). Add the same link on the trip page head.
- [ ] **Step 4: Run `node --test`.** Expected: PASS.
- [ ] **Step 5: Check in the browser:** Sydney planner (built-in coords) and a non-Sydney stub planner without coords (map hidden, nothing broken). Screenshot.
- [ ] **Step 6: Commit** `feat: destination map on Find`.

### Task 7: Generic photos with placeholders, credits

**Files:**
- Create: `src/photos.js` (`PHOTOS`, `PHOTO_CREDITS`, `photoFor`, `photoImg`)
- Create: `scripts/build-photos.mjs` (reads `assets/photos/<tag>.webp` + `assets/photos/credits.json` → rewrites the data block in `src/photos.js`)
- Modify: `src/ui/find.js`, `src/ui/map-view.js`, `src/ui/ideas.js`, `src/ui/trip.js`, `src/ui/group.js`, `src/ui/styles.css`, `tests/bundle.test.mjs` (limit 800 KB)
- Test: `tests/photos.test.mjs`

**Interfaces:**
- Produces: `PHOTO_KEYS = ['beach','city','food','nightlife','nature','adventure','chill','travel']`.
- Produces: `photoFor(place) -> key`: first tag in `place.tags` that is a key, else `'travel'`.
- Produces: `photoImg(key, alt = '') -> HTMLImageElement`: `document.createElement('img')`, `src` set directly from `PHOTOS[key]` (unknown key → `'travel'`), `alt`, `loading="lazy"`. Never accepts a URL from callers.
- Produces: `PHOTO_CREDITS: Array<{ key, title, author, licence, source }>`.
- Placeholders: until real photos are approved, each `PHOTOS[key]` is a small generated SVG `data:image/svg+xml` scene (gradient sky/ground per tag), credits empty.

- [ ] **Step 1: Write failing tests**

```js
test('photoFor uses the first known tag, else travel', () => {
  assert.equal(photoFor({ tags: ['chill', 'beach'] }), 'chill');
  assert.equal(photoFor({ tags: [] }), 'travel');
  assert.equal(photoFor({}), 'travel');
});
test('every key has a data image', () => {
  for (const k of PHOTO_KEYS) assert.match(PHOTOS[k], /^data:image\/(webp|svg\+xml)/);
});
test('photoImg ignores unknown keys', () => {
  globalThis.document = fakeDocument();
  assert.equal(photoImg('javascript:alert(1)').src, PHOTOS.travel);
});
```
(`fakeDocument` here needs `src` as a plain property on created nodes.)

- [ ] **Step 2: Run `node --test tests/photos.test.mjs`.** Expected: FAIL.
- [ ] **Step 3: Implement `photos.js` with placeholders and `build-photos.mjs`.** Use `photoImg(photoFor(dest))` at the top of Find cards (ticket layout: photo, name over photo, `.ticket-data` row in mono caps), as a small circle in map pins, as a thumb on Ideas cards, and as the trip page header. Add a "Photo credits" list on the Group tab (hidden while `PHOTO_CREDITS` is empty). Raise the bundle limit to 800 KB.
- [ ] **Step 4: Run `node --test`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: generic place photos (placeholders)`.
- [ ] **Step 6: Source real photos.** Find 8 candidates on Wikimedia Commons (public domain / CC0 first, CC-BY with credit otherwise). Show the user the list (title, author, licence, page URL, size) and **ask before downloading**. After approval, save to `assets/photos/`, compress to WebP ≤ 24 KB at about 640×400, fill `credits.json`, run `node scripts/build-photos.mjs`, show the user a screenshot of the cards for sign-off.
- [ ] **Step 7: Run `node --test` and `node scripts/bundle.mjs`.** Expected: PASS, bundle < 800 KB.
- [ ] **Step 8: Commit** `feat: approved place photos and credits`.

### Task 8: Header status and final pass

**Files:**
- Modify: `src/app.js` (header status), `src/config.js` (new `headerStatus`), `HANDOFF.md` (one line on the map and photos), `src/ui/styles.css`
- Test: `tests/config.test.mjs`, `tests/handoff.test.mjs` (if it pins wording)

**Interfaces:**
- Produces: `headerStatus({ config, start, end, friendCount, nextRun }) -> string`: `subtitleFor(...)`, then ` · 6 FRIENDS` when friendCount > 0, then ` · YOU’RE FREE 26–29 MAR` when `nextRun` (next free run of 2+ days from today, via Task 2 `freeRuns`) exists.

- [ ] **Step 1: Write failing test**

```js
test('header status', () => {
  assert.equal(headerStatus({ config: { homeAirport: 'SYD', homeCity: 'Sydney' }, start: '2027-01-05', end: '2027-05-30', friendCount: 6, nextRun: { start: '2027-03-26', end: '2027-03-29' } }),
    'SYD · JAN–MAY 2027 · 6 FRIENDS · YOU’RE FREE 26–29 MAR');
  assert.equal(headerStatus({ config: { homeAirport: 'SYD', homeCity: 'Sydney' }, start: '2027-01-05', end: '2027-05-30', friendCount: 0, nextRun: null }), 'SYD · JAN–MAY 2027');
});
```

- [ ] **Step 2: Run `node --test tests/config.test.mjs`.** Expected: FAIL.
- [ ] **Step 3: Implement** `headerStatus` and use it in `app.js` where `subtitleFor` is used now.
- [ ] **Step 4: Run `node --test`, `node scripts/bundle.mjs`.** Expected: PASS.
- [ ] **Step 5: Full browser check** of every tab, light and dark, phone width: screenshots for the user.
- [ ] **Step 6: Commit** `feat: header status line; docs`.
