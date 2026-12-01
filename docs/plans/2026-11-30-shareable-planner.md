# Shareable Planner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Sydney trip planner into one any-city planner with first-run setup, names, per-person home airports, group suggestions with counter-suggestions, and a one-file hand-off — without changing how the Sydney planner behaves for its owner.

**Architecture:** Same vanilla-JS ES-module Artifact. A new `src/config.js` derives planner config from `settings/main` (Sydney-compatible). Destinations come from a new `src/places.js` (built-in list for Sydney, `destinations/` docs elsewhere); every `byId` call in the UI moves to a place lookup handed through `ctx`. New per-person docs follow the existing `{self}` pattern (`members`, `alts`, `backs`). A bundle script inlines everything into `dist/side-trips.html`.

**Tech Stack:** Vanilla JS, `node --test` (Node 24), Artifact runtime contract 0.2.96 (`db`, `user`, `sample`; see `docs/contract/`).

**Spec:** `docs/specs/2026-11-30-shareable-planner-design.md` (builds on `docs/specs/2026-11-19-sydney-trip-planner-design.md`). Read both.

## Global Constraints

- The Sydney planner (https://claude.ai/artifact/CvABQpKBoicLsjddsw3FDS) must never see the setup screen and must lose no data; its `settings/main` has `home: 'SYD'` and no `setupDone`.
- Suggests, never decides: no automated code path writes a trip's destination, dates, travellers, tier, status or votes. "I'm down"/"Not down" change only the tapping member's own presence in travellers. "Use this" requires a confirm tap.
- Vote labels exactly: `I'm down` · `Not down` · `Suggest something else` (stored `up` / `down` / `alt`; legacy `meh` displays `Not fussed`).
- Only self-entered names are stored (`members/<uid>.displayName`, trimmed, ≤ 40 chars); profile names are read at render via `user.profiles`, never stored. Fallback text `Someone`.
- Airport codes: 3 uppercase letters `^[A-Z]{3}$` (normalise input to upper case; reject otherwise).
- Trip note ≤ 280 chars; alternative note ≤ 280 chars.
- Prices are estimates in the planner's currency; AUD output unchanged (`$40–90`, `about $40`); others via `Intl.NumberFormat(undefined,{style:'currency',currency,currencyDisplay:'narrowSymbol',maximumFractionDigits:0})`. No conversion ever.
- Research button only when `researchEnabled === true`.
- All friend/Claude/web text via textContent; links http(s) only; data-derived class names only via allow-lists.
- Phone-first 375px, no horizontal scroll.
- No new dependencies.

## Review Focus

1. **Claude's suggested places are malformed or hostile** (missing bands, 5,000-char name, `javascript:` anywhere): each is validated and skipped with a count; setup can still finish with manual places. Test in Task 3.
2. **People type airports loosely** (`bos`, `Boston`, ` jfk `): `bos`/` jfk ` normalise to `BOS`/`JFK`; `Boston` is rejected with a message. Test in Task 5.
3. **Sydney's existing data** (no `setupDone`, `meh` votes, trips without `note`, members without names): renders exactly as before. Tests in Tasks 1 and 6.
4. **An alternative that no longer fits** (its place hidden/deleted, end before start, trip deleted): rejected when suggested; re-validated at "Use this" with a message. Test in Task 6.
5. **A non-owner opens a copy that isn't set up**: sees only the "isn't set up yet" message and the app makes no writes. Test in Task 8.

---

### Task 1: Planner config + settings

**Files:**
- Create: `src/config.js`, `tests/config.test.mjs`
- Modify: `src/store.js` (SETTINGS_KEYS, new `completeSetup`), `src/dates.js` (`busy` kind), `tests/store.test.mjs`, `tests/dates.test.mjs`

**Interfaces:**
- Produces:
  - `plannerConfig(settingsDoc|undefined) -> { setup: 'done'|'needed', plannerName, ownerName, homeCity, homeAirport, currency, researchEnabled, isSydney }`
  - `SYDNEY_DEFAULTS = { plannerName:'Side Trips', ownerName:'', homeCity:'Sydney', homeAirport:'SYD', currency:'AUD', researchEnabled:true }`
  - `CURRENCIES = ['AUD','USD','EUR','GBP','NZD','CAD']`
  - store: `completeSetup(fields) -> Promise<void>` (owner; `set` on `settings/main` when absent, `update` when present; sets `setupDone:true`); SETTINGS_KEYS adds `setupDone, plannerName, ownerName, homeCity, homeAirport, currency, researchEnabled`
  - dates: kind `'busy'` — weekends inside `busy` are not free by default

- [ ] **Step 1: Failing tests** (`tests/config.test.mjs`):
  - `plannerConfig({home:'SYD', start:'2027-01-01', end:'2027-05-31', periods:[]})` → `setup:'done'`, `isSydney:true`, equals SYDNEY_DEFAULTS fields
  - `plannerConfig(undefined).setup === 'needed'`; `plannerConfig({home:'BOS'}).setup === 'needed'`
  - `plannerConfig({setupDone:true, plannerName:"Maya's Side Trips", homeCity:'Boston', homeAirport:'BOS', currency:'USD'})` → those values, `researchEnabled:false`, `isSydney:false`
  - store test: `completeSetup` on a fake db with no settings doc does a `set` including `setupDone:true`; rejects `homeAirport:'Boston'` (TypeError) and `currency:'usd1'`
  - dates test: Sat `2027-03-06` inside `{kind:'busy', start:'2027-03-01', end:'2027-03-07'}` → not free
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement. `isSydney` = `homeAirport === 'SYD'` after defaults. Currency valid = `^[A-Z]{3}$`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: planner config and setup settings`.

---

### Task 2: Currency-aware money

**Files:** Modify `src/budget.js`, `tests/budget.test.mjs`

**Interfaces:** Produces `formatRange([lo,hi], currency='AUD') -> string`.

- [ ] **Step 1: Failing tests:** `formatRange([40,90])==='$40–90'`, `formatRange([40,40])==='about $40'`, `formatRange([40,90],'EUR')==='€40–90'`, `formatRange([40,40],'GBP')==='about £40'`, `formatRange([40,90],'USD')==='$40–90'`.
- [ ] **Step 2:** FAIL. **Step 3:** implement (AUD path untouched; others format each bound with the Intl formatter from Global Constraints and join with `–`). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: currency-aware price ranges`.

---

### Task 3: Places (destinations from built-in list or db)

**Files:**
- Create: `src/places.js`, `tests/places.test.mjs`
- Modify: `src/destinations.js` (export `MULT`, `scale`), `src/store.js` (destId check, destination writes, DB_RULES)

**Interfaces:**
- Consumes: `plannerConfig` (1), `DESTINATIONS` (existing)
- Produces:
  - `validateDestination(d) -> {ok, errors}` — same shape as `Destination` plus optional `hidden:boolean`; name/region ≤ 80, `iata` `^[A-Z]{3}$`|null, `ground` in train/bus/car/null (one of them set), `travelMins` 1–2000, `minNights` 0–30 integer, `tags` ⊂ TAGS, bands all three tiers, every band `[lo,hi]` 0≤lo≤hi≤100000, `searchName` ≤ 120
  - `placesFor(config, destinationsDocs) -> Destination[]` — Sydney with no docs → `DESTINATIONS`; else valid, non-hidden docs (id = doc id); `invalidCount` property on the returned array
  - `placeLookup(list) -> (id) => Destination|undefined` (includes hidden docs, so old trips still resolve)
  - `makeDestId(name, rand4) -> string` — kebab slug ≤ 40 + `-` + rand4
  - `fromSuggestion(s, currency) -> Destination|null` — s = `{name, region, searchName, iata|null, ground|null, travelMins, minNights, tags, shoestring:{transport,stayNight,food,activities,nightlife}, mid:{stayNight}, comfort:{stayNight}}`; other tiers derived with `MULT`/`scale` like the built-in list
  - `PLACES_SCHEMA_TEXT`, `buildPlacesPrompt(config) -> string` (asks for ~20 places reachable from `homeCity`/`homeAirport`, prices in `currency`, estimates, JSON array only)
  - store: `addDestination(dest) -> id`, `updateDestination(id, patch)`, `hideDestination(id)`, `deleteDestination(id)` (UI calls delete only when no trip uses it); `checkTripFields` accepts any non-empty destId string ≤ 80 (existence is checked in the UI); DB_RULES gains `{path:'destinations', read:'view', write:'owner'}`
- [ ] **Step 1: Failing tests:** built-in Sydney passthrough; hidden excluded from `placesFor` but found by `placeLookup`; invalid doc skipped and `invalidCount===1`; `fromSuggestion` with a 5,000-char name → null; `fromSuggestion` valid → mid food = round(shoestring food × 1.7); `makeDestId('Boston → NYC!', 'k3f9')==='boston-nyc-k3f9'`; `buildPlacesPrompt` contains city, airport, currency, `PLACES_SCHEMA_TEXT`; store `addDestination` rejects invalid; DB_RULES includes destinations.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: places from built-in list or planner database`.

---

### Task 4: Links from any origin

**Files:** Modify `src/links.js`, `tests/links.test.mjs`

**Interfaces:** Produces `buildLinks({dest, start, end, travellers, origin:{airport, city}, sydney:boolean})`. Existing Sydney outputs unchanged when `origin={airport:'SYD', city:'Sydney'}` and `sydney:true`.
- [ ] **Step 1: Failing tests:** Sydney Melbourne case = today's exact URLs; origin BOS → Google Flights `q` "Flights from BOS to MEL on …", Skyscanner `https://www.skyscanner.net/transport/flights/bos/mel/…`, Airbnb host `www.airbnb.com`, no Transport NSW, Rome2Rio `/map/Boston/Melbourne`; origin airport equal to dest iata → no flight links.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: booking links from any home airport`.

---

### Task 5: Members, names, home airports

**Files:** Modify `src/store.js`, `src/ui/me.js`, `tests/store.test.mjs`; Create `tests/me.test.mjs`

**Interfaces:**
- Produces:
  - store `joinGroup({displayName?, homeCity?, homeAirport?} = {})`, `updateMe(patch)` — writes only `members/<self>`; keys `displayName` (trim, ≤ 40, '' removes), `homeCity` (≤ 80), `homeAirport` (normalised upper, `^[A-Z]{3}$`)
  - `normaliseAirport(s) -> string|null` (exported from `src/config.js`)
  - me.js `displayNames(user, ids, members) -> Promise<Record<id, {name, isMe}>>` replacing `namesFor` (self-entered → profile → `Someone`); `airportOf(member, config) -> string`
- [ ] **Step 1: Failing tests:** `normaliseAirport(' jfk ')==='JFK'`, `('Boston')===null`; `updateMe({displayName:'  Maya  '})` writes `'Maya'` to own doc only; 41-char name rejects; `displayNames` prefers displayName, then profile, then `Someone` (stub user); `airportOf({}, {homeAirport:'BOS'})==='BOS'`; joinGroup with no args still works (Sydney compat).
- [ ] **Step 2–4:** FAIL → implement (update every `namesFor` caller) → PASS. **Step 5:** Commit `feat: member names and home airports`.

---

### Task 6: Votes, notes, alternatives

**Files:** Modify `src/store.js`, `src/ui/trip-logic.js`, tests; DB_RULES

**Interfaces:**
- Produces:
  - Trip gains optional `note` (≤ 280); `addTrip({…, note})`, `note` in TRIP_KEYS
  - `vote(tripId, 'up'|'down'|'alt'|null)` — accepts legacy stored `meh` on read; on `up` also adds self to `trips/<id>.travellers` (if absent), on `down` removes self (if present; never leaves travellers empty — then it skips the removal)
  - `alts/<uid>` doc = `{ [tripId]: {start|null, end|null, destId|null, note, createdAt} }`; store `suggestAlt(tripId, {start,end,destId,note})` (at least one of dates/destId; dates both-or-neither, end ≥ start), `withdrawAlt(tripId)`
  - `backs/<uid>` doc = `{ ['<tripId>:<authorUid>']: true }`; store `backAlt(tripId, authorUid, on:boolean)`
  - store `useAlt(tripId, authorUid, placeExists:(id)=>boolean)` — re-reads the alt, re-validates (dates, `placeExists(destId)`), then `updateTrip` with its dates/destId; throws `Error('alt-gone')` / `TypeError` with a message otherwise
  - DB_RULES adds `{path:'alts',read:'view',write:'owner'},{path:'alts/{self}',read:'view',write:'interact'},{path:'backs',read:'view',write:'owner'},{path:'backs/{self}',read:'view',write:'interact'}`
  - trip-logic: `VOTES = [['up','I\'m down'],['down','Not down'],['alt','Suggest something else']]`, `tally(votes, tripId) -> {up, down, alt, meh, net}`, `altsFor(state, tripId) -> [{author, alt, backers:[uid]}]` (sorted by backers desc), `voteSummary(t, altCount) -> string` e.g. `'4 down · 1 not down · 2 alternatives'` (omit zero parts; `''` if all zero)
- [ ] **Step 1: Failing tests:** up adds self to travellers once; down removes self but not the last traveller; legacy `meh` counted in `meh`, not `up`; suggestAlt rejects end<start and empty proposals; backAlt writes only own `backs` doc; useAlt with hidden/deleted place → TypeError, with deleted alt → `alt-gone`, valid → trip dates updated and nothing else; `voteSummary({up:4,down:1,alt:0,meh:0},2)==='4 down · 1 not down · 2 alternatives'`; DB_RULES include alts/backs.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: down/not-down votes and alternative suggestions`.

---

### Task 7: Guides and budgets for many origins

**Files:** Modify `src/guide.js`, `src/ui/trip-logic.js`, `research/reader-brief.md`, `.claude/agents/web-reader.md`, tests

**Interfaces:**
- Produces:
  - Guide `Option` gains optional `from` (`^[A-Z]{3}$`); schema text says money is in the planner currency named in the prompt (drop hardcoded "AUD" wording, keep ranges rule)
  - `buildDraftPrompt(trip, dest, {homeCity, currency, airports:string[]})` — names "a <homeCity>-based group", currency, and every traveller airport; asks for getting-there options covering each airport
  - `budgetSummary({…, currency, viewerAirport, homeAirport, guide})` — when `viewerAirport !== homeAirport`: transport = min/max of `guide.gettingThere` with `from === viewerAirport` if any, else row text `From <AIRPORT>: see flight links` and `total` text suffixed ` excl. getting there`
- [ ] **Step 1: Failing tests:** schema/validator accepts `from:'BOS'`, rejects `from:'Boston'`; prompt contains `Boston-based`, `USD`, `BOS` and `JFK`; budget with viewer BOS, home SYD, no guide → transport text `From BOS: see flight links` and total ends ` excl. getting there`; with a guide option `{from:'BOS', priceRange:[300,500]}` → transport `$300–500` (AUD planner); same airports → today's output; web-reader.md still contains `GUIDE_SCHEMA_TEXT` verbatim (existing test keeps passing after regenerating the agent body).
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat: guides and budgets for each traveller's airport`.

---

### Task 8: Setup screen and app gate

**Files:** Create `src/ui/setup.js`, `tests/setup.test.mjs` (pure helpers only); Modify `src/app.js`, `index.html`, `src/ui/styles.css`

**Interfaces:**
- Consumes: Tasks 1, 3, 5 (`plannerConfig`, `completeSetup`, `buildPlacesPrompt`, `fromSuggestion`, `addDestination`, `joinGroup`)
- Produces:
  - app: `ctx.config` (plannerConfig of current settings), `ctx.places` (`placesFor`), `ctx.placeById` (`placeLookup`), header `<h1>` = `config.plannerName`, subtitle `From <homeCity> · <Mon–Mon YYYY>`, `document.title` = plannerName
  - gate: `config.setup==='needed'` → owner sees setup (no tabs); non-owner sees exactly `This planner isn't set up yet. Ask <ownerName or 'the owner'> to finish setup.` and no write paths render
  - setup.js pure helpers: `setupProblems(form) -> string[]` (name required ≤ 40, city required, airport valid or blank, dates valid start ≤ end ≤ start+400 days, currency valid, each break row valid with kind in break/holiday/exams/busy)
- Behaviour: one scrolling page — Your name · Home city · Home airport · Dates · Currency · Breaks & time off (add/remove rows) · Places ("Suggest places from <city>" via `sample.json(buildPlacesPrompt(config))` → review list with keep/remove checkboxes and "N couldn't be used" note; manual "Add a place" form) · **Finish setup** (writes settings via `completeSetup`, then each kept place via `addDestination`, then `joinGroup({displayName: name})`). Without `sample`, the suggest button is hidden and a note says to add places by hand.
- [ ] **Step 1: Failing tests:** `setupProblems` cases (missing name, `Boston` airport, end<start, bad break kind, valid form → `[]`); app gate decision helper `gateFor(config, isOwner) -> 'app'|'setup'|'not-set-up'` with the three cases (export from `src/config.js`).
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Verify in browser** (serve on 5173 with `npx --yes http-server@14.1.1 -p 5173 -c-1` in background; built-in browser via url): with a localhost-only stub (`?stub=owner-new` gated to `location.hostname==='localhost'`, fake db + stub `user` owner + stub `sample` returning 3 places incl. one invalid) complete setup for Boston/BOS/USD; confirm writes made, header reads the new name, places listed, `1 couldn't be used` shown; `?stub=friend-new` shows only the not-set-up message and makes 0 writes; 375px no overflow; no console errors. Stop the server, reset viewport.
- [ ] **Step 6:** Commit `feat: first-run setup and planner header`.

---

### Task 9: Trip page — votes, alternatives, airports

**Files:** Modify `src/ui/trip.js`, `src/ui/trip-parts.js`, `src/ui/trip-research.js`, `src/ui/trip-guide.js`, `src/ui/styles.css`

**Interfaces:** Consumes Tasks 2–7 and `ctx.config/places/placeById`.

Behaviour:
- Header shows `Suggested by <name>` and the trip note.
- Vote row: the three labelled buttons from `VOTES` with counts; `Suggest something else` opens an inline form (dates, place picker from `ctx.places`, note) → `suggestAlt`; if I already have an alt, the form edits it and offers **Withdraw**.
- Alternatives section: each alt with author name, proposal (place/dates), note, **I'd go for this** toggle with count (`backAlt`), and **Use this** (only for `trip.createdBy === me` or owner) → inline confirm `Switch this trip to <place/dates>?` → `useAlt`; errors shown inline.
- Who's going: `Name · AIRPORT` per traveller.
- Links: `Flights from` picker (options = distinct traveller airports, default viewer's) feeding `buildLinks` origin; stays/activities unchanged.
- Budget: `budgetSummary` with viewer airport, planner currency.
- Research card shows only when `ctx.config.researchEnabled`; otherwise a **Get a quick Claude draft** button (draft only, no request).
- Every `byId` → `ctx.placeById`; every `formatRange` gets `ctx.config.currency`.
- [ ] **Step 1:** Implement; add unit tests for any new pure helper in `tests/trip-logic.test.mjs`.
- [ ] **Step 2: Verify in browser** with the localhost stub (`?stub=owner-boston` seeded with 2 members on BOS and JFK, one trip, one alt): vote toggles travellers; alt suggest/back/use with confirm; Flights-from switch changes Google Flights `q`; budget shows `From JFK: see flight links` for the JFK viewer; research card hidden; Sydney stub (`?stub=sydney`) shows today's research card and AUD prices. No console errors, 375px fit.
- [ ] **Step 3:** `npm test` → all pass. Commit `feat: trip page votes, alternatives and per-person airports`.

---

### Task 10: Ideas, Find, Calendar, Trips list, Group

**Files:** Modify `src/ui/ideas.js`, `src/ui/find.js`, `src/ui/calendar.js`, `src/ui/group.js`, `src/ui/trip.js` (list), `src/ui/styles.css`

Behaviour:
- Ideas: button/heading **Suggest a trip**, form adds optional note; list shows suggester name and `voteSummary`.
- Find: destinations from `ctx.places`; summary says `travel times from <homeCity>`; prices in planner currency.
- Calendar: bars `<place> · <going count>`; **My trips / All trips** segmented toggle (default All; My = trips where I'm a traveller or creator); kind `busy` styled like exams with label `Busy`.
- Trips list: `voteSummary` per trip.
- Group: **My details** (display name, flying-from city + airport → `updateMe`); owner **Planner settings** (planner name, owner name, home city/airport/currency with the warning `Existing places and prices stay as they are until you edit them or suggest places again.`, breaks incl. `busy`, places manager: list with Hide/Delete (Delete only when no trip uses it), Add a place, Suggest more places).
- [ ] **Step 1:** Implement; unit tests for new pure helpers (e.g. `myTripsFilter(trips, uid)`).
- [ ] **Step 2: Verify in browser** with stubs (owner-boston, friend, sydney): each behaviour above; Sydney stub looks as today apart from vote labels and bar counts. No console errors, 375px fit.
- [ ] **Step 3:** `npm test` → pass. Commit `feat: suggestions, multi-trip calendar and group details`.

---

### Task 11: Bundle, hand-off, publish (controller)

**Files:** Create `scripts/bundle.mjs`, `HANDOFF.md`, `tests/bundle.test.mjs`; Modify `.gitignore` (`dist/`)

**Interfaces:** `node scripts/bundle.mjs` → `dist/side-trips.html`: one file, CSS inlined in `<style>`, modules inlined as one `<script type="module">` (topological order from `src/app.js`, `import`/`export` lines rewritten to locals), localhost stubs and fixture code excluded.
- [ ] **Step 1: Failing test:** bundle output contains no `import ` / `from './` / `src/`; contains `boot()`; contains no `stub=`/`tests/fixtures`; size < 400 KB.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** `HANDOFF.md`: plain-language message + exact capabilities JSON (`db.rules` = final DB_RULES, `user:{scopes:['profile']}`, `sample:{}`) + "Open it, finish setup, Share → invite friends as Contributors".
- [ ] **Step 6 (controller):** republish Sydney (same `index.html` + `files`, full capability set incl. new rules); then `ArtifactData update settings/main` (pinned) with Sydney fields from the spec; confirm the page still opens to Calendar (owner click-through or db check).
- [ ] **Step 7 (controller):** publish `dist/side-trips.html` as a private test copy with the HANDOFF capabilities; check rules at `interact` (`destinations`, another's `alts`/`backs`/`members` refused; own `alts/{self}` allowed); record URL; ask owner before deleting it.
- [ ] **Step 8:** Commit `feat: single-file hand-off bundle`.
