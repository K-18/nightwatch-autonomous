# NightWatch Autonomous — Tirion Agent Workspace Contract

This repository (`K-18/nightwatch-autonomous`) is governed by an autonomous **Omega v1.5.0 + Tirion + SonarQube Cloud** SRE loop. Every Tirion session operating on this codebase MUST obey these invariants.

## Non-Negotiable Quality, Anti-Cheat & Security Invariants
1. **Zero SonarQube Regressions (`Gate=OK`, `0` Open Issues):** Never weaken SonarQube Cloud quality gates, suppress rules with `NOSONAR`, or introduce cognitive complexity (`S3776`), regex backtracking (`S5852`), raw `PATH` binary spawns (`S4036`), `os.tmpdir()` hotspots (`S5443`), or `var` declarations (`S3504`).
2. **Least-Privilege Hosted SonarQube MCP (`sonarqube_ci`):** Headless runs operate under `--prompt-permission-mode fail-on-ask` with ONLY read-only Sonar MCP tools allowed (`get_project_quality_gate_status`, `search_sonar_issues_in_projects`). Issue/hotspot mutation tools (`change_sonar_issue_status`, `change_security_hotspot_status`) are mechanically withheld so no agent can fake a green gate. Leave `TIRION_VORTEX_*` unset on Free-plan orgs.
3. **Test-Seal Integrity:** Never delete, skip (`.skip`), isolate (`.only`), or weaken assertions in `test/*.test.js` to make a build pass.
4. **Isolated Worktree & Diff-Budget Guardrails:** Keep patches surgical and confined to the assigned task scope; obey `.nightwatch.json` policy boundaries.
5. **Immutable 6.28h Shift Artifacts:** NEVER modify raw sealed overnight proof logs (`runs/shift-6h-proof/shift.log`, `telemetry.jsonl`, `omega-promotion-ledger.jsonl`, `omega-trajectdb.jsonl`).
6. **Zero Secrets & Zero Orphans:** Never write tokens or local machine paths into tracked files; pass `tirion secrets scan --format json --no-progress` and `npm run verify:arch`.

## Required Verification Sequence
1. Run `node --check <changed-files>`.
2. Run targeted `node --test <relevant-tests>`, `npm run verify:arch`, and `npm run verify:anticheat`.
3. Poll SonarQube Cloud Quality Gate (`OK`, `0` open issues) before sealing any commit.
