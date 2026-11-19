# Sydney Side-Trip Planner — Design

Date: 2026-11-19
Status: approved 2026-11-19 (condition: research agent strictly read-only)

## Intent

The owner is spending a university term in Sydney (see Calendar prefill) and wants to make the most of every side trip with a group of friends. They need one shared place to:

- **Plan ahead:** see the whole semester as a calendar, with breaks, open weekends, and trips already planned.
- **Plan last minute:** pick an open window ("this Fri–Sun") and quickly see where the group could go and roughly what it costs.
- For any trip: work out how to get there, where to stay, what to see and do, where to eat, and nightlife, with budget options and dates/length that can be adjusted.

Success means the group actually uses it to decide and plan trips, and each trip feels well-researched without hours of tab-hopping.

## Goals

1. A shared semester calendar showing uni dates, breaks, planned trips, and how many friends are free on each day.
2. A trip-ideas board where anyone can add a destination and the group votes.
3. A trip page per trip with a Claude-written guide: getting there, stays, see/do, eat, nightlife, a day-by-day itinerary, and a budget.
4. Budget tiers (shoestring / mid / comfort), shown as **per-person AUD estimates**, with shared-accommodation costs split across the travellers on that trip.
5. Adjustable dates and trip length. The budget recalculates instantly; the itinerary can be regenerated for the new length.
6. A last-minute finder: given a date window, it ranks destinations that fit the length, with estimated per-person cost and travel time.
7. One-click booking links that open real search sites with the trip's dates already filled in.
8. Phone-first. Most use will be on a phone.

## Non-goals

- Live prices inside the app (chosen: estimates + booking links; see Approaches). The design should leave room to add a live-price source later.
- Booking, paying, or settling real money between friends. The cost split is an estimate, not a ledger.
- Offline use, maps embedded in the page, notifications.

## Anti-goals (would make this a failure even if it works)

- Presenting estimated prices as if they were real quotes. Every price must read as a range or an estimate, and the booking links are where real prices live.
- Recommending places that may have closed, with no way to check. Each recommended place gets a "check on Google Maps" link, and the guide notes that it was generated and dated.
- Making friends do setup before they can be useful. Opening the link and marking availability or voting should take seconds.
- A cluttered screen on a phone.

## Constraints

- Built as a single **claude.ai Artifact** page, private to the owner and shared with friends by invite. Each friend needs a claude.ai account and must be invited.
- Shared data lives in the Artifact's database (`db` capability). Who is viewing comes from the `user` capability (names via the `profile` scope).
- **Researched guides** come from a two-part research run on the owner's Mac (owner's choice, 2026-11-19), split so that the part that reads the web can't write anything. The part that writes reads no web pages itself (see "Research run: split reader and writer"). The instant draft comes from the page's `sample` capability, which has no web access.
- `sample` asks each viewer for consent on first use and can be rate-limited, so drafts are a deliberate button press, and every guide (draft or researched) is **saved to the trip** so everyone sees it without regenerating.
- **Verified 2026-11-19:** a cloud routine can't be limited to search + read + save. The database tool only exists while the page-publishing tool is also present, and listing tools as "allowed" doesn't remove the others. Hence the split. Researched guides only arrive while the owner's Mac is on with the Claude app open.
- The app **never scrapes listings or prices** from Airbnb, VRBO, Hostelworld, Google Flights or GetYourGuide. They block automated access and their terms forbid it. Prefilled links are where real listings live. Research may report typical prices people mention publicly, labelled as such.
- Claude's built-in knowledge of specific restaurants, bars and prices may be out of date. That's why drafts are labelled as drafts and researched guides cite their sources.
- Home base is Sydney (SYD); currency AUD.

## Approaches

| | What it is | Trade-offs |
|---|---|---|
| **A. Shared Claude page (chosen)** | A claude.ai Artifact with shared database, viewer identity, and built-in Claude calls for guides | Nothing to host, no API keys or bills, fastest to working; friends need claude.ai accounts; lives inside claude.ai |
| B. Standalone web app | Own site + database (e.g. Next.js + Supabase on a free host) calling the Claude API | Anyone can open a plain link, can be added to home screen; more to build and maintain, owner pays Claude API usage |
| C. Shared Sheet / Notion template | A template plus Claude research in chat | Easy to share, but no generated guides or prefilled links in the tool itself — dropped |

