const DEFAULT_THRESHOLDS = Object.freeze({
  maxFilesForSafeReady: 2,
  maxDiffLinesForSafeReady: 80,
  requireCanaryPass: true
});

export function classifyBlastRadius({
  filesChanged = 1,
  diffLines = 0,
  touchesPublicApi = false,
  canaryPassed = true,
  fuzzPassed = true,
  thresholds = DEFAULT_THRESHOLDS
} = {}) {
  const limits = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const reasons = [];

  if (filesChanged > limits.maxFilesForSafeReady) {
    reasons.push(`Touched ${filesChanged} files (limit: ${limits.maxFilesForSafeReady})`);
  }
  if (diffLines > limits.maxDiffLinesForSafeReady) {
    reasons.push(`Diff size ${diffLines} lines exceeds limit (${limits.maxDiffLinesForSafeReady})`);
  }
  if (touchesPublicApi) {
    reasons.push('Modifies public API or exported schema');
  }
  if (limits.requireCanaryPass && !canaryPassed) {
    reasons.push('Shadow Canary A/B replay failed or detected drift');
  }
  if (!fuzzPassed) {
    reasons.push('Adversarial Red-Team Breaker reported failures');
  }

  const isSafe = reasons.length === 0;
  return {
    verdict: isSafe ? 'SAFE_READY' : 'HUMAN_REVIEW',
    branchPrefix: isSafe ? 'nightwatch/fix-' : 'nightwatch/review-',
    reasons
  };
}

export function generateProofMarkdown({
  trigger,
  rootCause,
  canaryResult,
  fuzzResult,
  riskVerdict,
  commitSha = 'HEAD',
  branchName = 'nightwatch/fix-unknown'
} = {}) {
  const canaryLine = canaryResult
    ? `${canaryResult.matched}/${canaryResult.total} boundary inputs matched (passed: ${canaryResult.passed})`
    : 'Not applicable (non-pure module)';
  const fuzzLine = fuzzResult
    ? `${fuzzResult.total - fuzzResult.failures.length}/${fuzzResult.total} adversarial probes survived (prototypePolluted: ${fuzzResult.prototypePolluted})`
    : 'Not run';
  const verdictLabel = riskVerdict?.verdict || 'HUMAN_REVIEW';
  const reasons = riskVerdict?.reasons?.length
    ? `\n- **Risk Notes:** ${riskVerdict.reasons.join('; ')}`
    : '';

  return [
    `# NIGHTWATCH_PROOF — ${branchName}`,
    '',
    `**Risk Verdict:** \`${verdictLabel}\`${reasons}`,
    '',
    '## 1. Trigger',
    `- ${trigger || 'Unspecified automated trigger'}`,
    '',
    '## 2. Root Cause (Backed by `@future-agi/omega-memory`)',
    `- ${rootCause || 'Root cause recorded during autonomous analysis.'}`,
    '',
    '## 3. Behavioral Proof',
    `- **Shadow Canary A/B Replay:** ${canaryLine}`,
    `- **Adversarial Red-Team Breaker:** ${fuzzLine}`,
    '',
    '## 4. Rollback Command',
    '```bash',
    `git revert ${commitSha}`,
    '```',
    ''
  ].join('\n');
}
