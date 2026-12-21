# NightWatch Security Audit Prompt (Headless Tirion)

Audit the target module strictly inside an isolated git worktree under `AGENTS.md` and `.nightwatch.json`.

1. Probe path normalization, parent traversal (`../`), case-folded protected prefixes, and non-finite numeric budgets (`NaN`, `Infinity`, negative offsets).
2. Write a failing regression test first; fix only the target module without weakening Sonar rules or modifying `.github/workflows/`.
3. Keep diff <= 120 lines and verify with `npm test` + `tirion secrets scan`.