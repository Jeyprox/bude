import { ConvexError, v } from 'convex/values';

import { components } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { mutation, query } from './_generated/server';
import type { MutationCtx } from './_generated/server';
import { requireAuthUserId, requireFlatMembership } from './model/auth';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ROLLING_WINDOW_MS = 30 * MS_PER_DAY;
const UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_RECENT_LOGS = 30;

const scheduleTypeValidator = v.union(
  v.literal('recurring'),
  v.literal('anytime'),
  v.literal('one_off'),
);

const assignmentModeValidator = v.union(
  v.literal('open'),
  v.literal('fixed'),
  v.literal('rotating'),
);

const fairnessWindowValidator = v.union(v.literal('30d'), v.literal('all'));

const choreTallyEntryValidator = v.object({
  userId: v.id('users'),
  name: v.string(),
  username: v.string(),
  avatarColor: v.string(),
  count: v.number(),
});

const choreValidator = v.object({
  id: v.id('chores'),
  flatId: v.id('flats'),
  title: v.string(),
  note: v.optional(v.string()),
  points: v.number(),
  scheduleType: scheduleTypeValidator,
  intervalDays: v.optional(v.number()),
  assignmentMode: assignmentModeValidator,
  assignedTo: v.optional(v.id('users')),
  lastCompletedAt: v.optional(v.number()),
  lastCompletedByName: v.optional(v.string()),
  nextDueAt: v.optional(v.number()),
  createdAt: v.number(),
  completionCount: v.number(),
  tallies: v.array(choreTallyEntryValidator),
});

const fairnessEntryValidator = v.object({
  userId: v.id('users'),
  username: v.string(),
  name: v.optional(v.string()),
  avatarColor: v.string(),
  isAway: v.boolean(),
  earnedPoints: v.number(),
  pointsBaseline: v.number(),
  effectivePoints: v.number(),
  balanceRelativeToAverage: v.number(),
});

const recentLogValidator = v.object({
  id: v.id('choreLogs'),
  choreId: v.id('chores'),
  choreTitle: v.string(),
  completedBy: v.id('users'),
  completedByName: v.string(),
  completedByUsername: v.string(),
  completedByAvatarColor: v.string(),
  loggedBy: v.optional(v.id('users')),
  loggedByName: v.optional(v.string()),
  pointsAwarded: v.number(),
  completedAt: v.number(),
});

function validateChoreTitleAndPoints(title: string, points: number) {
  const trimmedTitle = title.trim();
  if (trimmedTitle.length === 0 || trimmedTitle.length > 80) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Chore title must be between 1 and 80 characters.',
    });
  }
  if (!Number.isInteger(points) || points < 1 || points > 500) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Points must be a whole number between 1 and 500.',
    });
  }
  return { trimmedTitle, points };
}

function validateIntervalDays(intervalDays: number | undefined): number {
  if (
    intervalDays === undefined ||
    !Number.isInteger(intervalDays) ||
    intervalDays < 1 ||
    intervalDays > 365
  ) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Repeat interval must be between 1 and 365 days.',
    });
  }
  return intervalDays;
}

async function assertUserInFlat(ctx: MutationCtx, flatId: Id<'flats'>, userId: Id<'users'>) {
  const membership = await ctx.db
    .query('memberships')
    .withIndex('by_flat_and_user', (q) => q.eq('flatId', flatId).eq('userId', userId))
    .unique();
  if (membership === null) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Selected roommate must belong to this flat.',
    });
  }
}

/**
 * Fairness-Aware Smart Rotation:
 * 1. Prefer active (non-away) roommates; fall back to all roommates if everyone is away.
 * 2. Skip `excludeUserId` (who just completed the chore) whenever another eligible roommate exists.
 * 3. Rank by: fewest currently assigned active chores -> lowest 30-day earned points ->
 *    longest since they last did this specific chore -> earliest joinedAt.
 */
