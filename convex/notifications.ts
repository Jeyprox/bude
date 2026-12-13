import { ConvexError, v } from 'convex/values';

import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { internalAction, internalMutation, mutation, query } from './_generated/server';
import type { MutationCtx } from './_generated/server';
import { requireAuthUserId } from './model/auth';

const MAX_TOKENS_PER_USER = 10;
const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const EXPO_CHUNK_SIZE = 100;
const OVERDUE_REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const EXPO_TOKEN_RE = /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/;

export function formatMoneyForNotification(amountCents: number, currency: string): string {
  const value = (amountCents / 100).toFixed(2);
  switch (currency) {
    case 'EUR':
      return `€${value}`;
    case 'USD':
      return `$${value}`;
    case 'GBP':
      return `£${value}`;
    default:
      return `${currency} ${value}`;
  }
}

export async function scheduleUserPushNotifications(
  ctx: MutationCtx,
  args: {
    recipientUserIds: readonly Id<'users'>[];
    excludeUserId?: Id<'users'>;
    title: string;
    body: string;
    route?: string;
  },
): Promise<{ queuedCount: number; notifiedUserCount: number }> {
  const uniqueRecipients = Array.from(new Set(args.recipientUserIds)).filter(
    (id) => id !== args.excludeUserId,
  );

  const messages: {
    to: string;
    userId: Id<'users'>;
    title: string;
    body: string;
    data?: { route?: string };
  }[] = [];
  let notifiedUserCount = 0;

  for (const userId of uniqueRecipients) {
    const user = await ctx.db.get('users', userId);
    if (!user) continue;
    if (user.notificationsEnabled === false) continue;
    if (user.pushTokens.length === 0) continue;

    let userHasValidToken = false;
    for (const token of user.pushTokens) {
      if (!EXPO_TOKEN_RE.test(token)) continue;
      userHasValidToken = true;
      messages.push({
        to: token,
        userId,
        title: args.title,
        body: args.body,
        data: args.route ? { route: args.route } : undefined,
      });
    }
    if (userHasValidToken) {
      notifiedUserCount += 1;
    }
  }

  if (messages.length > 0) {
    await ctx.scheduler.runAfter(0, internal.notifications.sendExpoPushBatch, {
      messages,
    });
  }

  return { queuedCount: messages.length, notifiedUserCount };
}

const pushMessageValidator = v.object({
  to: v.string(),
  userId: v.id('users'),
  title: v.string(),
  body: v.string(),
  data: v.optional(
    v.object({
      route: v.optional(v.string()),
    }),
  ),
});

export const getNotificationSettings = query({
  args: {},
  returns: v.object({
    enabled: v.boolean(),
    deviceCount: v.number(),
  }),
  handler: async (ctx) => {
    const userId = await requireAuthUserId(ctx);
    const user = await ctx.db.get('users', userId);
    if (!user) {
      return { enabled: true, deviceCount: 0 };
    }
    return {
      enabled: user.notificationsEnabled ?? true,
      deviceCount: user.pushTokens.length,
    };
  },
});

export const registerPushToken = mutation({
  args: {
    token: v.string(),
  },
  returns: v.object({
    registered: v.boolean(),
    deviceCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const userId = await requireAuthUserId(ctx);
    const trimmed = args.token.trim();

    if (!EXPO_TOKEN_RE.test(trimmed)) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Invalid Expo push token format.',
      });
    }

    const user = await ctx.db.get('users', userId);
    if (!user) {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'User profile not found.',
      });
    }

    const existing = user.pushTokens.filter((t) => t !== trimmed);
    const nextTokens = [trimmed, ...existing].slice(0, MAX_TOKENS_PER_USER);

    await ctx.db.patch('users', userId, {
      pushTokens: nextTokens,
    });

    return {
      registered: true,
      deviceCount: nextTokens.length,
    };
  },
});

