import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { executeWithProviderFallback } from '../src/provider-fallback.js';
import { fuzzNormalizeInvariant, fuzzSortInvariant } from '../src/invariant-fuzzer.js';
import { buildActionPack, renderEnhancedMorningSection } from '../src/report-enhancer.js';

describe('90+ Score Upgrades: Fallback Chain, Invariant Fuzzer & Enhanced Morning Report', () => {
  it('falls back cleanly from quota-exhausted primary LLM to deterministic engine', async () => {
    const res = await executeWithProviderFallback(
      { targetFile: 'src/strings.js' },
      {
        primaryFn: async () => {
          throw new Error('RESOURCE_EXHAUSTED: daily quota exceeded');
        },
        secondaryFn: async () => ({ ok: false, reason: 'offline' }),
        deterministicFn: async () => ({ ok: true, rule: 'javascript:S2871', changedLines: 1 })
      }
    );

    assert.equal(res.ok, true);
    assert.equal(res.providerUsed, 'deterministic_engine');
    assert.equal(res.degraded, true);
    assert.equal(res.attempts.length, 3);
    assert.equal(res.attempts[0].status, 'ERROR');
    assert.equal(res.attempts[1].status, 'DECLINED');
    assert.equal(res.attempts[2].status, 'OK');
  });

  it('fuzzes idempotency, null safety, and non-mutating lexicographic sort invariants', () => {
    const goodNorm = (x) => String(x ?? '').trim();
    const badNorm = (x) => x.trim();
    assert.equal(fuzzNormalizeInvariant(goodNorm).passed, true);
    assert.equal(fuzzNormalizeInvariant(badNorm).passed, false);

    const goodSort = (arr) => [...arr].sort((a, b) => String(a).localeCompare(String(b)));
    assert.equal(fuzzSortInvariant(goodSort).passed, true);
  });

  it('generates causal chain, side-by-side diff, and copyable git action pack HTML', () => {
    const pack = buildActionPack({ branchName: 'nightwatch/fix-42', baseSha: 'abc1234', targetFile: 'src/strings.js' });
    assert.ok(pack.approveMerge.includes('nightwatch/fix-42'));
    assert.ok(pack.revertBranch.includes('abc1234'));

    const html = renderEnhancedMorningSection({
      branchName: 'nightwatch/fix-42',
      baseSha: 'abc1234',
      targetFile: 'src/strings.js',
      beforeText: 'export const s = (a) => [...a].sort();',
      afterText: 'export const s = (a) => [...a].sort((x, y) => String(x).localeCompare(String(y)));'
    });
    assert.ok(html.includes('Causal Chain:'));
    assert.ok(html.includes('Side-by-Side Diff'));
    assert.ok(html.includes('One-Click Reviewer Action Pack'));
  });
});
