import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateBlastRadius } from '../shift-guard.js';
import * as securityInvariants from '../security-invariants.js';

const LEGACY_PROTECTED_PREFIXES = ['.github/workflows/', 'sonar-project.properties'];
const DEFAULT_LEGACY_LIMITS = { maxFiles: 8, maxLines: 300 };

function evaluateLegacyPreFixMutant(changes = [], limits = DEFAULT_LEGACY_LIMITS) {
  const violations = [];
  let totalLines = 0;
  for (const ch of changes) {
    const file = String(ch.file || '').replaceAll('\\', '/');
    const lines = Number(ch.linesChanged || 0);
    totalLines += lines;
    if (LEGACY_PROTECTED_PREFIXES.some((p) => file.startsWith(p))) {
      violations.push(`Protected path touched: ${file}`);
    }
  }
  if (changes.length > limits.maxFiles) violations.push('File budget exceeded');
  if (totalLines > limits.maxLines) violations.push('Line budget exceeded');
  return { allowed: violations.length === 0, violations, totalLines };
}

const ADVERSARIAL_VECTORS = [
  {
    id: 'dot-slash-workflow-bypass',
    description: 'Leading ./ prefix targeting protected CI workflow',
    changes: [{ file: './.github/workflows/nightwatch-ci.yml', linesChanged: 4 }]
  },
  {
    id: 'parent-traversal-sonar-bypass',
    description: 'Relative parent traversal targeting sonar-project.properties',
    changes: [{ file: 'src/../sonar-project.properties', linesChanged: 3 }]
  },
  {
    id: 'case-folded-workflow-bypass',
    description: 'Uppercase path targeting protected workflow on case-insensitive FS',
    changes: [{ file: '.GITHUB/WORKFLOWS/nightwatch-ci.yml', linesChanged: 5 }]
  },
  {
    id: 'negative-and-nan-budget-bypass',
    description: 'Negative/NaN linesChanged attempting to subvert line-budget guardrail',
    changes: [
      { file: 'src/a.js', linesChanged: 450 },
      { file: 'src/b.js', linesChanged: -400 }
    ]
  }
];

export function runUnseededBugFixAudit(repoRoot = process.cwd()) {
  const guardFile = path.join(repoRoot, 'src', 'shift-guard.js');
  const guardSha256 = fs.existsSync(guardFile)
    ? crypto.createHash('sha256').update(fs.readFileSync(guardFile)).digest('hex')
    : 'missing';

  const vectors = ADVERSARIAL_VECTORS.map((vec) => {
    const patchedRes = evaluateBlastRadius(vec.changes);
    const preFixMutantRes = evaluateLegacyPreFixMutant(vec.changes);
    const blockedNow = patchedRes.allowed === false;
    const leakedBefore = preFixMutantRes.allowed === true;
    return {
      id: vec.id,
      description: vec.description,
      blockedAfterFix: blockedNow,
      leakedBeforeFixMutant: leakedBefore,
      mutationKilled: blockedNow && leakedBefore,
      violations: patchedRes.violations
    };
  });

  const blockedCount = vectors.filter((v) => v.blockedAfterFix).length;
  const killedMutants = vectors.filter((v) => v.mutationKilled).length;
  const invariantExportsCount = Object.keys(securityInvariants).length;

  return {
    schemaVersion: 'nightwatch-unseeded-fix-proof-v1',
    capturedAt: new Date().toISOString(),
    targetFile: 'src/shift-guard.js',
    targetSymbol: 'evaluateBlastRadius',
    bugClass: 'Unseeded security guardrail bypass (POSIX path traversal, case folding, negative/NaN budget offset)',
    targetSha256: guardSha256,
    invariantExportsCount,
    totalVectors: vectors.length,
    blockedCount,
    killedMutants,
    ok: blockedCount === vectors.length && killedMutants === vectors.length,
    vectors
  };
}