export const unregisterPushToken = mutation({
  args: {
    token: v.string(),
  },
  returns: v.object({
    removed: v.boolean(),
    deviceCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const userId = await requireAuthUserId(ctx);
    const trimmed = args.token.trim();
    const user = await ctx.db.get('users', userId);
    if (!user) {
      return { removed: false, deviceCount: 0 };
    }

    const nextTokens = user.pushTokens.filter((t) => t !== trimmed);
    const removed = nextTokens.length !== user.pushTokens.length;
    if (removed) {
      await ctx.db.patch('users', userId, {
        pushTokens: nextTokens,
      });
    }

    return {
      removed,
      deviceCount: nextTokens.length,
    };
  },
});

export const setNotificationsEnabled = mutation({
  args: {
    enabled: v.boolean(),
  },
  returns: v.object({
    enabled: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const userId = await requireAuthUserId(ctx);
    await ctx.db.patch('users', userId, {
      notificationsEnabled: args.enabled,
    });
    return { enabled: args.enabled };
  },
});

export const pruneInvalidTokens = internalMutation({
  args: {
    removals: v.array(
      v.object({
        userId: v.id('users'),
        token: v.string(),
      }),
    ),
  },
  returns: v.object({
    prunedCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const byUser = new Map<Id<'users'>, Set<string>>();
    for (const entry of args.removals) {
      const set = byUser.get(entry.userId) ?? new Set<string>();
      set.add(entry.token);
      byUser.set(entry.userId, set);
    }

    let prunedCount = 0;
    for (const [userId, badTokens] of byUser.entries()) {
      const user = await ctx.db.get('users', userId);
      if (!user) continue;
      const filtered = user.pushTokens.filter((t) => !badTokens.has(t));
      const removed = user.pushTokens.length - filtered.length;
      if (removed > 0) {
        await ctx.db.patch('users', userId, { pushTokens: filtered });
        prunedCount += removed;
      }
    }

    return { prunedCount };
  },
});

interface ExpoPushTicket {
  status?: 'ok' | 'error';
  details?: {
    error?: string;
  };
}

export const sendExpoPushBatch = internalAction({
  args: {
    messages: v.array(pushMessageValidator),
  },
  returns: v.object({
    attempted: v.number(),
    pruned: v.number(),
  }),
  handler: async (ctx, args) => {
    if (args.messages.length === 0) {
      return { attempted: 0, pruned: 0 };
    }

    const invalidRemovals: { userId: Id<'users'>; token: string }[] = [];

    for (let offset = 0; offset < args.messages.length; offset += EXPO_CHUNK_SIZE) {
      const chunk = args.messages.slice(offset, offset + EXPO_CHUNK_SIZE);
      const payload = chunk.map((msg) => ({
        to: msg.to,
        sound: 'default',
        title: msg.title,
        body: msg.body,
        data: msg.data ?? {},
        channelId: 'default',
      }));

      try {
        const response = await fetch(EXPO_PUSH_ENDPOINT, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Accept-encoding': 'gzip, deflate',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          continue;
        }

        const json = (await response.json()) as { data?: ExpoPushTicket[] };
        const tickets = Array.isArray(json.data) ? json.data : [];
        for (let i = 0; i < tickets.length; i++) {
          const ticket = tickets[i];
          const source = chunk[i];
          if (
            ticket?.status === 'error' &&
            ticket.details?.error === 'DeviceNotRegistered' &&
            source
          ) {
            invalidRemovals.push({
              userId: source.userId,
              token: source.to,
            });
          }
        }
      } catch {
        // Best-effort push delivery; never fail calling mutations or cron jobs.
      }
    }

    if (invalidRemovals.length > 0) {
      await ctx.runMutation(internal.notifications.pruneInvalidTokens, {
        removals: invalidRemovals,
      });
    }

    return {
      attempted: args.messages.length,
      pruned: invalidRemovals.length,
    };
  },
});

export const dispatchToUsers = internalMutation({
  args: {
    recipientUserIds: v.array(v.id('users')),
    excludeUserId: v.optional(v.id('users')),
    title: v.string(),
    body: v.string(),
    route: v.optional(v.string()),
  },
  returns: v.object({
    queuedCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const result = await scheduleUserPushNotifications(ctx, args);
    return { queuedCount: result.queuedCount };
  },
});

export const sendOverdueChoreReminders = internalMutation({
  args: {
    nowMs: v.optional(v.number()),
  },
  returns: v.object({
    remindedChores: v.number(),
    queuedMessages: v.number(),
  }),
  handler: async (ctx, args) => {
    const now = args.nowMs ?? Date.now();
    const flats = await ctx.db.query('flats').collect();

    let remindedChores = 0;
    const allMessages: {
      to: string;
      userId: Id<'users'>;
      title: string;
      body: string;
      data?: { route?: string };
    }[] = [];

    for (const flat of flats) {
      const [chores, memberships] = await Promise.all([
        ctx.db
          .query('chores')
          .withIndex('by_flat', (q) => q.eq('flatId', flat._id))
          .collect(),
        ctx.db
          .query('memberships')
          .withIndex('by_flat', (q) => q.eq('flatId', flat._id))
          .collect(),
      ]);

      const activeMemberIds = memberships.filter((m) => !m.isAway).map((m) => m.userId);
      if (activeMemberIds.length === 0) continue;

      const activeMemberSet = new Set(activeMemberIds);

      for (const chore of chores) {
        if (chore.archivedAt !== undefined) continue;
        if (chore.nextDueAt === undefined || chore.nextDueAt > now) continue;
        if (
          chore.lastReminderSentAt !== undefined &&
          now - chore.lastReminderSentAt < OVERDUE_REMINDER_COOLDOWN_MS
        ) {
          continue;
        }

        const mode = chore.assignmentMode ?? (chore.assignedTo ? 'rotating' : 'open');
        const targetIds: Id<'users'>[] =
          mode !== 'open' && chore.assignedTo && activeMemberSet.has(chore.assignedTo)
            ? [chore.assignedTo]
            : activeMemberIds;

        let choreQueued = 0;
        for (const userId of targetIds) {
          const user = await ctx.db.get('users', userId);
          if (!user || user.notificationsEnabled === false || user.pushTokens.length === 0) {
            continue;
          }
          for (const token of user.pushTokens) {
            if (!EXPO_TOKEN_RE.test(token)) continue;
            allMessages.push({
              to: token,
              userId,
              title: `Chore overdue: ${chore.title}`,
              body: `Time to take care of ${chore.title} in ${flat.name}.`,
              data: { route: '/(tabs)/(chores)' },
            });
            choreQueued += 1;
          }
        }

        await ctx.db.patch('chores', chore._id, {
          lastReminderSentAt: now,
        });
        if (choreQueued > 0) {
          remindedChores += 1;
        }
      }
    }

    if (allMessages.length > 0) {
      await ctx.scheduler.runAfter(0, internal.notifications.sendExpoPushBatch, {
        messages: allMessages,
      });
    }

    return {
      remindedChores,
      queuedMessages: allMessages.length,
    };
  },
});
