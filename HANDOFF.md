# Side Trips: sharing your own copy

Hi! This is a small trip planner for you and your friends. You pick the dates everyone is free, vote on places, and plan trips together. Here is how to get your own copy running.

## What you need

- You'll need a claude.ai account; so will your friends.
- The single file `side-trips.html`, from the `share/` folder of https://github.com/ryanbonney/side-trips (or the one that came with this message).

## Setting it up

1. Ask Claude to publish `side-trips.html` as an artifact. Paste in the settings below when it asks for capabilities (or just say "use the capabilities in HANDOFF.md").
2. Whoever publishes it is the owner. Open the page and a short setup page appears: your name, your home city, your dates, and a few places to start with.
3. Finish setup. Your planner is now ready.
4. Press Share and invite friends as Contributors. Contributors can mark their free days, vote, say whether they're going, and add trip ideas. A trip can only be changed by the person who suggested it; the owner can remove any trip but not edit it. Viewers can only look.

## What is different in a copy

Out of the box, a copy has no researched guides. Each trip gets a quick draft guide written by Claude when you ask, plus booking links for flights, stays and things to do. Prices are estimates, not quotes.

Friends can also import their class timetable on the Group tab, and trips can be suggested to any city.

The Find tab shows a map of places around your home city, and every place gets a picture for its kind of trip (beach, city, food and so on). Places get a map pin when setup or Claude can find their position; places added before this version show without a pin.

If you want researched guides (built from Reddit, reviews and travel blogs), the owner can set up the research job below. It's optional. The setup page asks which you want, and the owner can change it later under Group, Planner settings.

## Optional: researched guides

The research job runs on the owner's computer, about once an hour. When someone taps Research on a trip, the next run reads the web and saves a guide to that trip.

Good to know first:
- It uses the owner's Claude usage. Each guide takes a number of web searches and page reads.
- It only runs while the owner's computer is awake and the Claude desktop app is open. A guide can take up to an hour to appear.
- It is split in two. A web reader that can only search and read pages, and a saver that can't use the web. A guard file blocks the saver from anything except saving guides and request status to your one planner. It can't change trips, dates, votes or people.

What the owner needs:
- The Claude desktop app with Claude Code, on a Mac or PC.
- Node.js 20 or newer.
- The Side Trips project folder: clone https://github.com/ryanbonney/side-trips. It isn't inside `side-trips.html`.

Steps:
1. Put the Side Trips folder somewhere on your computer and start a Claude Code session in it.
2. Ask Claude: "What is the database slug of my planner?" and give it your planner's link (`https://claude.ai/artifact/...`). The slug is a long code like `1a2b3c4d-....`.
3. Point the job at your planner and print its instructions (put in your own link and slug):

   ```bash
   node research/setup-planner.mjs https://claude.ai/artifact/YOUR-LINK YOUR-SLUG
   ```

4. Check that everything passes:

   ```bash
   npm test
   ```

5. Ask Claude: "Create an hourly scheduled task called trip-research-writer with the prompt printed by `node research/setup-planner.mjs`, and leave it off."
6. Open that task's page, click Edit, and set its folder to the `research/runner` folder inside Side Trips. Save it, still off. This step matters: the guard only works in that folder.
7. In your planner, choose "I’ll run my own research job" under Researched guides. It's on the setup page, and later under Group, Planner settings. The Research button then appears on trips.
8. Test it once. Tap Research on one trip, then press Run now on the task. A guide should appear on that trip, and `research/runner/guard.log` lists every action the job tried and whether it was blocked. If the run says "guard is off, nothing done", the folder in step 6 is wrong.
9. When the test works, switch the task on.

## Capabilities (exact settings)

```json
{
  "db": {
    "rules": [
      {
        "path": "settings",
        "read": "view",
        "write": "admin"
      },
      {
        "path": "members",
        "read": "view",
        "write": "owner"
      },
      {
        "path": "members/{self}",
        "read": "view",
        "write": "interact"
      },
      {
        "path": "availability",
        "read": "view",
        "write": "owner"
      },
      {
        "path": "availability/{self}",
        "read": "view",
        "write": "interact"
      },
      {
        "path": "votes",
        "read": "view",
        "write": "owner"
      },
      {
        "path": "votes/{self}",
        "read": "view",
        "write": "interact"
      },
      {
        "path": "trips",
        "read": "view",
        "write": "owner"
      },
      {
        "path": "plans",
        "read": "view",
        "write": "owner"
      },
      {
        "path": "plans/{self}",
        "read": "view",
        "write": "interact"
      },
      {
        "path": "going",
        "read": "view",
        "write": "owner"
      },
      {
        "path": "going/{self}",
        "read": "view",
        "write": "interact"
      },
      {
        "path": "research",
        "read": "view",
        "write": "interact"
      },
      {
        "path": "guides",
        "read": "view",
        "write": "owner"
      },
      {
        "path": "destinations",
        "read": "view",
        "write": "owner"
      },
      {
        "path": "alts",
        "read": "view",
        "write": "owner"
      },
      {
        "path": "alts/{self}",
        "read": "view",
        "write": "interact"
      },
      {
        "path": "backs",
        "read": "view",
        "write": "owner"
      },
      {
        "path": "backs/{self}",
        "read": "view",
        "write": "interact"
      },
      {
        "path": "schedules",
        "read": "view",
        "write": "owner"
      },
      {
        "path": "schedules/{self}",
        "read": "view",
        "write": "interact"
      }
    ]
  },
  "user": {
    "scopes": [
      "profile"
    ]
  },
  "sample": {
    "images": true
  }
}
```
