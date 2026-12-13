import { ConvexError, v } from 'convex/values';

import { components } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { mutation, query } from './_generated/server';
import { requireAuthUserId, requireFlatMembership } from './model/auth';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_RECENT_LOGS = 30;

const choreValidator = v.object({
  id: v.id('chores'),
  flatId: v.id('flats'),
  title: v.string(),
  points: v.number(),
  intervalDays: v.number(),
  assignedTo: v.optional(v.id('users')),
  lastCompletedAt: v.optional(v.number()),
  nextDueAt: v.number(),
  createdAt: v.number(),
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
  pointsAwarded: v.number(),
  completedAt: v.number(),
});

function validateChoreFields(title: string, points: number, intervalDays: number) {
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
  if (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 365) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Repeat interval must be between 1 and 365 days.',
    });
  }
  return { trimmedTitle, points, intervalDays };
}

export const getOverview = query({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.object({
    chores: v.array(choreValidator),
    fairness: v.array(fairnessEntryValidator),
    recentLogs: v.array(recentLogValidator),
  }),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);

    const [chores, logs, memberships] = await Promise.all([
      ctx.db
        .query('chores')
        .withIndex('by_flat_and_due', (q) => q.eq('flatId', args.flatId))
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

    const choreTitleById = new Map<Id<'chores'>, string>();
    for (const chore of chores) {
      choreTitleById.set(chore._id, chore.title);
    }

    const earnedByUser = new Map<Id<'users'>, number>();
    for (const log of logs) {
      earnedByUser.set(
        log.completedBy,
        (earnedByUser.get(log.completedBy) ?? 0) + log.pointsAwarded,
      );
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
          avatarColor: user?.avatarColor ?? '#2563EB',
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

    const activeMembers = memberProfiles.filter((p) => !p.membership.isAway);
    const activeAverage =
      activeMembers.length === 0
        ? 0
        : activeMembers.reduce(
            (sum, p) =>
              sum + (earnedByUser.get(p.membership.userId) ?? 0) + p.membership.pointsBaseline,
            0,
          ) / activeMembers.length;

    const fairness = memberProfiles.map((p) => {
      const earnedPoints = earnedByUser.get(p.membership.userId) ?? 0;
      const effectivePoints = earnedPoints + p.membership.pointsBaseline;
      return {
        userId: p.membership.userId,
        username: p.username,
        name: p.name,
        avatarColor: p.avatarColor,
        isAway: p.membership.isAway,
        earnedPoints,
        pointsBaseline: p.membership.pointsBaseline,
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

    const sortedLogs = [...logs]
      .sort((a, b) => b.completedAt - a.completedAt)
      .slice(0, MAX_RECENT_LOGS);

    const recentLogs = await Promise.all(
      sortedLogs.map(async (log) => {
        let profile = profileByUserId.get(log.completedBy);
        if (!profile) {
          const [user, username] = await Promise.all([
            ctx.db.get('users', log.completedBy),
            ctx.runQuery(components.authUsername.public.getUsername, { userId: log.completedBy }),
          ]);
          profile = {
            username: username ?? 'roommate',
            name: user?.name,
            avatarColor: user?.avatarColor ?? '#737373',
          };
        }

        return {
          id: log._id,
          choreId: log.choreId,
          choreTitle: choreTitleById.get(log.choreId) ?? 'Archived chore',
          completedBy: log.completedBy,
          completedByName: profile.name ?? `@${profile.username}`,
          completedByUsername: profile.username,
          completedByAvatarColor: profile.avatarColor,
          pointsAwarded: log.pointsAwarded,
          completedAt: log.completedAt,
        };
      }),
    );

    return {
      chores: chores.map((chore) => ({
        id: chore._id,
        flatId: chore.flatId,
        title: chore.title,
        points: chore.points,
        intervalDays: chore.intervalDays,
        assignedTo: chore.assignedTo,
        lastCompletedAt: chore.lastCompletedAt,
        nextDueAt: chore.nextDueAt,
        createdAt: chore.createdAt,
      })),
      fairness,
      recentLogs,
    };
  },
});

export const createChore = mutation({
  args: {
    flatId: v.id('flats'),
    title: v.string(),
    points: v.number(),
    intervalDays: v.number(),
    assignedTo: v.optional(v.id('users')),
    dueNow: v.optional(v.boolean()),
  },
  returns: v.object({
    choreId: v.id('chores'),
  }),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);
    const { trimmedTitle, points, intervalDays } = validateChoreFields(
      args.title,
      args.points,
      args.intervalDays,
    );

    if (args.assignedTo !== undefined) {
      const assigneeId = args.assignedTo;
      const assigneeMembership = await ctx.db
        .query('memberships')
        .withIndex('by_flat_and_user', (q) => q.eq('flatId', args.flatId).eq('userId', assigneeId))
        .unique();
      if (assigneeMembership === null) {
        throw new ConvexError({
          code: 'FORBIDDEN',
          message: 'Assigned roommate must belong to this flat.',
        });
      }
    }

    const now = Date.now();
    const dueNow = args.dueNow ?? true;
    const nextDueAt = dueNow ? now : now + intervalDays * MS_PER_DAY;

    const choreId = await ctx.db.insert('chores', {
      flatId: args.flatId,
      title: trimmedTitle,
      points,
      intervalDays,
      assignedTo: args.assignedTo,
      nextDueAt,
      createdAt: now,
    });

    return { choreId };
  },
});

export const updateChore = mutation({
  args: {
    choreId: v.id('chores'),
    title: v.string(),
    points: v.number(),
    intervalDays: v.number(),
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
    const { trimmedTitle, points, intervalDays } = validateChoreFields(
      args.title,
      args.points,
      args.intervalDays,
    );

    if (args.assignedTo !== undefined) {
      const assigneeId = args.assignedTo;
      const assigneeMembership = await ctx.db
        .query('memberships')
        .withIndex('by_flat_and_user', (q) => q.eq('flatId', chore.flatId).eq('userId', assigneeId))
        .unique();
      if (assigneeMembership === null) {
        throw new ConvexError({
          code: 'FORBIDDEN',
          message: 'Assigned roommate must belong to this flat.',
        });
      }
    }

    const nextDueAt =
      chore.lastCompletedAt !== undefined
        ? chore.lastCompletedAt + intervalDays * MS_PER_DAY
        : chore.nextDueAt;

    await ctx.db.patch('chores', chore._id, {
      title: trimmedTitle,
      points,
      intervalDays,
      assignedTo: args.assignedTo,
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
  },
  returns: v.object({
    logId: v.id('choreLogs'),
    pointsAwarded: v.number(),
    nextDueAt: v.number(),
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
    const now = Date.now();
    const nextDueAt = now + chore.intervalDays * MS_PER_DAY;

    const logId = await ctx.db.insert('choreLogs', {
      flatId: chore.flatId,
      choreId: chore._id,
      completedBy: userId,
      pointsAwarded: chore.points,
      completedAt: now,
    });

    await ctx.db.patch('chores', chore._id, {
      lastCompletedAt: now,
      nextDueAt,
    });

    return {
      logId,
      pointsAwarded: chore.points,
      nextDueAt,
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

    const { userId, membership } = await requireFlatMembership(ctx, log.flatId);

    if (log.completedBy !== userId && membership.role !== 'admin') {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Only the roommate who completed this chore or a flat admin can undo it.',
      });
    }

    if (Date.now() - log.completedAt > UNDO_WINDOW_MS) {
      throw new ConvexError({
        code: 'UNDO_EXPIRED',
        message: 'Completions older than 24 hours can no longer be undone.',
      });
    }

    await ctx.db.delete('choreLogs', log._id);

    const chore = await ctx.db.get('chores', log.choreId);
    if (chore !== null) {
      const remainingLogs = await ctx.db
        .query('choreLogs')
        .withIndex('by_chore', (q) => q.eq('choreId', chore._id))
        .collect();

      if (remainingLogs.length === 0) {
        await ctx.db.patch('chores', chore._id, {
          lastCompletedAt: undefined,
          nextDueAt: Date.now(),
        });
      } else {
        remainingLogs.sort((a, b) => b.completedAt - a.completedAt);
        const latest = remainingLogs[0];
        if (latest !== undefined) {
          await ctx.db.patch('chores', chore._id, {
            lastCompletedAt: latest.completedAt,
            nextDueAt: latest.completedAt + chore.intervalDays * MS_PER_DAY,
          });
        }
      }
    }

    return null;
  },
});
