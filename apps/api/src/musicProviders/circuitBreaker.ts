export interface CircuitBreakerSettings {
  /** Failures in a row that open the circuit. */
  failureThreshold: number;
  /** How long the circuit stays open before one test request is let through. */
  openMs: number;
}

type BreakerState =
  | { status: 'closed'; failures: number }
  | { status: 'open'; until: number }
  // Exactly one test request is in flight; everyone else is still refused.
  | { status: 'halfOpen' };

/**
 * Stops us hammering a service that is down. After enough failures in a row it refuses calls
 * for a while, then lets a single test call through to see if the service is back.
 */
export class CircuitBreaker {
  private state: BreakerState = { status: 'closed', failures: 0 };

  constructor(
    private readonly settings: CircuitBreakerSettings,
    private readonly now: () => number,
  ) {}

  /** True if a request may go out now. Call recordSuccess, recordFailure or recordNeutral after. */
  canAttempt(): boolean {
    switch (this.state.status) {
      case 'closed':
        return true;
      case 'open':
        if (this.now() < this.state.until) {
          return false;
        }
        this.state = { status: 'halfOpen' };
        return true;
      case 'halfOpen':
        return false;
    }
  }

  recordSuccess(): void {
    this.state = { status: 'closed', failures: 0 };
  }

  recordFailure(): void {
    switch (this.state.status) {
      case 'closed': {
        const failures = this.state.failures + 1;
        this.state =
          failures >= this.settings.failureThreshold
            ? { status: 'open', until: this.now() + this.settings.openMs }
            : { status: 'closed', failures };
        return;
      }
      case 'halfOpen':
        this.state = {
          status: 'open',
          until: this.now() + this.settings.openMs,
        };
        return;
      case 'open':
        return;
    }
  }

  /** The request never reached the service (for example we paced it away): no verdict either way. */
  recordNeutral(): void {
    if (this.state.status === 'halfOpen') {
      this.state = { status: 'open', until: this.now() };
    }
  }
}
