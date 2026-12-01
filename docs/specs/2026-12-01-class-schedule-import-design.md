# Class Schedule Import — Design

Date: 2026-12-01
Status: approved 2026-12-01
Builds on: `2026-11-30-shareable-planner-design.md` (applies to every planner, Sydney included)

## Intent

Each person imports their own weekly class timetable, so the planner knows which days they actually have class. Days with class count as busy and class-free weekdays count as free. That way a free Friday shows up for the group as a long-weekend chance. The owner wants every way in: a calendar file, a screenshot, or typing classes by hand.

## Goals

1. **Three ways in, one review step.** Each one ends in the same editable table of classes (day, start, end), which the person checks before anything is saved. That keeps "suggests, never decides".
   - **Calendar file (.ics):** e.g. a uni timetable export. It's read in the page, with no Claude involved.
   - **Screenshot or photo of a timetable:** Claude reads the image and fills the table.
   - **By hand:** add rows (day + start + end).
2. **Free days follow the timetable.** Within the planner's teaching weeks, a weekday with one or more classes is busy by default, and a weekday with none is free by default. Breaks and holidays stay free, exams stay busy, and weekends are unchanged. Anything a person marks by hand on the calendar still wins.
3. **The group sees the effect, not the details.** Free-day counts and the Calendar reflect everyone's timetables. Only class days and times are stored, never class names, rooms or teachers.

## Non-goals

- PDFs read directly. The screenshot path takes images; a PDF timetable needs a screenshot of it. The page says so.
- Hour-level planning (e.g. "free after 2pm Friday"). Free/busy stays per day.
- Fortnightly or one-off class patterns beyond simple weekly repeats. An .ics with odd patterns is reduced to "which weekdays have class", shown in the review table for correction.
- Syncing with a live calendar. Importing is one-off, and you can re-import any time.

## Anti-goals

- Saving anything Claude read from a screenshot without the person seeing and confirming it.
- Showing friends anyone's class names or details.
- A timetable silently overriding days someone marked by hand.

## What changes

- **Data:** `schedules/<uid>` holds `{ classes: [{ day: 'mon'…'sun', start: 'HH:MM', end: 'HH:MM' }] (≤ 40), source: 'ics'|'image'|'manual', updatedAt }`. Rules: read view, write owner on `schedules`, plus `schedules/{self}` write interact, so people can only write their own. Every value is validated, and times must have `end > start`.
- **Which days count as "teaching weeks":** days inside a planner period of kind `teaching`. If the planner has no teaching periods (common in new copies), every day from the planner start to end outside breaks, holidays and exams.
- **Free-day rule:** this replaces `isFreeByDefault(date, periods)` for a member with `freeByDefault(date, periods, schedule)`. Without a schedule the result is the same as today.
- **Group → My details → "My class schedule" card:**
  - A summary like "Classes Mon, Tue, Thu · Fri free".
  - Buttons: Import calendar file / Read a screenshot / Add classes by hand.
  - The review table (edit, add or remove rows), with Save and Remove schedule.
  - The screenshot button only shows where Claude can read images. Otherwise a note points to the other two options.
- **Calendar:** your own days reflect your timetable, and group counts include everyone's. The "Mark my days" overrides still work on top.
- **Capability:** `sample` becomes `{ images: true }`. The Sydney planner and the test copy are republished, and HANDOFF.md's capabilities are updated.
- **.ics parsing (pure, tested):**
  - Reads VEVENTs, unfolding folded lines.
  - Takes the weekday and wall-clock start and end from DTSTART and DTEND, and BYDAY from a weekly RRULE.
  - Merges duplicates.
  - Ignores all-day events and anything over 12 hours.
  - Caps the input at 2 MB and the result at 40 classes.
- **Screenshot path:** `sample.json` with the image and a strict schema prompt. The result is validated like the other paths, invalid rows are dropped and counted ("2 rows couldn't be read").

## Also: suggest a trip to any city (owner request, 2026-12-01)

On Ideas (and "Suggest something else"), the Where field becomes a type-to-search box. It matches the planner's places as you type, and if nothing matches it offers **Use "<what you typed>"**.

- **Who can:** any member, not just the owner. The place lives on that trip, not on the planner's places list (which stays owner-only).
- **What's stored:** the trip gets `place: { name ≤ 80, region ≤ 80, searchName ≤ 120, iata?, ground?, travelMins?, minNights?, bands? }` and `destId: 'custom'`. It's validated like other destinations, with the travel and price fields optional.
- **Estimates:** when Claude is available, it's asked once for that city's details (airport code, travel time from the planner's home, price bands in the planner currency), using the same untrusted-input validation as place suggestions. The person sees the result before the trip is created. Without Claude, or if the answer is unusable, the trip is created with just the name. The budget box then says "No estimate yet — see the booking links", and links still work from the name.
- **Everywhere else:** trip pages, the calendar, the Trips list, votes and alternatives treat a custom place like any other. The Find tab still only ranks the planner's places list.
- **Owner extra:** on a custom-place trip, the owner sees **Add to places**, which copies it into the planner's list (only if it has full estimates).
- **Safety:** typed text is shown as text only, and goes into booking and map searches only via URL encoding.

## Calls made (owner to check)

- Custom places are per trip, so friends can add them without being able to change the shared places list.
- Without Claude, a custom place has no price estimate; booking links still work.


- Class-free weekdays during teaching weeks count as free by default. People can still mark them busy.
- Only class days and times are stored, not names, for privacy and simplicity.
- PDFs need a screenshot rather than being read directly.

## Left to the builder

- Exact layout of the review table, within phone-first.
- The screenshot prompt wording.
