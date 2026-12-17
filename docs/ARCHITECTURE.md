# NightWatch Architecture

## Pipeline Stages
1. **Sentinel & Stability Triage (`src/sentinel.js`, `src/triage.js`, `src/dep-graph.js`):** Checks quota headroom, detects intermittent failures (`FLAKY_TEST`), supports `git bisect`, computes import `fanIn`/`fanOut`, and queries SonarQube issues/Quality Gate status.
2. **Patch Racing & Self-Healing (`src/patcher.js`, `src/tirion-bridge.js`, `src/timeout-guard.js`):** Writes a targeted regression test first, enforces `AbortController` wall-clock timeouts, races candidate strategies using `@future-agi/omega-memory`, and isolates self-healing with a 2-attempt cap while protecting core files.
3. **Behavioral & Risk Verification (`src/canary.js`, `src/fuzz.js`, `src/proof.js`):** Runs baseline-vs-patched canary checks, adversarial/prototype-pollution probes, blast-radius classification (`SAFE_READY` vs. `HUMAN_REVIEW`), and `NIGHTWATCH_PROOF.md` generation.
4. **WAL & Morning Handover (`src/wal.js`, `src/chaos.js`, `src/quota-guard.js`, `src/briefing.js`, `src/shift.js`):** Protects state with SHA-256 WAL entries, atomic checkpoints, stale lock reclaim, 20% quota circuit breaking, and HTML/Markdown/WAV handover outputs.
