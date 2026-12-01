# Shareable Planner — Design

Date: 2026-11-30
Status: approved 2026-11-30
Builds on: `2026-11-19-sydney-trip-planner-design.md` (the Sydney planner, published at https://claude.ai/artifact/CvABQpKBoicLsjddsw3FDS)

## Intent

The owner wants to give the planner to someone who **won't be in Sydney**, so that person can set up **their own separate planner**: their own city, their own schedule and time off, and their own friends. It isn't connected to the owner's planner. Friends who join a planner should be able to coordinate trips with that planner's owner, so **names** matter. The planner shows whose it is, and everyone in it is recognisable.

## Goals

1. **One codebase, any city.** The same planner works for Sydney (the owner's, unchanged) and for anyone else after a short first-run setup.
2. **First-run setup** (planner owner only), on first open of a new copy:
   - **Your name** → planner title "<Name>'s Side Trips" (editable)
   - **Home city** and **home airport code** (e.g. "Boston", "BOS")
   - **Dates there**: start and end of the stay or semester
   - **Currency** (pick from a short list: AUD, USD, EUR, GBP, NZD, CAD, other three-letter code)
   - **Breaks and time off**: add rows of name + from + to + kind (break, holiday, exams, busy). Optional, editable later.
   - **Destinations**: "Suggest places from <city>" asks Claude for a starting list (about 20) with travel time, minimum nights, tags and price bands in their currency, all labelled estimates. They can remove items or add their own (name, region, airport code or ground mode, rough prices).
3. **Names for everyone.**
   - The header shows the planner title.
   - When a friend taps "Join the group", they can enter **what the group should call them** (optional). It's saved on their own member record, and they can change it later.
   - Wherever people appear (Who's in, Who's going, votes, availability), the display name is shown if set, else their claude.ai profile name, else "Someone".
4. **Each person's own time off.** As today, each member marks free or busy days. Defaults come from the owner's breaks. Weekends are free unless inside exams or busy periods.
5. **Hand-off package.** A single self-contained HTML file, plus a short note the person pastes into Claude to publish it as their own artifact with the right settings.

## Non-goals

- Linking two planners together, or coordinating across planners.
- The hourly researched guides (Reddit, reviews) for other people's copies. That job runs on the owner's Mac. Copies get instant Claude drafts and booking links. The researched-guide button is hidden unless the copy's owner has set research up.
- Live prices, booking or payments (unchanged).
- Looking up someone's university calendar automatically. They type their breaks in.

## Anti-goals

- The Sydney planner changing or losing data. It must keep working exactly as today, with no setup screen.
- Setup that a friend (not the owner) can trigger or change.
- Asking friends for anything before they can join. The name is optional and joining is still one tap.
- Claude-suggested destinations or prices presented as facts. They are labelled estimates and fully editable.
- Names in the data that aren't what that person chose. Only someone's own self-entered display name is stored, on their own member record; profile names are never copied into the data.

## Constraints

- Still a claude.ai Artifact with `db`, `user` (profile scope) and `sample`. Whoever publishes a copy owns it and its data, and friends need claude.ai accounts and an invite as Contributors.
- `sample` (Claude from the page) needs the owner's consent and may be unavailable. Setup must still be finishable without it, by adding destinations by hand.
- Existing access-rule pattern: settings are owner-only (admin); `members/{self}` is written only by that member; a new `destinations` collection is owner-only.
- Prices are always shown as estimates, now in the planner's currency (`formatRange` takes a currency code; AUD keeps today's "$" output).

## Approaches

| | What it is | Trade-offs |
|---|---|---|
| **A. City-agnostic planner with first-run setup + single-file hand-off (chosen)** | Same code; the owner of a fresh copy answers a setup screen; Claude drafts destinations | Reuses everything; theirs in minutes; needs a claude.ai account; no researched guides by default |
| B. Standalone website with "create a planner" | Normal site, no Claude account | Much more to build, hosting, someone pays for Claude usage |
| C. Owner publishes copies for others | I'd publish one per person | The owner would own their data and invites. Not "their own". Dropped |

The owner picked **A**, plus names (2026-11-30).

## What changes

### Settings (`settings/main`, owner-only)
New fields: `setupDone: boolean`, `plannerName`, `ownerName`, `homeCity`, `homeAirport` (3-letter IATA or null), `currency` (3-letter code). Existing: `start`, `end`, `periods`, `defaultTier`, `home`.
- **Sydney compatibility:** a settings doc with no `setupDone` but with `home: 'SYD'` counts as set up, with Sydney defaults (plannerName "Side Trips", homeCity "Sydney", homeAirport "SYD", currency "AUD"). With no settings doc at all, a viewer who is the owner gets the setup screen and everyone else sees "This planner isn't set up yet".
- Kinds gain `busy` (a generic "can't travel" period) alongside break/holiday/exams/study/teaching/orientation.

### Destinations
- Sydney (settings `builtInPlaces: true`, or the legacy doc with home 'SYD' and no `setupDone`): the built-in list, unchanged, whatever the home airport later becomes. New copies never set `builtInPlaces`.
- Any other planner: the `destinations` collection (owner-only write), with the same shape as today's `Destination` plus `currency`. It's validated on read, so invalid entries are skipped and shown to the owner as "1 place couldn't be shown".
- "Suggest places from <city>" calls `sample.json` with a prompt and schema, then validates. The owner reviews the list (keep or remove each) before saving.
- Manual add: name, region, airport code or ground mode, travel time, minimum nights, tags, and one price band per tier (or "copy shoestring × multipliers" like the built-in list).

### Links
- Origin airport = `settings.homeAirport` (not hardcoded SYD).
- Generic hosts for non-Australian planners: `skyscanner.net`, `airbnb.com`. Rome2Rio maps from `homeCity`. The Transport NSW link only appears for Sydney planners.

### Guides and drafts
- The draft prompt says "a <homeCity>-based group" and uses the planner currency.
- The guide schema's money is the planner's currency, not hardcoded AUD.
- The Research button appears only where research is set up (Sydney). Elsewhere: "Get a quick Claude draft" only.

### Names
- `members/<uid>`: `{ joinedAt, displayName? }`, with displayName ≤ 40 characters and trimmed. It's written only by that member (rules already enforce `{self}`). Join card: an optional name field plus "Join the group". The Group tab gets "Change my name".
- One helper `displayNames(user, ids, members)` replaces `namesFor`: self-entered name → profile name → "Someone".

### Hand-off
- `scripts/bundle.mjs` inlines `src/ui/styles.css` and every module (dependency order, no external imports) into `dist/side-trips.html`. It must work offline, apart from Google Fonts.
- `HANDOFF.md` is a paste-ready message: what this is, "Ask Claude: publish the attached file as an artifact with these capabilities: …" (the exact capabilities JSON, with the db rules including `destinations`), then "Open it, do the setup, Share → invite friends as Contributors."
- Verified by publishing the bundle as a private test copy and completing setup for a fake city (e.g. Boston), then deleting it with the owner's OK.

## Calls made (owner to check)

- A display name is optional and self-entered. Profile names still show when it's blank.
- Currency is per planner; prices aren't converted.
- Copies have no hourly research. Owners who want it would follow the Sydney setup in `docs/research-runner.md`.
- Destinations for new cities come from Claude as a starting point the owner edits, not from a fixed list.

### Each person's home airport (owner request, 2026-11-30)

Friends in one planner may leave from different airports.
- **Where it's stored:** `members/<uid>` gains optional `homeCity` and `homeAirport` (3-letter IATA). They're set by that member at Join ("Flying from", prefilled with the planner's airport) or later in Group → "My details", and written only by that member.
- **Default:** a member with no airport set uses the planner's `homeAirport`.
- **Booking links:** flight links (Google Flights, Skyscanner) are built from **the viewer's own airport**. A "Flights from" picker lists every traveller's airport on that trip, so anyone can check a friend's flights too. Stay and activity links are unchanged.
- **Budget box:** shows the viewer's own numbers. The destination's transport band is priced from the planner's home, so:
  - for someone flying from the planner's airport, the "Getting there" estimate shows as today;
  - for someone flying from elsewhere, it reads "From BOS: see flight links" with no number, and the total says "excl. getting there". The exception is when the trip's guide has a getting-there option for that airport (see next point), whose range is then used.
- **Guides:** the draft prompt (and the research reader's brief, where research is on) lists each traveller's airport. `gettingThere` options gain an optional `from` (IATA), so the guide covers every origin, with ≥2 options overall still required.
- **Who's going:** shows each traveller's airport next to their name (e.g. "Maya · BOS").
- **Finder:** travel time and "Closest" stay measured from the planner's home, and say so ("from Boston").
- **Calendar:** unchanged. Availability is per person already.

### Suggest a trip, vote, counter-suggest (owner request, 2026-11-30)

Applies to every planner, Sydney included. Already true today: any member can add a trip with optional dates, trips carry their own "Who's going", and the calendar shows every dated trip as its own bar, so trips can overlap with different people.

- **Suggesting:** "Suggest a trip" (Ideas tab, plus "Plan a trip for these dates" from the calendar) lets any member pick a destination and dates and add an optional note (≤ 280 characters, e.g. "cheap flights that weekend"). The trip shows "Suggested by <name>".
- **Votes, in the owner's words:** **I'm down** · **Not down** · **Suggest something else**. They're stored as `up` / `down` / `alt` in `votes/<uid>` (existing `meh` votes display as "Not fussed" so no data breaks). Tapping your current vote clears it.
  - **I'm down** also adds you to that trip's Who's going. **Not down** removes you from it. Both are your own tap about yourself, so this isn't the app deciding. *(call)*
- **Suggest something else:** picking it opens a small form to propose different dates, a different destination, or both, plus a note. It's saved as `alts/<tripId>__<uid>` (one per person per trip, editable or withdrawable by its author; rules: read view, write only by its author via a `{self}`-style id check, owner can delete).
  - Each alternative shows on the trip with who suggested it, their note, and its own **I'd go for this** count (stored on the alt as a list of member ids, each member toggling only themselves).
  - **Use this** (shown to the trip's suggester and the owner) copies the alternative's dates and/or destination onto the trip with one tap and a confirm. Nothing switches automatically, however many people back an alternative. *(call)*
- **Calendar with many trips:** bars show a small count of who's going (e.g. "Melbourne · 3") plus a **My trips / All trips** toggle. Overlapping trips stack as they do now. Tapping a bar opens the trip.
- **Trips list:** each trip shows its vote summary ("4 down · 1 not down · 2 alternatives").

## Answers to the builder review

- **The Sydney planner already has `settings/main`** (seeded 2026-11-20 with `home: 'SYD'`), so it counts as set up and never sees the setup screen. Republishing Sydney also writes `setupDone: true`, `plannerName: 'Side Trips'`, `homeCity: 'Sydney'`, `homeAirport: 'SYD'`, `currency: 'AUD'`, `researchEnabled: true`, `builtInPlaces: true` to it (owner write, version-pinned).
- **Research flag:** an explicit `researchEnabled` setting, default `false` for new copies. Only `true` shows the Research button. *(call)*
- **Destination ids:** slug of the name plus a 4-character random suffix (e.g. `boston-nyc-k3f9`). A destination used by any trip is never hard-deleted; removing it sets `hidden: true`, so it leaves the finder and add-idea lists but its trips still work. Unused ones can be deleted. Trips whose destination is missing keep today's "This trip's destination isn't on the list". *(call)*
- **Before setup:** non-owners see "This planner isn't set up yet. Ask <owner> to finish setup." with no other tabs. **After setup:** name, title, dates and breaks are editable any time. Changing home city, airport or currency is allowed but warns that existing destinations and prices stay in the old values until the owner re-suggests or edits them. Nothing is converted automatically. *(call)*
- **Header and title** come from settings at runtime. The static HTML says "Side Trips" until settings load, so the Sydney header briefly shows "Side Trips" before its subtitle fills in. *(call)*
- **Currency display:** AUD keeps "$40–90". Other currencies use `Intl.NumberFormat` narrow symbols (e.g. "€40–90", "£40–90", "$40–90" for USD). Claude suggests prices directly in the planner's currency, with no conversion. *(call)*
- **Profile-name fallback:** `user.profiles(ids)` already resolves names for any member ids (the current Group tab uses it). It's called at render, as now.
- **New `destinations` rule:** capabilities are re-declared as a full set on each publish, so republishing Sydney with the new rule list adds it. The page writes `destinations` only after that publish.

## Left to the builder

- Layout of the setup screen (one scrolling page or short steps), within "phone-first, uncluttered".
- The exact suggest-destinations prompt and schema.
- Bundle mechanics.
