# Rounds

Base: 2440c1e

## 1. Shareable planner for any group

- **Spec:** docs/specs/2026-11-30-shareable-planner-design.md
- **Plan:** docs/plans/2026-11-30-shareable-planner.md
- **Commits:** d572166..0fedbc8

### What's new (my own words)

In round 1, now anyone can publish their own copy of the planner from a single file. When they first open it, they can enter their name, home city, airport, dates, breaks, and currency, then pick a starting list of destinations or ask Claude for ideas. Friends can join with the name they want the group to see and their own departure airport. Each person gets budget estimates and booking links based on where they’re flying from, and price ranges appear in the planner’s chosen currency. Everyone can propose a trip, vote for or against it, or suggest a different option.

<!-- attested 2026-12-10 sha256:0d0c5caa7c96 -->

### Why next (my own words)

Making the planner work for other groups felt like the right next step because every trip starts with where people are flying from, when they’re free, and what they can afford. Once friends could see costs from their own airports and weigh in on destinations, they could use the planner to choose a trip together. Packaging it as a single file meant another group could do the same without having to edit the code.

<!-- attested 2026-12-10 sha256:46ba5a31ca53 -->

## 2. Class schedules and trips to any city

- **Spec:** docs/specs/2026-12-01-class-schedule-import-design.md
- **Plan:** docs/plans/2026-12-01-schedules-and-any-city.md
- **Commits:** 9143599..93624fc

### What's new (my own words)

In round 2, everyone can add their class schedule on the Group tab by importing a calendar file, uploading a screenshot for Claude to read, or entering classes by hand. They can check the timetable in a table before saving. The planner stores only class days and times, and the Calendar counts weekdays with classes as busy when it shows how many free days the group has.

On the Ideas tab, anyone can type a city into the Where box and use it for a trip idea, even if it’s missing from the planner’s list. Claude estimates travel time and prices for that city, and the owner can add it to the list for future trips.

<!-- attested 2026-12-10 sha256:5768e1b26bb4 -->

### Why next (my own words)

Once everyone could plan from their own airport, the next question was when we could actually go. Adding class schedules let us see which days the group had free without checking everyone’s timetable by hand. Being able to look up any city also meant we could see whether a new trip idea fit the time and money we had before adding it to the planner.

<!-- attested 2026-12-10 sha256:c94c49398ef4 -->
