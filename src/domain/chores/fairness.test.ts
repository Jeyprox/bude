import { describe, expect, it } from 'vitest';

import { computeFairnessBalances, computeNextDueAt, computeReentryBaseline } from './fairness';

describe('computeNextDueAt', () => {
  it('adds intervalDays in milliseconds', () => {
    const start = Date.UTC(2026, 0, 1);
    expect(computeNextDueAt(start, 7)).toBe(Date.UTC(2026, 0, 8));
  });
});

describe('computeFairnessBalances', () => {
  it('excludes away members from the active average', () => {
    const balances = computeFairnessBalances([
      { userId: 'alice', earnedPoints: 30, pointsBaseline: 0, isAway: false },
      { userId: 'bob', earnedPoints: 10, pointsBaseline: 0, isAway: false },
      { userId: 'charlie', earnedPoints: 0, pointsBaseline: 0, isAway: true },
    ]);

    expect(balances).toEqual([
      { userId: 'alice', effectivePoints: 30, balanceRelativeToAverage: 10, isAway: false },
      { userId: 'bob', effectivePoints: 10, balanceRelativeToAverage: -10, isAway: false },
      { userId: 'charlie', effectivePoints: 0, balanceRelativeToAverage: 0, isAway: true },
    ]);
  });
});

describe('computeReentryBaseline', () => {
  it('aligns returning member effective points with active flat average', () => {
    const baseline = computeReentryBaseline(10, [
      { userId: 'alice', earnedPoints: 40, pointsBaseline: 0, isAway: false },
      { userId: 'bob', earnedPoints: 20, pointsBaseline: 0, isAway: false },
    ]);
    expect(baseline).toBe(20);
  });
});
