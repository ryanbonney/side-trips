# Side Trips: travel look, clearer calendar, map and photos

Date: 2026-12-09. Status: draft for approval.

## Why

Side Trips helps students on exchange plan short trips with friends. Today it looks like a
scheduling tool. The owner wants it to show off travel, so that opening it makes people want to
go somewhere. Copies run anywhere in the world (any home city), not just Sydney.

Two concrete complaints drive it:

- The calendar is hard to read. Each day square shows three things at once (uni period colour,
  friends-free count, my free/busy dot) with no clear order, so "am I free?" is hard to see.
- Nothing shows where the places are or what they look like.

## Goals

1. A new overall look: the **Boarding pass** direction (chosen from three mockups).
2. A calendar where **my free days** are the first thing you see, friends free second, uni
   periods in the background.
3. A **map** of destinations centred on the planner's home, with a picture card per place.
4. **Generic photos** per kind of place, used everywhere a place is shown.

## Non-goals (this round)

- Real photos of each place pulled in by the research job. Agreed as a later, separate piece
  (see "Later").
- Street-level or tile maps. Artifacts cannot load map tiles; deep detail is a link out.
- Changing what the tabs do, the data model for trips, votes, availability, or permissions.

## Anti-goals

- The page must stay one file that friends can publish (`dist/side-trips.html`) and must work
  offline apart from Google Fonts. Nothing may load from other hosts at run time.
- Must not make the calendar harder to use for marking days or picking dates.
- Must not break existing planners: data saved today must still load and render.

## Constraints found

- Artifact pages may only show images from `data:`/`blob:` URIs; fetches and images from other
  hosts are blocked. So photos and map data ship inside the file.
- `scripts/bundle.mjs` inlines `src/` modules and `styles.css`; it does not resolve npm packages.
- Planner database documents are capped at 256 KiB.
- Places today have no coordinates: the built-in Sydney list (`src/destinations.js`), places
  Claude suggests (`PLACES_SCHEMA_TEXT` in `src/places.js`), and typed-in cities
  (`CITY_SCHEMA_TEXT`, stored on the trip as a custom place) all lack lat/lng. Config has
  `homeCity` but no home coordinates.

## Approaches considered (map)

1. **Own drawn map from a built-in world outline** (picked). Natural Earth land outline
   (public domain) shipped in the file, drawn as SVG with our own projection. Matches the
   boarding-pass style, small, offline, single file.
2. Leaflet with the built-in outline. Polished pan/zoom but ~150 KB, its look fights the style,
   and it is built around tiles we can't load.
3. A "how far" ring diagram around home. Tiny, but not a map, which is what was asked for.

The owner also asked about linking an open-source map (OpenStreetMap). Its tiles can't load in an
artifact, so instead every place gets an **"Open in map"** link to OpenStreetMap that opens
outside the page.

## Decided design

Reference mockups (layout intent, not pixel specs): `docs/specs/mockups/2026-12-09-style-directions.html`
(option 2, "Boarding pass", is the chosen look: header band, ticket cards with photo on top, pin
chips) and `docs/specs/mockups/2026-12-09-calendar-and-map.html` (the merged calendar and the map
with a card strip; its colours predate the boarding-pass choice).

Layout stays one phone-width column on every screen size (my call: the app is phone-first and
widening touches every tab). Anything described as "beside" sits below on all widths.

### 1. Look: Boarding pass

- Ground: cool off-white `#f4f7fb`; surfaces white; ink deep navy-black `#0f1b2d`; muted
  `#5b6b80`; lines `#d6e0ee`.
- Brand accent: sky blue `#1a73e8` (header band, active tab, primary buttons, pins).
- Type: **Space Grotesk** (headings and body) and **IBM Plex Mono** for "ticket" data: times,
  prices, airport codes, dates, counts. Replaces Bricolage Grotesque and Inter.
- Cards look like tickets: white, thin border, a dashed perforation line between the main part
  and the data row, data in mono caps (e.g. `2H TRAIN · $150+`).
