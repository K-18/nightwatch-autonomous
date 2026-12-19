# Nightwatch Autonomous Architecture

## Native Omega v1.5.0 5-Agent Crew (`src/omega-crew/`, `scripts/run-6h-shift.mjs`)

Every overnight cycle executes natively through `@future-agi/omega-core` (`createOmega({ tools, journal })`, `defineWorkflow`, `toolStep`, `FileWorkflowRunStore`, `FileDurableRunStore`, `workflowRunStoreToolJournal`) and `@future-agi/omega-memory`:

```text
sonar_scout (Agent 1)
  -> polls live SonarCloud Quality Gate + target repo git status
  -> emits nightwatch-handoff-v1 payload
omega_memory_triage (Agent 2)
  -> deduplicates shift signals via OmegaCrewMemory (FileMemoryStore with win32 EPERM fallback)
  -> appends memStats to handoff
tirion_fixer (Agent 3)
  -> runs headless Tirion CLI code synthesis in isolated git worktrees on scheduled repair cycles
  -> appends liveRepair telemetry to handoff
worktree_sonar_verifier (Agent 4)
  -> enforces SHA-256 test-seal integrity, diff-budget scope guardrails, and night-crew checks
  -> appends nightCrew + tirion verdicts to handoff
ollie_reporter (Agent 5)
  -> verifies all upstream contract fields (fails closed with HANDOFF_CONTRACT_VIOLATION if missing)
  -> seals ok=true ONLY when sonarLive.ok && nightCrew.ok && tirion.ok
```

## 3-Tier State Authority & Crash-Recovery Precedence (`src/omega-crew/state-authority.js`)

| Tier | Store | Scope | Conflict / Torn-Write / Clock-Skew Precedence |
| :--- | :--- | :--- | :--- |
| **Tier 1** | `FileWorkflowRunStore` (`omega-workflow-runs.json`, AES-256-GCM) | Intra-cycle step checkpoints & persisted `nightwatch-handoff-v1` outputs | Authoritative within a cycle (`listByThread()[0]` newest-first). Resumed runs are explicitly sealed via `store.save(...)`. Tampered/corrupt ciphertext fails closed (`CORRUPT_WORKFLOW_STORE`). |
| **Tier 2** | `FileDurableRunStore` (`omega-durable-runs.json`) | Shift lifecycle, `omegaDurableRunId`, and durably sealed `completedCycles` | Authoritative across cycles. On restart (zero flags required), overrides missing, corrupt, or split-brain `checkpoint.json`, including Cycle-1 kills where `completedCycles` is empty. |
| **Tier 3** | `checkpoint.json` & `telemetry.jsonl` | Derived read-model projections for Morning Handover & Observatory UI | Reconciled atomically from Tier 2 on every boot (`writeJsonAtomic`). `appendTelemetryIdempotent` skips duplicate cycle numbers and ignores torn trailing lines after hard kills. |

## Supporting Guardrail & Handover Subsystems
1. **Sentinel & Stability Triage (`src/sentinel.js`, `src/triage.js`, `src/dep-graph.js`):** Checks quota headroom, detects intermittent failures (`FLAKY_TEST`), computes import `fanIn`/`fanOut`, and queries SonarCloud issues and Quality Gate status.
2. **Isolated Worktree Patching (`src/tirion-runner.js`, `src/targeted-test-runner.js`, `src/pr-gate.js`):** Executes Tirion patches inside `.nightwatch-worktrees/`, verifies SHA-256 test seals and diff budgets, runs blast-radius targeted tests, and gates PR readiness against SonarCloud.
3. **WAL, Pull-the-Plug & Morning Handover (`src/wal.js`, `src/pull-the-plug.js`, `scripts/generate-morning-handover.mjs`):** Enforces cryptographic WAL verification, automated `SIGKILL` recovery proofs, Active-Work vs. Watch-Wait time accounting, and 5-surface morning handovers (Markdown, JSON, Email HTML, Slack payload, Observatory UI).
