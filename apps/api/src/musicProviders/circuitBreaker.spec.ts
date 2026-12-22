import { describe, expect, it } from 'vitest';
import { CircuitBreaker } from './circuitBreaker.js';

function breaker(): { breaker: CircuitBreaker; clock: { time: number } } {
  const clock = { time: 1000 };
  return {
    clock,
    breaker: new CircuitBreaker(
      { failureThreshold: 3, openMs: 30_000 },
      () => clock.time,
    ),
  };
}

function fail(circuit: CircuitBreaker, times: number): void {
  for (let i = 0; i < times; i += 1) {
    expect(circuit.canAttempt()).toBe(true);
    circuit.recordFailure();
  }
}

describe('CircuitBreaker', () => {
  it('lets requests through while closed', () => {
    expect(breaker().breaker.canAttempt()).toBe(true);
  });

  it('stays closed below the failure threshold', () => {
    const { breaker: circuit } = breaker();
    fail(circuit, 2);
    expect(circuit.canAttempt()).toBe(true);
  });

  it('opens after the threshold and refuses requests', () => {
    const { breaker: circuit } = breaker();
    fail(circuit, 3);
    expect(circuit.canAttempt()).toBe(false);
  });

  it('counts only failures in a row: a success starts the count again', () => {
    const { breaker: circuit } = breaker();
    fail(circuit, 2);
    circuit.recordSuccess();
    fail(circuit, 2);
    expect(circuit.canAttempt()).toBe(true);
  });

  it('stays open until the open time has passed', () => {
    const { breaker: circuit, clock } = breaker();
    fail(circuit, 3);
    clock.time += 29_999;
    expect(circuit.canAttempt()).toBe(false);
    clock.time += 1;
    expect(circuit.canAttempt()).toBe(true);
  });

  it('lets exactly one test request through, then refuses the rest', () => {
    const { breaker: circuit, clock } = breaker();
    fail(circuit, 3);
    clock.time += 30_000;
    expect(circuit.canAttempt()).toBe(true);
    expect(circuit.canAttempt()).toBe(false);
    expect(circuit.canAttempt()).toBe(false);
  });

  it('closes again when the test request succeeds', () => {
    const { breaker: circuit, clock } = breaker();
    fail(circuit, 3);
    clock.time += 30_000;
    circuit.canAttempt();
    circuit.recordSuccess();
    expect(circuit.canAttempt()).toBe(true);
    expect(circuit.canAttempt()).toBe(true);
    // and it needs a full new run of failures to open again
    fail(circuit, 2);
    expect(circuit.canAttempt()).toBe(true);
  });

  it('opens again for a full period when the test request fails', () => {
    const { breaker: circuit, clock } = breaker();
    fail(circuit, 3);
    clock.time += 30_000;
    circuit.canAttempt();
    circuit.recordFailure();
    expect(circuit.canAttempt()).toBe(false);
    clock.time += 29_999;
    expect(circuit.canAttempt()).toBe(false);
    clock.time += 1;
    expect(circuit.canAttempt()).toBe(true);
  });

  it('does not get stuck when the test request never reached the service', () => {
    const { breaker: circuit, clock } = breaker();
    fail(circuit, 3);
    clock.time += 30_000;
    circuit.canAttempt();
    circuit.recordNeutral();
    expect(circuit.canAttempt()).toBe(true);
  });

  it('ignores a neutral result while closed', () => {
    const { breaker: circuit } = breaker();
    fail(circuit, 2);
    circuit.recordNeutral();
    fail(circuit, 0);
    circuit.recordFailure();
    expect(circuit.canAttempt()).toBe(false);
  });

  it('ignores extra failures reported while open', () => {
    const { breaker: circuit, clock } = breaker();
    fail(circuit, 3);
    circuit.recordFailure();
    circuit.recordFailure();
    clock.time += 30_000;
    expect(circuit.canAttempt()).toBe(true);
  });
});
