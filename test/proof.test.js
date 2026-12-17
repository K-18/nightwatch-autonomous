import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyBlastRadius, generateProofMarkdown } from '../src/proof.js';

describe('Blast-Radius Risk Gate and Provenance Cards', () => {
  it('marks small verified fixes as SAFE_READY and broad changes as HUMAN_REVIEW', () => {
    const safe = classifyBlastRadius({ filesChanged: 1, diffLines: 14, canaryPassed: true, fuzzPassed: true });
    assert.equal(safe.verdict, 'SAFE_READY');
    assert.equal(safe.branchPrefix, 'nightwatch/fix-');

    const risky = classifyBlastRadius({ filesChanged: 4, diffLines: 120, touchesPublicApi: true });
    assert.equal(risky.verdict, 'HUMAN_REVIEW');
    assert.equal(risky.branchPrefix, 'nightwatch/review-');
    assert.equal(risky.reasons.length, 3);
  });

  it('generates a complete 4-section NIGHTWATCH_PROOF.md card', () => {
    const md = generateProofMarkdown({
      trigger: 'SonarQube javascript:S2871',
      rootCause: 'Array.prototype.sort() lacked a numeric comparator.',
      canaryResult: { passed: true, matched: 12, total: 12 },
      fuzzResult: { passed: true, total: 10, failures: [], prototypePolluted: false },
      riskVerdict: { verdict: 'SAFE_READY', reasons: [] },
      commitSha: 'abc1234',
      branchName: 'nightwatch/fix-s2871'
    });
    assert.match(md, /## 1\. Trigger/);
    assert.match(md, /@future-agi\/omega-memory/);
    assert.match(md, /12\/12 boundary inputs matched/);
    assert.match(md, /git revert abc1234/);
  });
});
