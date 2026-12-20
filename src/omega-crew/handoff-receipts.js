import {
  createAgentProcessRef,
  createHandoffReceipt,
  makeVerifiedHandoff,
  buildReconciliationPrompt
} from '@future-agi/omega-core';

export const CREW_AGENT_REFS = {
  sonar_scout: createAgentProcessRef({ id: 'nw-agent-sonar-scout', agentId: 'sonar_scout', role: 'scout' }),
  omega_memory_triage: createAgentProcessRef({ id: 'nw-agent-omega-triage', agentId: 'omega_memory_triage', role: 'triage' }),
  tirion_fixer: createAgentProcessRef({ id: 'nw-agent-tirion-fixer', agentId: 'tirion_fixer', role: 'remediator' }),
  quarantine_guard: createAgentProcessRef({ id: 'nw-agent-quarantine-guard', agentId: 'quarantine_guard', role: 'quarantine' }),
  worktree_sonar_verifier: createAgentProcessRef({ id: 'nw-agent-worktree-verifier', agentId: 'worktree_sonar_verifier', role: 'verifier' }),
  ollie_reporter: createAgentProcessRef({ id: 'nw-agent-ollie-reporter', agentId: 'ollie_reporter', role: 'reporter' })
};

function resolveAgentRef(agentKey) {
  return CREW_AGENT_REFS[agentKey] || createAgentProcessRef({
    id: 'nw-agent-' + String(agentKey || 'unknown'),
    agentId: String(agentKey || 'unknown'),
    role: 'worker'
  });
}

export function buildOmegaHandoffReceipt({
  fromAgent,
  toAgent,
  cycle,
  stateSummary,
  reason = 'typed-stage-handoff',
  metadata = {}
}) {
  const receipt = createHandoffReceipt({
    from: resolveAgentRef(fromAgent),
    to: resolveAgentRef(toAgent),
    workItem: 'nightwatch-cycle-' + String(cycle),
    stateSummary: String(stateSummary || 'handoff-complete'),
    reason: String(reason),
    metadata: { cycle: Number(cycle), ...metadata }
  });
  return {
    id: receipt.id,
    protocol: receipt.protocol,
    from: fromAgent,
    to: toAgent,
    workItem: receipt.workItem,
    stateSummary: receipt.stateSummary,
    reason: receipt.reason,
    createdAt: receipt.createdAt
  };
}

export function buildOmegaVerifiedEnvelope({ verified, summary, score, blockers = [], evidenceRef = '' }) {
  if (verified) {
    return makeVerifiedHandoff({
      verified: true,
      scoredHandoff: {
        summary: String(summary || 'All independent verification gates passed'),
        score: Number.isFinite(Number(score)) ? Number(score) : 1,
        evidenceRef: String(evidenceRef || 'omega-evidence-proof')
      }
    });
  }
  return makeVerifiedHandoff({
    verified: false,
    refutation: {
      summary: String(summary || 'Verification gate failed or preflight quarantined cycle'),
      reasons: Array.isArray(blockers) ? blockers.map(String) : [String(blockers)]
    }
  });
}

export function buildOmegaReconciliationBrief(verifiedHandoff, deliverableContext) {
  const ctx = String(deliverableContext || 'NightWatch isolated worktree remediation');
  try {
    const prompt = buildReconciliationPrompt(verifiedHandoff, ctx, { maxFieldChars: 800 });
    if (typeof prompt === 'string' && prompt.trim().length > 0) return prompt.trim();
  } catch {
    // Fall through to deterministic summary if envelope lacks optional fields
  }
  const state = verifiedHandoff?.verified ? 'VERIFIED' : 'REFUTED';
  return '[' + state + ' RECONCILIATION] Reconcile deliverable (' + ctx + ') against prior stage verification before mutating code.';
}
