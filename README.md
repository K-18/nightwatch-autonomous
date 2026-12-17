# NightWatch - Autonomous Repository Steward

NightWatch is an overnight developer crew built for the WeMakeDevs Night Shift hackathon. It runs a crash-safe, unattended shift that finds code issues, hands fixes from an Omega triage agent to a Tirion patch agent, checks the SonarQube quality gate on main without weakening rules, and leaves a plain-English morning handover when you wake up.

## What Happened While You Slept (4-Step Handoff)
1. omega-triage (Agent 1 - Omega): Scans target files/issues and emits a structured triage brief.
2. tirion-patch (Agent 2 - Tirion): Receives the brief, applies a surgical fix, and records the branch/diff.
3. sonarqube-gate: Verifies the SonarQube quality gate on main (rules weakened: false).
4. morning-handover: Writes MORNING_HANDOVER.md, morning-report.html, and a signed SHA-256 audit manifest.

## Pull-the-Plug Crash Recovery
Every step is persisted atomically (tmp write + rename) to runs/<shiftId>/checkpoint.json alongside a timestamped runs/<shiftId>/shift.log. If the process is killed mid-shift and restarted with autoResume: true, completed steps are skipped and execution resumes at the exact next step.

## Canonical Commands
- npm test : Run full test suite
- npm run demo : Run unified CLI dry-run demo and generate reports
- npm run demo:live : Run offline deterministic patch demo (real file fix + surgical diff)
- npm run shift:6h : Run 6-hour shift entrypoint

## Key Modules
- src/pull-the-plug.js : Atomic checkpointing, persistent runs/ ledger, and auto-resume
- src/agent-handoff.js : 2-agent Omega -> Tirion -> SonarQube -> Morning Handover pipeline
- src/run-nightwatch.js : Unified CLI entrypoint (preflight, heartbeat, fallback chain, Action Pack)
- src/preflight.js : Pre-flight checks and live STATUS.md heartbeat
- src/provider-fallback.js : Ordered fallback chain (LLM -> Secondary -> Deterministic)
- src/loophole-hardening.js : Rollback-safe patch guard, shift lock, and SHA-256 digests
- src/invariant-fuzzer.js : Property-based idempotency, null-safety, and sort invariant fuzzer
- src/report-enhancer.js : Causal chain, side-by-side HTML diff, and reviewer Action Pack