async function pickNextRotatingAssigneeForFlat(
  ctx: MutationCtx,
  flatId: Id<'flats'>,
  choreId: Id<'chores'> | undefined,
  excludeUserId: Id<'users'> | undefined,
): Promise<Id<'users'> | undefined> {
  const [flat, memberships, chores, allLogs] = await Promise.all([
    ctx.db.get('flats', flatId),
    ctx.db
      .query('memberships')
      .withIndex('by_flat', (q) => q.eq('flatId', flatId))
      .collect(),
    ctx.db
      .query('chores')
      .withIndex('by_flat', (q) => q.eq('flatId', flatId))
      .collect(),
    ctx.db
      .query('choreLogs')
      .withIndex('by_flat', (q) => q.eq('flatId', flatId))
      .collect(),
  ]);

  if (memberships.length === 0) {
    return undefined;
  }

  const now = Date.now();
  const cutoff = Math.max(now - ROLLING_WINDOW_MS, flat?.choresResetAt ?? 0);

  const assignedCountByUser = new Map<Id<'users'>, number>();
  for (const chore of chores) {
    if (chore.archivedAt !== undefined || chore._id === choreId) {
      continue;
    }
    if (chore.assignedTo !== undefined) {
      assignedCountByUser.set(
        chore.assignedTo,
        (assignedCountByUser.get(chore.assignedTo) ?? 0) + 1,
      );
    }
  }

  const recentPointsByUser = new Map<Id<'users'>, number>();
  const lastDoneThisChoreByUser = new Map<Id<'users'>, number>();
  for (const log of allLogs) {
    if (log.completedAt >= cutoff) {
      recentPointsByUser.set(
        log.completedBy,
        (recentPointsByUser.get(log.completedBy) ?? 0) + log.pointsAwarded,
      );
    }
    if (choreId !== undefined && log.choreId === choreId) {
      const prev = lastDoneThisChoreByUser.get(log.completedBy) ?? -1;
      if (log.completedAt > prev) {
        lastDoneThisChoreByUser.set(log.completedBy, log.completedAt);
      }
    }
  }

  const active = memberships.filter((m) => !m.isAway);
  const pool = active.length > 0 ? active : memberships;
  const nonExcluded = excludeUserId ? pool.filter((m) => m.userId !== excludeUserId) : pool;
  const finalPool = nonExcluded.length > 0 ? nonExcluded : pool;

  const sorted = [...finalPool].sort((a, b) => {
    const aLoad = assignedCountByUser.get(a.userId) ?? 0;
    const bLoad = assignedCountByUser.get(b.userId) ?? 0;
    if (aLoad !== bLoad) {
      return aLoad - bLoad;
    }
    const aPts = recentPointsByUser.get(a.userId) ?? 0;
    const bPts = recentPointsByUser.get(b.userId) ?? 0;
    if (aPts !== bPts) {
      return aPts - bPts;
    }
    const aLast = lastDoneThisChoreByUser.get(a.userId) ?? -1;
    const bLast = lastDoneThisChoreByUser.get(b.userId) ?? -1;
    if (aLast !== bLast) {
      return aLast - bLast;
    }
    return a.joinedAt - b.joinedAt;
  });

  return sorted[0]?.userId;
}