- Header: blue band with the planner name and a one-line status ("SYD · 6 friends · you're free
  26–29 MAR").
- Dark mode keeps the same idea at night (deep navy ground, lighter blue accent). Both the
  `prefers-color-scheme` path and `data-theme` overrides must keep working.
- All colour/type changes go through the tokens at the top of `src/ui/styles.css`.

### 2. Calendar (`src/ui/calendar.js`, styles)

Chosen: mockup A's solid fill, merged with B's crossed-out busy days, with free stretches joined.

- **My free day:** solid green fill (keep a distinct "go" green, e.g. `#0f7b6c`, separate from
  the brand blue), white date. Consecutive free days in the same week join into one rounded pill
  (rounded ends only at the start and end of a run, and at week edges).
- **My busy day:** hatched light grey, date struck through, muted.
- **Friends free:** small number under the date (secondary weight). It counts other members,
  not the viewer (my call, so "friends free" means what it says). In "Mark my days" it shows on my
  free days only; in "Pick trip dates" it shows on every day, since that is what you pick by.
  The stretches list's "free the whole time" figure uses the same count.
- **Public holiday:** small gold dot in the corner.
- **Uni periods** (teaching, exams, breaks…): no longer colour the day squares. They show as one
  quiet line under the month heading (e.g. "Term 1 teaching · Easter long weekend 26–29"). Big
  trip windows keep their "Pick these dates" shortcut.
- **"Your free stretches" list** below the grid: each run of 2+ free days,
  with length, dates, how many friends are free the whole time, and a **Plan a trip** button that
  goes to Find with those dates (same route the selection panel uses today).
- When the viewer can't mark days (not a member / view only), there is no "me": days show the
  friends-free count as the main signal instead, and the stretches list is hidden.
- Existing behaviour stays: "Mark my days" and "Pick trip dates" modes, trip bars, My/All trips
  toggle, selection panel, aria labels.

### 3. Map (Find tab)

- Sits at the top of the **Find** tab, above the ranked list, showing the places that fit the
  chosen dates. Home is a dark pin; destinations are blue pins with the place name (short name or
  airport code when crowded).
- Opens zoomed to fit home and the shown pins, with simple pan and zoom (drag, pinch, +/- buttons).
- Tapping a pin highlights and scrolls to that place's card; tapping a card's map icon highlights
  its pin.
- World outline: Natural Earth land (public domain), simplified and shipped as a module in `src/`,
  projected with our own small Web Mercator code. No d3 needed.
- **Coordinates:** optional `lat`/`lng` on places.
  - Built-in Sydney list: added by hand in `src/destinations.js`.
  - Claude-suggested places and typed-in cities: add `lat`/`lng` to both schema texts and accept
    them in validation (optional, range-checked).
  - Home: add home `lat`/`lng` to config, filled at setup from the home city (Claude lookup).
  - **New planners only** (owner's decision): existing planners are not back-filled, and their
    saved places get no coordinates. The built-in Sydney list has them regardless.
  - If the owner later changes the home city in Planner settings, the stored home coordinates are
    cleared rather than re-looked-up (my call: avoids a pin on the wrong city at no extra cost).
  - Places or homes without coordinates simply get no pin. If home has none, fit to the pins; if
    nothing has coordinates, the map is hidden.
- Every place card (Find, trip page) gets an **Open in map** link to OpenStreetMap search for the
  place's `searchName`.

### 4. Generic photos

- One photo per tag (beach, city, food, nightlife, nature, adventure, chill): 7 images,
  free-to-use (public domain / CC0 preferred, CC-BY with credit acceptable), compressed WebP
  about 640×400, roughly 25–40 KB each, inlined as `data:` URIs.
- A place uses the photo for its first tag; no tags falls back to a neutral travel image (an 8th
  photo, or the city one).
- Shown on: Find cards, map pin chips (as a small circle), Ideas cards, and the trip page header.
- A short "Photo credits" note (e.g. under Group) lists source and licence for each image.
- Sourcing (my call): the builder finds candidates on Wikimedia Commons (public domain / CC0
  first), asks before downloading, and shows them to the owner for approval. Build against
  placeholder images in one swappable module (`src/photos.js` or similar) so approval doesn't
  block the rest; swap in the approved files at the end. Use an 8th neutral travel photo as the
  no-tag fallback.

## Left to the builder

- Exact pan/zoom implementation, pin collision handling, and outline simplification level
  (keep the outline under ~250 KB in the file; a coarser outline for zoomed-out views is fine).
- Exact dark-mode values, spacing, and how the ticket perforation is drawn.
- How setup's existing city/airport step obtains home coordinates (reuse the city lookup prompt).
- Existing database places without coordinates are not back-filled (owner's decision);
  they must render fine without pins.
- Test coverage, following the existing `node --test` suites (calendar run-joining logic,
  coordinate validation, projection maths, bundle still single-file).

## Later (separate piece)

Real photo of each place from the research job: the web reader picks one free-to-use photo
(e.g. Wikimedia Commons) with credit, a local script downloads and shrinks it, and the saver
stores it with the guide (fits the 256 KiB document cap). The generic photo stays as fallback.
This changes what the research job may do, so it gets its own design.
