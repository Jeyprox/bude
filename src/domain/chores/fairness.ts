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

export interface RotationCandidate {
  userId: string;
  isAway: boolean;
  assignedChoreCount: number;
  recentPoints: number;
  lastDoneThisChoreAt?: number;
  joinedAt: number;
}

/**
 * Picks the next assignee for a rotating chore using Fairness-Aware Smart Rotation:
 * 1. Prefer active (non-away) roommates; fall back to all roommates if everyone is away.
 * 2. Skip `excludeUserId` (who just did the chore) whenever another eligible roommate exists.
 * 3. Rank by: fewest currently assigned chores -> lowest recent points -> longest since
 *    they last did this specific chore -> earliest joinedAt.
 */
export function pickNextRotatingAssignee(
  candidates: readonly RotationCandidate[],
  excludeUserId?: string,
): string | undefined {
  if (candidates.length === 0) {
    return undefined;
  }

  const active = candidates.filter((c) => !c.isAway);
  const pool = active.length > 0 ? active : [...candidates];
  const nonExcluded = excludeUserId ? pool.filter((c) => c.userId !== excludeUserId) : pool;
  const finalPool = nonExcluded.length > 0 ? nonExcluded : pool;

  const sorted = [...finalPool].sort((a, b) => {
    if (a.assignedChoreCount !== b.assignedChoreCount) {
      return a.assignedChoreCount - b.assignedChoreCount;
    }
    if (a.recentPoints !== b.recentPoints) {
      return a.recentPoints - b.recentPoints;
    }
    const aLast = a.lastDoneThisChoreAt ?? -1;
    const bLast = b.lastDoneThisChoreAt ?? -1;
    if (aLast !== bLast) {
      return aLast - bLast;
    }
    return a.joinedAt - b.joinedAt;
  });

  return sorted[0]?.userId;
}

export type ChoreUrgencyStatus = 'overdue' | 'due_today' | 'upcoming';

export interface ChoreUrgency {
  status: ChoreUrgencyStatus;
  label: string;
}

export function getChoreUrgency(nextDueAtMs: number, nowMs: number, locale?: string): ChoreUrgency {
  const isGerman = locale?.toLowerCase().startsWith('de') ?? false;
  const diffMs = nextDueAtMs - nowMs;
  if (diffMs <= -MS_PER_DAY) {
    const overdueDays = Math.floor(-diffMs / MS_PER_DAY);
    return {
      status: 'overdue',
      label: isGerman ? `${overdueDays} T. überfällig` : `${overdueDays}d overdue`,
    };
  }
  if (diffMs <= 60 * 60 * 1000) {
    return { status: 'due_today', label: isGerman ? 'Jetzt fällig' : 'Due now' };
  }
  if (diffMs <= MS_PER_DAY) {
    return { status: 'due_today', label: isGerman ? 'Heute fällig' : 'Due today' };
  }
  const daysUntil = Math.ceil(diffMs / MS_PER_DAY);
  if (daysUntil === 2) {
    return { status: 'upcoming', label: isGerman ? 'Morgen fällig' : 'Due tomorrow' };
  }
  return {
    status: 'upcoming',
    label: isGerman ? `In ${daysUntil} T.` : `In ${daysUntil}d`,
  };
}

export function formatIntervalDays(intervalDays: number, locale?: string): string {
  const isGerman = locale?.toLowerCase().startsWith('de') ?? false;
  if (intervalDays === 1) {
    return isGerman ? 'Täglich' : 'Daily';
  }
  if (intervalDays === 7) {
    return isGerman ? 'Wöchentlich' : 'Weekly';
  }
  if (intervalDays === 14) {
    return isGerman ? 'Alle 2 Wochen' : 'Every 2 weeks';
  }
  if (intervalDays === 30) {
    return isGerman ? 'Monatlich' : 'Monthly';
  }
  return isGerman ? `Alle ${intervalDays} T.` : `Every ${intervalDays}d`;
}

export function formatRelativeTime(timestampMs: number, nowMs: number, locale?: string): string {
  const isGerman = locale?.toLowerCase().startsWith('de') ?? false;
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) {
    return isGerman ? 'Gerade eben' : 'Just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return isGerman ? `vor ${diffMin} Min.` : `${diffMin}m ago`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return isGerman ? `vor ${diffHours} Std.` : `${diffHours}h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return isGerman ? `vor ${diffDays} T.` : `${diffDays}d ago`;
}