export const getOverview = query({
  args: {
    flatId: v.id('flats'),
    window: v.optional(fairnessWindowValidator),
  },
  returns: v.object({
    window: fairnessWindowValidator,
    choresResetAt: v.optional(v.number()),
    chores: v.array(choreValidator),
    fairness: v.array(fairnessEntryValidator),
    recentLogs: v.array(recentLogValidator),
  }),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);
    const activeWindow = args.window ?? '30d';

    const [flat, allChores, allLogs, memberships] = await Promise.all([
      ctx.db.get('flats', args.flatId),
      ctx.db
        .query('chores')
        .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
        .collect(),
      ctx.db
        .query('choreLogs')
        .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
        .collect(),
      ctx.db
        .query('memberships')
        .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
        .collect(),
    ]);

    const now = Date.now();
    const resetAt = flat?.choresResetAt ?? 0;
    const windowCutoff =
      activeWindow === '30d' ? Math.max(now - ROLLING_WINDOW_MS, resetAt) : resetAt;

    const choreTitleById = new Map<Id<'chores'>, string>();
    for (const chore of allChores) {
      choreTitleById.set(chore._id, chore.title);
    }

    const memberProfiles = await Promise.all(
      memberships.map(async (membership) => {
        const [user, username] = await Promise.all([
          ctx.db.get('users', membership.userId),
          ctx.runQuery(components.authUsername.public.getUsername, { userId: membership.userId }),
        ]);
        const resolvedUsername = username ?? 'roommate';
        return {
          membership,
          username: resolvedUsername,
          name: user?.name,
          avatarColor: user?.avatarColor ?? '#17594a',
        };
      }),
    );

    const profileByUserId = new Map<
      Id<'users'>,
      { username: string; name?: string; avatarColor: string }
    >();
    for (const profile of memberProfiles) {
      profileByUserId.set(profile.membership.userId, {
        username: profile.username,
        name: profile.name,
        avatarColor: profile.avatarColor,
      });
    }

    async function resolveProfile(userId: Id<'users'>) {
      const cached = profileByUserId.get(userId);
      if (cached) {
        return cached;
      }
      const [user, username] = await Promise.all([
        ctx.db.get('users', userId),
        ctx.runQuery(components.authUsername.public.getUsername, { userId }),
      ]);
      const resolved = {
        username: username ?? 'roommate',
        name: user?.name,
        avatarColor: user?.avatarColor ?? '#656b67',
      };
      profileByUserId.set(userId, resolved);
      return resolved;
    }

    const earnedByUser = new Map<Id<'users'>, number>();
    const tallyMapByChore = new Map<Id<'chores'>, Map<Id<'users'>, number>>();
    const latestLogByChore = new Map<Id<'chores'>, { completedBy: Id<'users'>; at: number }>();

    for (const log of allLogs) {
      const prevLatest = latestLogByChore.get(log.choreId);
      if (!prevLatest || log.completedAt > prevLatest.at) {
        latestLogByChore.set(log.choreId, { completedBy: log.completedBy, at: log.completedAt });
      }

      if (log.completedAt < windowCutoff) {
        continue;
      }

      earnedByUser.set(
        log.completedBy,
        (earnedByUser.get(log.completedBy) ?? 0) + log.pointsAwarded,
      );

      let choreCounts = tallyMapByChore.get(log.choreId);
      if (!choreCounts) {
        choreCounts = new Map<Id<'users'>, number>();
        tallyMapByChore.set(log.choreId, choreCounts);
      }
      choreCounts.set(log.completedBy, (choreCounts.get(log.completedBy) ?? 0) + 1);
    }

    const includeBaseline = activeWindow === 'all';
    const activeMembers = memberProfiles.filter((p) => !p.membership.isAway);
    const activeAverage =
      activeMembers.length === 0
        ? 0
        : activeMembers.reduce((sum, p) => {
            const earned = earnedByUser.get(p.membership.userId) ?? 0;
            const baseline = includeBaseline ? p.membership.pointsBaseline : 0;
            return sum + earned + baseline;
          }, 0) / activeMembers.length;

    const fairness = memberProfiles.map((p) => {
      const earnedPoints = earnedByUser.get(p.membership.userId) ?? 0;
      const baseline = includeBaseline ? p.membership.pointsBaseline : 0;
      const effectivePoints = earnedPoints + baseline;
      return {
        userId: p.membership.userId,
        username: p.username,
        name: p.name,
        avatarColor: p.avatarColor,
        isAway: p.membership.isAway,
        earnedPoints,
        pointsBaseline: baseline,
        effectivePoints,
        balanceRelativeToAverage: p.membership.isAway
          ? 0
          : Math.round(effectivePoints - activeAverage),
      };
    });

    fairness.sort((a, b) => {
      if (a.isAway !== b.isAway) {
        return a.isAway ? 1 : -1;
      }
      if (b.balanceRelativeToAverage !== a.balanceRelativeToAverage) {
        return b.balanceRelativeToAverage - a.balanceRelativeToAverage;
      }
      return b.earnedPoints - a.earnedPoints;
    });

    const activeChores = allChores.filter((chore) => chore.archivedAt === undefined);
    activeChores.sort((a, b) => {
      const aDue = a.nextDueAt ?? Number.MAX_SAFE_INTEGER;
      const bDue = b.nextDueAt ?? Number.MAX_SAFE_INTEGER;
      if (aDue !== bDue) {
        return aDue - bDue;
      }
      return a.createdAt - b.createdAt;
    });

    const chores = await Promise.all(
      activeChores.map(async (chore) => {
        const scheduleType = chore.scheduleType ?? 'recurring';
        const assignmentMode = chore.assignmentMode ?? (chore.assignedTo ? 'fixed' : 'open');
        const choreCounts = tallyMapByChore.get(chore._id);
        const tallies = choreCounts
          ? await Promise.all(
              Array.from(choreCounts.entries()).map(async ([userId, count]) => {
                const profile = await resolveProfile(userId);
                return {
                  userId,
                  name: profile.name ?? `@${profile.username}`,
                  username: profile.username,
                  avatarColor: profile.avatarColor,
                  count,
                };
              }),
            )
          : [];
        tallies.sort((a, b) => {
          if (b.count !== a.count) {
            return b.count - a.count;
          }
          return a.name.localeCompare(b.name);
        });

        const completionCount = tallies.reduce((sum, entry) => sum + entry.count, 0);
        const latestLog = latestLogByChore.get(chore._id);
        const lastCompletedProfile = latestLog
          ? await resolveProfile(latestLog.completedBy)
          : undefined;

        return {
          id: chore._id,
          flatId: chore.flatId,
          title: chore.title,
          note: chore.note,
          points: chore.points,
          scheduleType,
          intervalDays: chore.intervalDays,
          assignmentMode,
          assignedTo: chore.assignedTo,
          lastCompletedAt: chore.lastCompletedAt,
          lastCompletedByName: lastCompletedProfile
            ? (lastCompletedProfile.name ?? `@${lastCompletedProfile.username}`)
            : undefined,
          nextDueAt: chore.nextDueAt,
          createdAt: chore.createdAt,
          completionCount,
          tallies,
        };
      }),
    );

    const sortedLogs = [...allLogs]
      .sort((a, b) => b.completedAt - a.completedAt)
      .slice(0, MAX_RECENT_LOGS);

    const recentLogs = await Promise.all(
      sortedLogs.map(async (log) => {
        const profile = await resolveProfile(log.completedBy);
        const loggerProfile = log.loggedBy ? await resolveProfile(log.loggedBy) : undefined;

        return {
          id: log._id,
          choreId: log.choreId,
          choreTitle: choreTitleById.get(log.choreId) ?? 'Archived chore',
          completedBy: log.completedBy,
          completedByName: profile.name ?? `@${profile.username}`,
          completedByUsername: profile.username,
          completedByAvatarColor: profile.avatarColor,
          loggedBy: log.loggedBy,
          loggedByName: loggerProfile
            ? (loggerProfile.name ?? `@${loggerProfile.username}`)
            : undefined,
          pointsAwarded: log.pointsAwarded,
          completedAt: log.completedAt,
        };
      }),
    );

    return {
      window: activeWindow,
      choresResetAt: flat?.choresResetAt,
      chores,
      fairness,
      recentLogs,
    };
  },
});

