# NightWatch - Autonomous Repository Steward

NightWatch is an autonomous Node.js repository steward engineered for unattended 6-hour shifts, safety-first patch verification, and auditable morning handovers.

## Architecture Flow
Pre-Flight Checks -> Hot-Spot Radar -> 6-Hour Endurance Loop -> Provider Fallback Chain -> Surgical Diff + Invariant Fuzzer -> SHA-256 Audit Manifest -> Unified Morning Report

## Canonical Commands
- npm test : Run full test suite
- npm run demo : Run dry-run demo (unified CLI + reports)
- npm run demo:live : Run offline live patch demo (real file fix + surgical diff)
- npm run shift:6h : Run 6-hour shift entrypoint

## Key Modules
- src/run-nightwatch.js : Canonical unified CLI entrypoint
- src/preflight.js : Pre-flight checks and live STATUS.md heartbeat
- src/provider-fallback.js : Ordered fallback chain (LLM -> Secondary -> Deterministic)
- src/live-demo-patch.js : Offline deterministic patcher and surgical diff verifier
- src/invariant-fuzzer.js : Property-based idempotency, null-safety, and sort fuzzer
- src/report-enhancer.js : Causal graph, side-by-side HTML diff, and reviewer Action Pack
- src/six-hour-guard.js : 6-hour budget window, checkpointing, and circuit breaker
- src/hotspot-radar.js, src/prefetch-worktree.js, src/quota-pacer.js : Fragility ranking, warm staging, and adaptive quota pacing