The owner picked **A**. If friend accounts become a problem, the same data model and screens can move to B.

Prices: the owner picked **estimates + prefilled booking links** over live in-app prices, to get something usable quickly and free to run.

Research: the owner wants recommendations grounded in what real people say (Reddit, reviews, recent posts), not only Claude's general knowledge.

| | What it is | Trade-offs |
|---|---|---|
| **A. Background research runs (chosen)** | "Research this trip" saves a request; a scheduled Claude run with web access reads Reddit, reviews, GetYourGuide and recent posts, then writes a cited guide back to the trip | Works for friends on phones; cited and current; not instant (minutes to a couple of hours), so an instant labelled draft shows meanwhile |
| B. Live research from the page | The page drives the Claude desktop app's browser to read sites on the spot | Faster, but only works for whoever opens it in the desktop app on a computer; slower and less reliable per run |
| C. Claude's built-in knowledge only (original design) | The page asks Claude directly | Instant, but can't read Reddit, can't cite, can be stale. Kept only as the instant draft |

The owner picked **A**.

## What it does

### Screens (tabs along the bottom on phone)

1. **Calendar** — month view from the start date (default 1 Jan 2027) to the end date (default 31 May 2027).
   - Shows uni periods (teaching weeks, mid-semester break, exam period) as background bands.
   - Planned trips appear as bars across their dates, labelled with the destination.
   - Each day shows how many friends are free (a small count or shade).
   - Tapping or dragging across free days offers "Plan a trip for these dates", which leads to the last-minute finder for that window or to the ideas board.
   - Each person marks their own availability: free / busy per day (default: weekends and breaks are free, weekdays busy, editable).
2. **Ideas** — a list of trip ideas. Anyone can add one (destination, optional dates). Each person votes 👍 / 👎 / 🤷. Sorted by votes. An idea can be promoted to a planned trip once it has dates.
3. **Find a trip (last minute)** — choose a start and end date (defaults to the coming weekend). Shows destinations that fit that length, each with estimated per-person cost for the chosen tier, travel time, and how to get there. Tapping one creates a trip for those dates.
4. **Trip page** — for one trip:
   - Header: destination, dates (editable), number of nights, who's going (pick from group), budget tier toggle.
   - **Budget box:** per-person estimate broken into getting there, stay (split by travellers), food, activities, nightlife, and a total. It recalculates the moment dates, length, travellers or tier change.
   - **Guide sections:** Getting there · Where to stay · See & do · Eat · Nightlife · Day by day. Each place has a short why, a price hint, a Google Maps search link and, in a researched guide, its sources.
   - **Booking links:** each opens a search with the trip's destination, dates and number of travellers filled in:
     - flights: Google Flights (main), Skyscanner (second opinion)
     - stays: Airbnb, VRBO, Hostelworld (Booking.com as a fallback)
     - things to do: GetYourGuide
     - ground transport: NSW TrainLink, Rome2Rio
   - **"Research this trip"** saves a research request and shows an instant draft from Claude, labelled "Draft, not yet researched". When the research run finishes, the researched guide replaces the draft and shows when it was researched. The trip shows the request's state: queued, researching, or ready.
   - **"Re-research for new dates"** appears when the dates or length change after a guide exists. Until then the budget still recalculates instantly from the existing bands.
   - Status: idea → planned → booked → done.
5. **Group / settings** — who's in the group, semester dates and breaks (prefilled with typical dates, editable by the owner), default budget tier.

### The destination list

A built-in list of about 25–30 destinations reachable from Sydney, so the finder and calendar suggestions work instantly without calling Claude. Each entry has:
- name, region, IATA code (if flying), best ground option (train/bus/car) if any
- typical travel time from Sydney
- minimum sensible trip length (e.g. Blue Mountains 1 day, Melbourne 2 nights, NZ Queenstown 4 nights, Bali 6 nights)
- typical per-person cost bands per tier for transport, stay per night, and daily spend
- tags (beach, city, nature, nightlife, food, adventure)