export const createChore = mutation({
  args: {
    flatId: v.id('flats'),
    title: v.string(),
    note: v.optional(v.string()),
    points: v.number(),
    scheduleType: v.optional(scheduleTypeValidator),
    intervalDays: v.optional(v.number()),
    assignmentMode: v.optional(assignmentModeValidator),
    assignedTo: v.optional(v.id('users')),
    dueNow: v.optional(v.boolean()),
  },
  returns: v.object({
    choreId: v.id('chores'),
    assignedTo: v.optional(v.id('users')),
  }),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);
    const { trimmedTitle, points } = validateChoreTitleAndPoints(args.title, args.points);
    const scheduleType = args.scheduleType ?? 'recurring';
    const assignmentMode = args.assignmentMode ?? (args.assignedTo ? 'fixed' : 'open');

    const now = Date.now();
    let intervalDays: number | undefined;
    let nextDueAt: number | undefined;
    if (scheduleType === 'recurring') {
      intervalDays = validateIntervalDays(args.intervalDays);
      const dueNow = args.dueNow ?? true;
      nextDueAt = dueNow ? now : now + intervalDays * MS_PER_DAY;
    }

    let resolvedAssignee: Id<'users'> | undefined;
    if (assignmentMode === 'fixed') {
      if (args.assignedTo === undefined) {
        throw new ConvexError({
          code: 'INVALID_INPUT',
          message: 'Pick a roommate for a fixed assignment.',
        });
      }
      await assertUserInFlat(ctx, args.flatId, args.assignedTo);
      resolvedAssignee = args.assignedTo;
    } else if (assignmentMode === 'rotating') {
      if (args.assignedTo !== undefined) {
        await assertUserInFlat(ctx, args.flatId, args.assignedTo);
        resolvedAssignee = args.assignedTo;
      } else {
        resolvedAssignee = await pickNextRotatingAssigneeForFlat(
          ctx,
          args.flatId,
          undefined,
          undefined,
        );
      }
    }

    const trimmedNote = args.note?.trim();
    const choreId = await ctx.db.insert('chores', {
      flatId: args.flatId,
      title: trimmedTitle,
      note: trimmedNote && trimmedNote.length > 0 ? trimmedNote.slice(0, 300) : undefined,
      points,
      scheduleType,
      intervalDays,
      assignmentMode,
      assignedTo: resolvedAssignee,
      nextDueAt,
      createdAt: now,
    });

    return { choreId, assignedTo: resolvedAssignee };
  },
});

