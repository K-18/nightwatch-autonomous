import { runAllNightCrewTiers } from '../src/night-crew-tiers.js';

const report = runAllNightCrewTiers({ targetDir: process.cwd(), flakyRuns: 2 });
console.log(JSON.stringify(report, null, 2));