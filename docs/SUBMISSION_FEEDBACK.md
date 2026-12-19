# Tirion & Omega Feedback (Night Shift Hackathon)

## What Worked Well
- **Omega v1.5.0 (`@future-agi/omega-core`, `@future-agi/omega-memory`):** `createOmega({ tools, journal })` + `defineWorkflow` + `toolStep` + `FileWorkflowRunStore` (AES-256-GCM encrypted persistence) + `createWorkflowCheckpointer({ store, durability: 'sync' })` cleanly persisted intra-cycle step outputs and allowed step-level resume with zero repeated completed steps.
- **Sequential `toolStep` Handoff Envelope:** Passing the previous step's persisted `toolResult` (`{ id, name, ok, content, metadata, callId }`) into the next step, including across `app.resumeWorkflow(...)`, enabled strictly typed inter-agent contracts (`nightwatch-handoff-v1`) with zero mutable closure coupling.
- **Tirion CLI (`tirion --prompt`) + SonarCloud:** Running Tirion headlessly inside isolated git worktrees kept `main` untouched while SonarCloud's automatic analysis enforced zero-issue quality gates without weakening rules.

## What Broke / Friction Encountered (Reproducible on v1.5.0 / Windows)
1. **`@future-agi/omega-memory` v1.5.0 `FileMemoryStore` throws `EPERM` on Windows (`memory.js:456`):** Without Windows Developer Mode enabled, `FileMemoryStore` fails when creating symlink-based lockfiles. We caught `EPERM` and fell back to `InMemoryMemoryStore` paired with atomic JSON snapshot persistence (`src/omega-crew/memory.js`).
2. **`@future-agi/omega-core` v1.5.0 `app.resumeWorkflow(...)` does not flush resumed runs to `FileWorkflowRunStore`:** Even when `threadId` and `checkpointer` are passed into `resumeWorkflow(...)`, the on-disk store retains the prior `failed` record unless the caller explicitly invokes `store.save(...)` after resume completes (`src/omega-crew/workflow.js`).
3. **`FileWorkflowRunStore.listByThread()` ordering & `workflowRunRecord` keying:** `listByThread` returns newest-first via `newestWorkflowThreadRuns`, while `save()` keys records by `input.run.id` (which changes on resume) and exposes checkpoints under `rec.run.checkpoints` / `rec.run.steps`. Documenting this record schema and sort order explicitly in TypeScript/JSDoc would prevent subtle resume bugs.
4. **Strict `tool()` schema defaults & journal warnings:** `tool()` defaults to `additionalProperties: false` when `inputSchema` is omitted, rejecting workflow payloads that carry extra keys (`cycle`, `callId`, prior `toolResult`). Also, omitting `journal` on `createOmega({ tools, journal })` emits Node process warning `OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT`; surfacing a one-line recipe showing `workflowRunStoreToolJournal(store, threadId)` directly on `createOmega` would save hours.

## What Is Missing / Feature Requests
- **Windows-safe lockfile fallback in `@future-agi/omega-memory`:** Use atomic `fs.open(..., 'wx')` lockfiles instead of symlinks on `win32` (or fall back automatically on `EPERM`).
- **Auto-commit on `app.resumeWorkflow`:** Persist the resumed workflow run and updated `status` directly through the supplied `checkpointer` so crash-after-resume never re-runs finished cycles.
- **Structured `--json-receipt` flag in Tirion CLI:** Emit a machine-readable JSON summary (touched files, model ID, context-trimming telemetry, exit status) directly to a file path so autonomous orchestrators do not need to parse CLI stdout.