export const updateChore = mutation({
  args: {
    choreId: v.id('chores'),
    title: v.string(),
    note: v.optional(v.string()),
    points: v.number(),
    scheduleType: v.optional(scheduleTypeValidator),
    intervalDays: v.optional(v.number()),
    assignmentMode: v.optional(assignmentModeValidator),
    assignedTo: v.optional(v.id('users')),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const chore = await ctx.db.get('chores', args.choreId);
    if (chore === null) {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Chore not found.',
      });
    }

    await requireFlatMembership(ctx, chore.flatId);
    const { trimmedTitle, points } = validateChoreTitleAndPoints(args.title, args.points);
    const scheduleType = args.scheduleType ?? chore.scheduleType ?? 'recurring';
    const assignmentMode =
      args.assignmentMode ?? (args.assignedTo !== undefined ? 'fixed' : 'open');

    let intervalDays: number | undefined;
    let nextDueAt: number | undefined;
    if (scheduleType === 'recurring') {
      intervalDays = validateIntervalDays(args.intervalDays ?? chore.intervalDays);
      nextDueAt =
        chore.lastCompletedAt !== undefined
          ? chore.lastCompletedAt + intervalDays * MS_PER_DAY
          : (chore.nextDueAt ?? Date.now());
    }

    let resolvedAssignee: Id<'users'> | undefined;
    if (assignmentMode === 'fixed') {
      if (args.assignedTo === undefined) {
        throw new ConvexError({
          code: 'INVALID_INPUT',
          message: 'Pick a roommate for a fixed assignment.',
        });
      }
      await assertUserInFlat(ctx, chore.flatId, args.assignedTo);
      resolvedAssignee = args.assignedTo;
    } else if (assignmentMode === 'rotating') {
      if (args.assignedTo !== undefined) {
        await assertUserInFlat(ctx, chore.flatId, args.assignedTo);
        resolvedAssignee = args.assignedTo;
      } else {
        resolvedAssignee = await pickNextRotatingAssigneeForFlat(
          ctx,
          chore.flatId,
          chore._id,
          undefined,
        );
      }
    }

    const trimmedNote = args.note?.trim();
    await ctx.db.patch('chores', chore._id, {
      title: trimmedTitle,
      note:
        args.note !== undefined
          ? trimmedNote && trimmedNote.length > 0
            ? trimmedNote.slice(0, 300)
            : undefined
          : chore.note,
      points,
      scheduleType,
      intervalDays,
      assignmentMode,
      assignedTo: resolvedAssignee,
      nextDueAt,
    });

    return null;
  },
});

export const removeChore = mutation({
  args: {
    choreId: v.id('chores'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const chore = await ctx.db.get('chores', args.choreId);
    if (chore === null) {
      return null;
    }

    await requireFlatMembership(ctx, chore.flatId);
    await ctx.db.delete('chores', chore._id);
    return null;
  },
});

export const completeChore = mutation({
  args: {
    choreId: v.id('chores'),
    creditedToUserId: v.optional(v.id('users')),
  },
  returns: v.object({
    logId: v.id('choreLogs'),
    pointsAwarded: v.number(),
    completedBy: v.id('users'),
    nextDueAt: v.optional(v.number()),
    nextAssignedTo: v.optional(v.id('users')),
  }),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const chore = await ctx.db.get('chores', args.choreId);
    if (chore === null) {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Chore not found.',
      });
    }

    const { userId } = await requireFlatMembership(ctx, chore.flatId);
    let creditedUserId = userId;
    if (args.creditedToUserId !== undefined && args.creditedToUserId !== userId) {
      await assertUserInFlat(ctx, chore.flatId, args.creditedToUserId);
      creditedUserId = args.creditedToUserId;
    }

    const now = Date.now();
    const scheduleType = chore.scheduleType ?? 'recurring';
    const assignmentMode = chore.assignmentMode ?? (chore.assignedTo ? 'fixed' : 'open');

    const logId = await ctx.db.insert('choreLogs', {
      flatId: chore.flatId,
      choreId: chore._id,
      completedBy: creditedUserId,
      loggedBy: creditedUserId !== userId ? userId : undefined,
      pointsAwarded: chore.points,
      completedAt: now,
    });

    const nextDueAt =
      scheduleType === 'recurring' ? now + (chore.intervalDays ?? 7) * MS_PER_DAY : undefined;

    let nextAssignedTo = chore.assignedTo;
    if (assignmentMode === 'rotating' && scheduleType !== 'one_off') {
      nextAssignedTo = await pickNextRotatingAssigneeForFlat(
        ctx,
        chore.flatId,
        chore._id,
        creditedUserId,
      );
    }

    await ctx.db.patch('chores', chore._id, {
      lastCompletedAt: now,
      nextDueAt,
      assignedTo: nextAssignedTo,
      archivedAt: scheduleType === 'one_off' ? now : undefined,
    });

    return {
      logId,
      pointsAwarded: chore.points,
      completedBy: creditedUserId,
      nextDueAt,
      nextAssignedTo,
    };
  },
});

