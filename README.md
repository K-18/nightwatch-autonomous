# NightWatch — Autonomous Overnight Repository & Quality Steward

NightWatch is a local-first, self-healing repository maintenance system built in Node.js with Write-Ahead Log (WAL) crash recovery, `@future-agi/omega-memory` episodic/pattern/feedback channels, counterfactual patch racing, shadow canary A/B replay, adversarial input checks, and morning handover reporting.

## AI Tools & Models Used
- **Tirion** CLI / agent workflows for patch synthesis and verification.
- **Google Gemini** for architecture design, code generation, and test authoring.

## Key Commands
- `npm test` — Run all `node:test` suites.
- `npm run shift` — Run an end-to-end shift and generate morning handover artifacts.
- `npm run test:chaos` — Run the deterministic pull-the-plug crash and recovery test.
- `npm run verify-ledger` — Verify SHA-256 hash-chain integrity of the WAL ledger.
- `npm run sync-feedback` — Record human merge/reject feedback to tune risk thresholds.
- `npm run demo` — Generate a dry-run preview handover bundle.
