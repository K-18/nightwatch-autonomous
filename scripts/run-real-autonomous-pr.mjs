import { runRealAutonomousPR } from '../src/autonomous-pr-engine.js';

const res = await runRealAutonomousPR({
  repoDir: process.cwd(),
  owner: 'K-18',
  repo: 'nightwatch-autonomous',
  baseBranch: 'main',
  pushBranch: true,
  openPr: true
});

console.log(JSON.stringify(res, null, 2));
if (!res.ok) process.exit(1);