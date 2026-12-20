export const CIRCUIT_BREAKER_SCHEMA = 'nightwatch-circuit-breaker-v1';

export class ShiftCircuitBreaker {
  constructor({
    failureThreshold = 3,
    cooldownMs = 15 * 60 * 1000,
    state = 'CLOSED',
    consecutiveFailures = 0,
    totalFailures = 0,
    totalRecoveries = 0,
    openUntilMs = 0,
    lastFailureReason = null,
    lastTransitionAt = null
  } = {}) {
    this.failureThreshold = Math.max(1, Number(failureThreshold) || 3);
    this.cooldownMs = Math.max(1, Number(cooldownMs) || 15 * 60 * 1000);
    this.state = ['CLOSED', 'OPEN', 'HALF_OPEN'].includes(state) ? state : 'CLOSED';
    this.consecutiveFailures = Math.max(0, Number(consecutiveFailures) || 0);
    this.totalFailures = Math.max(0, Number(totalFailures) || 0);
    this.totalRecoveries = Math.max(0, Number(totalRecoveries) || 0);
    this.openUntilMs = Math.max(0, Number(openUntilMs) || 0);
    this.lastFailureReason = lastFailureReason ? String(lastFailureReason) : null;
    this.lastTransitionAt = lastTransitionAt || null;
  }

  static fromJSON(snapshot, defaults = {}) {
    if (!snapshot || typeof snapshot !== 'object') {
      return new ShiftCircuitBreaker(defaults);
    }
    return new ShiftCircuitBreaker({
      ...defaults,
      state: snapshot.state,
      consecutiveFailures: snapshot.consecutiveFailures,
      totalFailures: snapshot.totalFailures,
      totalRecoveries: snapshot.totalRecoveries,
      openUntilMs: snapshot.openUntilMs,
      lastFailureReason: snapshot.lastFailureReason,
      lastTransitionAt: snapshot.lastTransitionAt
    });
  }

  evaluate(nowMs = Date.now()) {
    if (this.state === 'OPEN' && nowMs >= this.openUntilMs) {
      this.state = 'HALF_OPEN';
      this.lastTransitionAt = new Date(nowMs).toISOString();
    }
    return {
      state: this.state,
      allowLiveRepair: this.state !== 'OPEN',
      degradedReadOnly: this.state === 'OPEN',
      consecutiveFailures: this.consecutiveFailures,
      openUntilMs: this.openUntilMs,
      cooldownRemainingMs: this.state === 'OPEN' ? Math.max(0, this.openUntilMs - nowMs) : 0
    };
  }

  recordSuccess(nowMs = Date.now()) {
    const wasDegraded = this.state !== 'CLOSED';
    this.consecutiveFailures = 0;
    this.openUntilMs = 0;
    this.state = 'CLOSED';
    if (wasDegraded) {
      this.totalRecoveries += 1;
      this.lastTransitionAt = new Date(nowMs).toISOString();
    }
    return this.toJSON();
  }

  recordFailure(reason = 'operational_failure', nowMs = Date.now()) {
    this.consecutiveFailures += 1;
    this.totalFailures += 1;
    this.lastFailureReason = String(reason || 'operational_failure').slice(0, 200);

    if (this.state === 'HALF_OPEN' || this.consecutiveFailures >= this.failureThreshold) {
      this.state = 'OPEN';
      this.openUntilMs = nowMs + this.cooldownMs;
      this.lastTransitionAt = new Date(nowMs).toISOString();
    }
    return this.toJSON();
  }

  toJSON() {
    return {
      schemaVersion: CIRCUIT_BREAKER_SCHEMA,
      state: this.state,
      failureThreshold: this.failureThreshold,
      cooldownMs: this.cooldownMs,
      consecutiveFailures: this.consecutiveFailures,
      totalFailures: this.totalFailures,
      totalRecoveries: this.totalRecoveries,
      openUntilMs: this.openUntilMs,
      lastFailureReason: this.lastFailureReason,
      lastTransitionAt: this.lastTransitionAt
    };
  }
}
