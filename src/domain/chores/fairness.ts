const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface MemberPointSummary {
  userId: string;
  earnedPoints: number;
  pointsBaseline: number;
  isAway: boolean;
}

export interface MemberFairness {
  userId: string;
  effectivePoints: number;
  balanceRelativeToAverage: number;
  isAway: boolean;
}

/**
 * Computes next due timestamp from completion time and repeat interval in days.
 */
export function computeNextDueAt(completedAtMs: number, intervalDays: number): number {
  if (!Number.isFinite(intervalDays) || intervalDays <= 0) {
    throw new Error('intervalDays must be a positive number');
  }
  return completedAtMs + Math.round(intervalDays * MS_PER_DAY);
}

/**
 * Computes each member's fairness balance relative to the average effective
 * points of active (non-away) members.
 */
export function computeFairnessBalances(members: readonly MemberPointSummary[]): MemberFairness[] {
  const activeMembers = members.filter((m) => !m.isAway);
  const activeAverage =
    activeMembers.length === 0
      ? 0
      : activeMembers.reduce((sum, m) => sum + m.earnedPoints + m.pointsBaseline, 0) /
        activeMembers.length;

  return members.map((member) => {
    const effectivePoints = member.earnedPoints + member.pointsBaseline;
    return {
      userId: member.userId,
      effectivePoints,
      balanceRelativeToAverage: member.isAway ? 0 : Math.round(effectivePoints - activeAverage),
      isAway: member.isAway,
    };
  });
}

/**
 * Computes the baseline adjustment needed when a new member joins or an away
 * member returns, aligning their effective points with the flat's active average.
 */
export function computeReentryBaseline(
  earnedPoints: number,
  activeMembers: readonly MemberPointSummary[],
): number {
  if (activeMembers.length === 0) {
    return 0;
  }
  const activeAverage =
    activeMembers.reduce((sum, m) => sum + m.earnedPoints + m.pointsBaseline, 0) /
    activeMembers.length;
  return Math.round(activeAverage - earnedPoints);
}