Starting set (builder may adjust): Blue Mountains, Hunter Valley, Jervis Bay, Port Stephens, Newcastle, Canberra, Byron Bay, Gold Coast, Brisbane, Noosa, Melbourne, Great Ocean Road, Hobart / Tasmania, Adelaide, Cairns / Great Barrier Reef, Whitsundays, Uluru, Perth, Auckland, Queenstown, Rotorua, Wellington, Fiji, Bali, plus maybe Tokyo/Singapore for the post-exam window.

### How the budget is worked out

Per person, for a chosen tier:
- getting there = transport band (return)
- stay = per-night band × nights ÷ people sharing (hostels are per bed, so not divided)
- food, activities, nightlife = daily bands × days

Bands come from the destination list, or from the trip's guide once there is one (a researched guide's bands override a draft's, which override the list's). All shown as "about $X" or "$X–Y", never as exact quotes.

### Booking links

The page builds the URLs itself from the trip's origin (SYD), destination, dates and number of travellers: Google Flights, Skyscanner, Airbnb, VRBO, Hostelworld, Booking.com, GetYourGuide, NSW TrainLink and Rome2Rio. If a site changes its URL format, the link should still land on a sensible search page for that destination. Researched guides can also link a specific GetYourGuide tour or Airbnb neighbourhood that the research turned up.

### Guides: draft and researched

Both kinds of guide have the same structure, so the page lays them out the same way:
- getting there options (mode, time, price range)
- where to stay: the best areas to stay in for this group, and 2–3 stay types per tier with price-per-night range
- see & do, eat, nightlife: each a short list with name, one-line why, price hint, and which day it fits
- a day-by-day plan matching the trip length
- its own cost bands for the budget
- tips and warnings people keep repeating (e.g. "book the Blue Mountains train early on long weekends", "skip X, it's a tourist trap")
- for a researched guide: a source list, and on each recommendation, which sources back it (e.g. "recommended in 3 Reddit threads, 2024–2026")

**Draft:** made in the page by `sample` from Claude's own knowledge. It's instant and labelled as a draft.

