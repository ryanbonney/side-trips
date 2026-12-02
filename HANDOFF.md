# Side Trips: sharing your own copy

Hi! This is a small trip planner for you and your friends. You pick the dates everyone is free, vote on places, and plan trips together. Here is how to get your own copy running.

## What you need

- You'll need a claude.ai account; so will your friends.
- The single file `side-trips.html` that came with this message.

## Setting it up

1. Ask Claude to publish `side-trips.html` as an artifact. Paste in the settings below when it asks for capabilities (or just say "use the capabilities in HANDOFF.md").
2. Whoever publishes it is the owner. Open the page and a short setup page appears: your name, your home city, your dates, and a few places to start with.
3. Finish setup. Your planner is now ready.
4. Press Share and invite friends as Contributors. Contributors can mark their free days, vote, and add trip ideas. Viewers can only look.

## What is different in a copy

Copies don't have the hourly researched guides that the original has. Instead, each trip gets a quick draft guide written by Claude when you ask, plus booking links for flights, stays and things to do. Prices are estimates, not quotes.

Friends can also import their class timetable on the Group tab, and trips can be suggested to any city.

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
