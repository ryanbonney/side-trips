# Research runner — findings (Task 0, 2026-11-19)

Probe artifact: https://claude.ai/artifact/V7mgbyV5Z26YiY8h61LHCK (throwaway; delete when owner OKs)
Probe routine: https://claude.ai/code/routines/trig_019ts6iubQYN5JaFvB8u7Yfy (disabled; delete from that page)

What we found about cloud routines:
1. `allowed_tools` alone does **not** restrict tools. The run still had Bash, Write, Edit, Artifact, Agent and others.
2. `disallowed_tools` does remove tools.
3. `ArtifactData` (database) disappears when `Artifact` (publish/delete pages) is disallowed. With only `Artifact` left in, the run had exactly Artifact, ToolSearch, ArtifactData, WebFetch, WebSearch, and a db write from the cloud worked.
4. So a cloud job that can save to the database can also publish or delete pages. That doesn't meet the owner's "strictly read-only" condition.
5. A web-only cloud job can't hand back a full guide. The run log cuts each message off at about 2,000 characters, and chunked output was unreliable.

Owner's decision: split the job in two, both on the Mac (see plan Task 11).
- Reader: a subagent whose only tools are WebSearch and WebFetch, enforced by its agent definition.
- Writer: a desktop scheduled task. It doesn't use web tools, it validates the reader's guide with `research/validate.mjs`, and it writes only `research/*` and `guides/*`.

## Published planner (Task 10, 2026-11-20)
Artifact: https://claude.ai/artifact/CvABQpKBoicLsjddsw3FDS
- `settings/main` seeded with the UNSW 2027 calendar.
- Checked at the 'interact' level (a friend): writes to `guides/`, `settings/` and another person's `votes/` are refused, and a write to `trips/` is allowed. Checked at the 'view' level: settings are readable.
- The page wasn't clicked through as a signed-in viewer here, because the built-in browser isn't signed in to claude.ai. The owner should do a first pass: Join, mark a day, add an idea, vote, open the trip, tap Research.

## Research run (Task 11, 2026-11-20) — BLOCKED at verification
- Reader: `.claude/agents/web-reader.md` (tools: WebSearch, WebFetch; model: sonnet). Body = `research/reader-brief.md`.
- Writer: scheduled task `trip-research-writer` (hourly, `0 * * * *`), prompt = `research/writer-task.md`. Currently **disabled**.
- Validator: `node research/validate.mjs <file> <start> <end> <travellers> <tier>`; `--clean <file>` deletes inside `research/out/` only.
- The scheduled-task tool has no field for a working folder or tool/permission restrictions. The task took the creating session's folder, `<another project folder>`, where the project-level `web-reader` agent doesn't exist. It must be re-created from a session whose primary folder is this project (or its folder changed in the app) before it can run.
- Writer tool limits are instructions in the prompt only, not enforced. In the test run the writer used `grep` via Bash (the prompt allows only validate.mjs).