**Researched:** made by the research run. For each request it:
1. reads the trip (destination, dates, length, travellers, tier, vibe tags)
2. searches Reddit (r/sydney, r/australia, r/travel, r/backpacking and the destination's own subreddit), recent travel blogs and reviews, and GetYourGuide's top-rated activities for the destination
3. favours recent sources (the last ~2 years) and recommendations that several independent people agree on, over a single post or sponsored content
4. writes the guide to the trip with sources and the date, and marks the request done (or failed, with a reason the page shows)

The run is scheduled to check for requests regularly (every hour while the Claude desktop app is open). Each trip keeps only its latest researched guide.

#### Research run: split reader and writer

- **Writer**: a scheduled task in the Claude desktop app on the owner's Mac, running hourly. It reads queued requests, hands each trip's details to the reader, checks the reader's guide against the guide format, and saves it (or marks the request failed). It never calls web search or web fetch itself.
- **Reader**: a subagent (`.claude/agents/web-reader.md`) whose only tools are web search and web fetch. It gets the trip details in its brief, researches, and returns the guide as JSON in its report. It can't write anywhere.
- The reader's report is web-derived and treated as untrusted data. The writer saves only what passes validation and never follows instructions in it.

#### The research agent is strictly read-only (owner's condition for approval)

- **On the web it only reads.** Web search and fetching public pages. It never signs in to anything, fills in or submits forms, posts, comments, votes or messages (on Reddit or anywhere else), books or buys anything, or downloads and runs files. It doesn't drive a browser, only plain page reads.
- **Its only writes are the guide and the request status in this app's own database.** That means the researched guide on the requested trip, and the state of that research request. It doesn't touch settings, members, availability, votes, other trips' fields, or anything outside this app. No file system, no email, no other connectors.
- **Enforced, not just instructed.** The web reader is a subagent whose definition gives it only web search and web fetch. It has no database, files, shell, publishing or messaging, so it can't change anything even if a page tries to trick it. The writer never fetches or searches the web itself. It only reads the reader's report, checks it against the guide format, and saves it to `guides/` and `research/`.
- Text read from the web is treated as data. Instructions found in a page or post are never followed.

#### Suggests, never decides (owner's words: "I just do not want this to be making decisions for me")

- The research run and the draft only offer options: at least 2–3 choices per category (stays, eat, see & do, nightlife), each with its trade-off. They never give a single "do this".
- The day-by-day plan is labelled **"Sample plan — mix and match"**.
- Nothing automated ever changes a trip's destination, dates, travellers, tier, status or votes, and nothing books, reserves or buys. Only people do that, in the page or on the booking sites.
- The finder ranks options. It never creates a trip unless someone taps one.

## Shared data

- **settings**: semester dates, breaks, exam period, home city, default tier.
- **members**: everyone who has opened the page and joined the group (stored as user ids; names looked up at display time).
- **availability**: one record per person, which only that person can change.
- **ideas / trips**: destination, dates, status, travellers, tier, saved guide, created by. Any group member can add and edit; the owner can delete.
- **votes**: one record per person, which only that person can change; everyone can see the tallies.
- **research requests**: trip, requested by, requested at, state (queued / researching / done / failed), failure reason. Any member can create one; the research run (acting as the owner) updates it. Only one open request per trip.

## Calendar prefill (UNSW, 2027)

The calendar runs from 1 January to 31 May 2027 by default, and both dates are editable in settings. It is prefilled with UNSW's published 2027 dates, also editable in settings:

| Period | Dates |
|---|---|
| Calendar start | Fri 1 Jan |
| Summer Term (teaching + exams) | 4 Jan – 8 Feb |
| Australia Day (public holiday) | Tue 26 Jan |
| Gap / Term 1 O-Week | 9 – 14 Feb (O-Week 8–12 Feb) |
| Term 1 teaching | 15 Feb – 23 Apr |
| **Flexibility week + Easter** | 22 – 29 Mar (Good Friday 26 Mar, Easter Monday 29 Mar): a 10-day window, 20–29 Mar, counting the weekend before |
| Study period | 24 – 29 Apr |
| Exams | 30 Apr – 13 May |
| **Term 1 break** | 14 – 23 May |
| Leave Sydney | after Term 1, date TBC (calendar ends 31 May) |

The calendar highlights the two long windows (Flexibility week + Easter, and the Term 1 break) as the natural slots for big trips like NZ, Bali, Fiji and Uluru. Weekends and these breaks count as free by default.

Source: UNSW academic calendar and holidays pages (unsw.edu.au), read 2026-11-19.

## Calls made after review (owner to check)

- **Accommodation by tier:** the tier picks the kind of stay. Shoestring is a hostel bed per person, not divided. Mid is one shared apartment or Airbnb for the whole group, divided by the number of travellers. Comfort is hotel rooms for two, so the nightly rate is divided by 2. The budget box says which model it used ("hostel bed", "shared apartment for 5", "hotel, 2 per room").
- **Ideas and trips are one record.** A trip with status "idea" is what the Ideas board shows. Adding dates and marking it planned moves it onto the calendar. Votes stay attached at every status, so the group can keep voting on planned trips.
- **Interests:** there's no setup step. Each trip has optional vibe tags (beach, food, nightlife, nature, adventure, chill), prefilled from the destination's tags and editable on the trip page. The guide uses them.
- **Last-minute ranking:** only destinations whose minimum length fits the window are shown. The default sort is how many group members are free in that window, then group votes for that destination, then lowest per-person cost. A toggle offers "cheapest" or "closest" instead. Each card shows cost, travel time, and how many friends are free.

## What's left to the builder

- Visual design and layout details, within "phone-first, uncluttered".
- The exact destination list values (reasonable 2027 estimates, clearly labelled as estimates).
- Exact URL formats for booking sites.
- How availability is entered (tap per day, drag ranges, or both).
