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