export const undoChoreLog = mutation({
  args: {
    logId: v.id('choreLogs'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const log = await ctx.db.get('choreLogs', args.logId);
    if (log === null) {
      return null;
    }

    await requireFlatMembership(ctx, log.flatId);

    if (Date.now() - log.completedAt > UNDO_WINDOW_MS) {
      throw new ConvexError({
        code: 'UNDO_EXPIRED',
        message: 'Completions older than 24 hours can no longer be undone.',
      });
    }

    await ctx.db.delete('choreLogs', log._id);

    const chore = await ctx.db.get('chores', log.choreId);
    if (chore !== null) {
      const scheduleType = chore.scheduleType ?? 'recurring';
      const assignmentMode = chore.assignmentMode ?? (chore.assignedTo ? 'fixed' : 'open');
      const remainingLogs = await ctx.db
        .query('choreLogs')
        .withIndex('by_chore', (q) => q.eq('choreId', chore._id))
        .collect();

      remainingLogs.sort((a, b) => b.completedAt - a.completedAt);
      const latest = remainingLogs[0];

      const nextLastCompletedAt = latest?.completedAt;
      const nextDueAt =
        scheduleType === 'recurring'
          ? latest !== undefined
            ? latest.completedAt + (chore.intervalDays ?? 7) * MS_PER_DAY
            : Date.now()
          : undefined;

      await ctx.db.patch('chores', chore._id, {
        lastCompletedAt: nextLastCompletedAt,
        nextDueAt,
        archivedAt: scheduleType === 'one_off' ? undefined : chore.archivedAt,
        assignedTo: assignmentMode === 'rotating' ? log.completedBy : chore.assignedTo,
      });
    }

    return null;
  },
});

export const resetFairness = mutation({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.object({
    resetAt: v.number(),
  }),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);
    const now = Date.now();

    await ctx.db.patch('flats', args.flatId, { choresResetAt: now });

    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
      .collect();

    await Promise.all(
      memberships.map((membership) =>
        ctx.db.patch('memberships', membership._id, { pointsBaseline: 0 }),
      ),
    );

    return { resetAt: now };
  },
});

export const snoozeChore = mutation({
  args: {
    choreId: v.id('chores'),
    days: v.number(),
  },
  returns: v.object({
    nextDueAt: v.number(),
  }),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    if (!Number.isInteger(args.days) || args.days < 1 || args.days > 7) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Snooze must be between 1 and 7 days.',
      });
    }

    const chore = await ctx.db.get('chores', args.choreId);
    if (chore === null || chore.archivedAt !== undefined) {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Chore not found.',
      });
    }

    await requireFlatMembership(ctx, chore.flatId);
    const scheduleType = chore.scheduleType ?? 'recurring';
    if (scheduleType !== 'recurring') {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Only recurring chores can be snoozed.',
      });
    }

    const now = Date.now();
    const base = Math.max(now, chore.nextDueAt ?? now);
    const nextDueAt = base + args.days * MS_PER_DAY;

    await ctx.db.patch('chores', chore._id, {
      nextDueAt,
      lastReminderSentAt: undefined,
    });

    return { nextDueAt };
  },
});
