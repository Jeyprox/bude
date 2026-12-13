import { describe, expect, it } from 'vitest';

import {
  computeFairnessBalances,
  computeNextDueAt,
  computeReentryBaseline,
  formatIntervalDays,
  formatRelativeTime,
  getChoreUrgency,
  pickNextRotatingAssignee,
} from './fairness';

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

describe('chore formatting helpers', () => {
  it('classifies overdue, due now, and upcoming chores', () => {
    const now = Date.UTC(2026, 5, 10, 12, 0);
    const day = 24 * 60 * 60 * 1000;

    expect(getChoreUrgency(now - 2.5 * day, now)).toEqual({
      status: 'overdue',
      label: '2d overdue',
    });
    expect(getChoreUrgency(now - 1000, now)).toEqual({
      status: 'due_today',
      label: 'Due now',
    });
    expect(getChoreUrgency(now + 15_000, now)).toEqual({
      status: 'due_today',
      label: 'Due now',
    });
    expect(getChoreUrgency(now + 6 * 60 * 60 * 1000, now)).toEqual({
      status: 'due_today',
      label: 'Due today',
    });
    expect(getChoreUrgency(now + 4 * day, now)).toEqual({
      status: 'upcoming',
      label: 'In 4d',
    });
  });

  it('formats intervals and relative times cleanly', () => {
    expect(formatIntervalDays(1)).toBe('Daily');
    expect(formatIntervalDays(7)).toBe('Weekly');
    expect(formatIntervalDays(14)).toBe('Every 2 weeks');
    expect(formatIntervalDays(30)).toBe('Monthly');
    expect(formatIntervalDays(5)).toBe('Every 5d');

    const now = 1_000_000_000;
    expect(formatRelativeTime(now - 10_000, now)).toBe('Just now');
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5m ago');
    expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe('3h ago');
    expect(formatRelativeTime(now - 2 * 86_400_000, now)).toBe('2d ago');
  });
});

describe('pickNextRotatingAssignee', () => {
  it('avoids piling chores on one roommate and prefers lower recent points', () => {
    // Alice just finished the chore; Bob has 1 assigned chore and 0 pts; Clara has 0 assigned chores and 20 pts
    const next = pickNextRotatingAssignee(
      [
        { userId: 'alice', isAway: false, assignedChoreCount: 0, recentPoints: 15, joinedAt: 1 },
        { userId: 'bob', isAway: false, assignedChoreCount: 1, recentPoints: 0, joinedAt: 2 },
        { userId: 'clara', isAway: false, assignedChoreCount: 0, recentPoints: 20, joinedAt: 3 },
      ],
      'alice',
    );
    expect(next).toBe('clara');

    // When load is tied (both have 0 assigned), pick whoever has lower recent points
    const byPoints = pickNextRotatingAssignee(
      [
        { userId: 'alice', isAway: false, assignedChoreCount: 0, recentPoints: 40, joinedAt: 1 },
        { userId: 'bob', isAway: false, assignedChoreCount: 0, recentPoints: 5, joinedAt: 2 },
        { userId: 'clara', isAway: false, assignedChoreCount: 0, recentPoints: 25, joinedAt: 3 },
      ],
      'alice',
    );
    expect(byPoints).toBe('bob');
  });

  it('skips away members and breaks point ties by least recently completed', () => {
    const next = pickNextRotatingAssignee(
      [
        {
          userId: 'alice',
          isAway: true,
          assignedChoreCount: 0,
          recentPoints: 0,
          joinedAt: 1,
        },
        {
          userId: 'bob',
          isAway: false,
          assignedChoreCount: 0,
          recentPoints: 10,
          lastDoneThisChoreAt: 2000,
          joinedAt: 2,
        },
        {
          userId: 'clara',
          isAway: false,
          assignedChoreCount: 0,
          recentPoints: 10,
          lastDoneThisChoreAt: 1000,
          joinedAt: 3,
        },
      ],
      undefined,
    );
    expect(next).toBe('clara');
  });

  it('falls back to the completer when they are the only active roommate', () => {
    const next = pickNextRotatingAssignee(
      [
        { userId: 'alice', isAway: false, assignedChoreCount: 0, recentPoints: 20, joinedAt: 1 },
        { userId: 'bob', isAway: true, assignedChoreCount: 0, recentPoints: 0, joinedAt: 2 },
      ],
      'alice',
    );
    expect(next).toBe('alice');
  });
});
