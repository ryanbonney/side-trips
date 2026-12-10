# Side Trips

A trip planner for a group of friends living somewhere for a semester. Everyone marks the days
they're free, the group suggests and votes on short trips, and each trip gets booking links, a
budget estimate and a guide. It runs as a claude.ai artifact with a shared database.

## Make your own copy

Most people should start here: you get your own planner, for your city and your friends.

1. Download [`share/side-trips.html`](https://raw.githubusercontent.com/ryanbonney/side-trips/main/share/side-trips.html).
   It's the whole app in one file.
2. In Claude, attach the file and say: "Publish this as an artifact with the capabilities in
   https://github.com/ryanbonney/side-trips/blob/main/HANDOFF.md".
3. Open your new planner and fill in the setup page: your name, home city, dates and a few
   places to start with.
4. Press Share and invite your friends as Contributors.

You and your friends each need a claude.ai account. Quick draft guides and place suggestions
use the Claude account of whoever asks for them. [`HANDOFF.md`](HANDOFF.md) has the details,
including the optional research job for researched guides.

## The example planner

**Live planner:** https://claude.ai/artifact/CvABQpKBoicLsjddsw3FDS (needs a claude.ai sign-in,
because each person's free days and votes are saved under their account). This one is the
author's own Sydney planner, so you can look around but not change it.

The base (commit `2440c1e`) is a Sydney-only planner: a calendar of free days, a fixed list of
places from Sydney, trip pages with budgets and booking links, and researched guides.

## Rounds

The rounds are recorded in [`ROUNDS.md`](ROUNDS.md), with their specs, plans and commits.

### 1. Shareable planner for any group

The planner now works for any city, not just Sydney, and for any group.

Where to see it:
- **First-run setup:** a new copy opens a setup page that asks for a name, home city and
  airport, dates, currency, breaks, and a starting list of places ("Suggest places from
  <city>").
- **Header:** shows the planner's title, "<Name>'s Side Trips".
- **Group tab:** "Join the group" lets each friend choose the name the group sees, and their own
  home airport. Budgets and booking links on a trip use each person's airport.
- **Ideas tab and trip pages:** "Suggest a trip", votes for and against, and "Suggest something
  else" for proposing an alternative.
- **Hand-off:** a single HTML file that someone else can publish as their own planner
  ([`HANDOFF.md`](HANDOFF.md)).

### 2. Class schedules and trips to any city

Free days now follow each person's class timetable, and a trip can go to any city.

Where to see it:
- **Group tab, class schedule:** import a timetable from a calendar file ("Import calendar
  file"), a screenshot that Claude reads, or by hand. Each way ends in a table to check before
  saving. Weekdays with classes become busy by default, and the Calendar and free-day counts
  reflect everyone's timetables. Only class days and times are stored.
- **Ideas tab, Where box:** type any city. If it isn't one of the planner's places, choose
  **Use "<what you typed>"**, and the trip is created with estimated travel time and prices.
  The owner sees **Add to places** on such a trip.

## Running the tests

```
npm test
```

## Rebuilding the hand-off file

`node scripts/bundle.mjs share` rebuilds `share/side-trips.html` from `index.html` and `src/`.
Commit it with any change to the app, so the download stays current.
