# NightWatch Autonomous Security & Complexity Review Prompt

Inspect the candidate diff against NightWatch's anti-theater promotion contract:
1. Check for SonarQube JavaScript/Security rules (`S3776`, `S5852`, `S4036`, `S5443`, `S8707`, `S3504`).
2. Confirm no secrets, no local machine paths, no `.skip`/`.only` test weakening, and no edits to immutable `runs/shift-6h-proof/` shift logs.
3. Confirm clean offline/keyless degradation for Stage 03 clean-room judge runs (`npm run verify:cleanroom`).
