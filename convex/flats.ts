import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';

import { components } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { mutation, query } from './_generated/server';
import type { MutationCtx } from './_generated/server';
import { requireAuthUserId, requireFlatMembership } from './model/auth';

const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 6;
const SUPPORTED_CURRENCIES = ['EUR', 'CHF', 'USD', 'GBP'] as const;

const currencyValidator = v.union(
  v.literal('EUR'),
  v.literal('CHF'),
  v.literal('USD'),
  v.literal('GBP'),
);

const memberValidator = v.object({
  membershipId: v.id('memberships'),
  userId: v.id('users'),
  username: v.string(),
  name: v.optional(v.string()),
  avatarColor: v.string(),
  paypalHandle: v.optional(v.string()),
  iban: v.optional(v.string()),
  isAway: v.boolean(),
  awaySince: v.optional(v.number()),
  pointsBaseline: v.number(),
  joinedAt: v.number(),
});

async function generateUniqueInviteCode(ctx: MutationCtx): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    let code = '';
    for (let i = 0; i < INVITE_CODE_LENGTH; i += 1) {
      const idx = Math.floor(Math.random() * INVITE_ALPHABET.length);
      code += INVITE_ALPHABET[idx] ?? 'A';
    }

    const existing = await ctx.db
      .query('flats')
      .withIndex('by_invite_code', (q) => q.eq('inviteCode', code))
      .unique();
    if (existing === null) {
      return code;
    }
  }

  throw new ConvexError({
    code: 'INTERNAL',
    message: 'Could not generate a unique invite code. Please try again.',
  });
}

async function computeReentryBaselineForFlat(
  ctx: MutationCtx,
  flatId: Id<'flats'>,
  targetUserId: Id<'users'>,
): Promise<number> {
  const [flat, memberships, choreLogs] = await Promise.all([
    ctx.db.get('flats', flatId),
    ctx.db
      .query('memberships')
      .withIndex('by_flat', (q) => q.eq('flatId', flatId))
      .collect(),
    ctx.db
      .query('choreLogs')
      .withIndex('by_flat', (q) => q.eq('flatId', flatId))
      .collect(),
  ]);

  const resetAt = flat?.choresResetAt ?? 0;
  const earnedByUser = new Map<Id<'users'>, number>();
  for (const log of choreLogs) {
    if (log.completedAt < resetAt) {
      continue;
    }
    earnedByUser.set(log.completedBy, (earnedByUser.get(log.completedBy) ?? 0) + log.pointsAwarded);
  }

  const activeOthers = memberships.filter((m) => !m.isAway && m.userId !== targetUserId);
  if (activeOthers.length === 0) {
    return 0;
  }

  const activeAverage =
    activeOthers.reduce(
      (sum, member) => sum + (earnedByUser.get(member.userId) ?? 0) + member.pointsBaseline,
      0,
    ) / activeOthers.length;

  const targetEarned = earnedByUser.get(targetUserId) ?? 0;
  return Math.round(activeAverage - targetEarned);
}

export const getMyFlat = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      flat: v.object({
        id: v.id('flats'),
        name: v.string(),
        inviteCode: v.string(),
        currency: v.string(),
        webhookToken: v.optional(v.string()),
        createdAt: v.number(),
      }),
      myMembership: v.object({
        id: v.id('memberships'),
        isAway: v.boolean(),
        awaySince: v.optional(v.number()),
        pointsBaseline: v.number(),
        joinedAt: v.number(),
      }),
      members: v.array(memberValidator),
    }),
  ),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) {
      return null;
    }

    const myMembership = await ctx.db
      .query('memberships')
      .withIndex('by_user', (q) => q.eq('userId', userId))
      .first();

    if (myMembership === null) {
      return null;
    }

    const flat = await ctx.db.get('flats', myMembership.flatId);
    if (flat === null) {
      return null;
    }

    const allMemberships = await ctx.db
      .query('memberships')
      .withIndex('by_flat', (q) => q.eq('flatId', flat._id))
      .collect();

    const members = await Promise.all(
      allMemberships.map(async (membership) => {
        const [user, username] = await Promise.all([
          ctx.db.get('users', membership.userId),
          ctx.runQuery(components.authUsername.public.getUsername, { userId: membership.userId }),
        ]);

        return {
          membershipId: membership._id,
          userId: membership.userId,
          username: username ?? 'roommate',
          name: user?.name,
          avatarColor: user?.avatarColor ?? '#2563EB',
          paypalHandle: user?.paypalHandle,
          iban: user?.iban,
          isAway: membership.isAway,
          awaySince: membership.awaySince,
          pointsBaseline: membership.pointsBaseline,
          joinedAt: membership.joinedAt,
        };
      }),
    );

    members.sort((a, b) => a.joinedAt - b.joinedAt);

    return {
      flat: {
        id: flat._id,
        name: flat.name,
        inviteCode: flat.inviteCode,
        currency: flat.currency,
        webhookToken: flat.webhookToken,
        createdAt: flat.createdAt,
      },
      myMembership: {
        id: myMembership._id,
        isAway: myMembership.isAway,
        awaySince: myMembership.awaySince,
        pointsBaseline: myMembership.pointsBaseline,
        joinedAt: myMembership.joinedAt,
      },
      members,
    };
  },
});

export const createFlat = mutation({
  args: {
    name: v.string(),
    currency: v.optional(currencyValidator),
  },
  returns: v.object({
    flatId: v.id('flats'),
    inviteCode: v.string(),
  }),
  handler: async (ctx, args) => {
    const userId = await requireAuthUserId(ctx);
    const trimmedName = args.name.trim();
    if (trimmedName.length === 0 || trimmedName.length > 60) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Flat name must be between 1 and 60 characters.',
      });
    }

    const existingMembership = await ctx.db
      .query('memberships')
      .withIndex('by_user', (q) => q.eq('userId', userId))
      .first();

    if (existingMembership !== null) {
      throw new ConvexError({
        code: 'ALREADY_IN_FLAT',
        message: 'Leave your current flat before creating a new one.',
      });
    }

    const currency = args.currency ?? SUPPORTED_CURRENCIES[0];
    const inviteCode = await generateUniqueInviteCode(ctx);
    const now = Date.now();

    const flatId = await ctx.db.insert('flats', {
      name: trimmedName,
      inviteCode,
      currency,
      createdAt: now,
    });

    await ctx.db.insert('memberships', {
      flatId,
      userId,
      isAway: false,
      pointsBaseline: 0,
      joinedAt: now,
    });

    return { flatId, inviteCode };
  },
});

export const joinFlatByInviteCode = mutation({
  args: {
    inviteCode: v.string(),
  },
  returns: v.object({
    flatId: v.id('flats'),
  }),
  handler: async (ctx, args) => {
    const userId = await requireAuthUserId(ctx);
    const normalizedCode = args.inviteCode.trim().toUpperCase();

    if (normalizedCode.length !== INVITE_CODE_LENGTH) {
      throw new ConvexError({
        code: 'INVALID_INVITE_CODE',
        message: 'Invite codes are 6 characters long.',
      });
    }

    const flat = await ctx.db
      .query('flats')
      .withIndex('by_invite_code', (q) => q.eq('inviteCode', normalizedCode))
      .unique();

    if (flat === null) {
      throw new ConvexError({
        code: 'FLAT_NOT_FOUND',
        message: 'No flat matches that invite code.',
      });
    }

    const existingMembership = await ctx.db
      .query('memberships')
      .withIndex('by_user', (q) => q.eq('userId', userId))
      .first();

    if (existingMembership !== null) {
      if (existingMembership.flatId === flat._id) {
        return { flatId: flat._id };
      }
      throw new ConvexError({
        code: 'ALREADY_IN_FLAT',
        message: 'Leave your current flat before joining another one.',
      });
    }

    const pointsBaseline = await computeReentryBaselineForFlat(ctx, flat._id, userId);

    await ctx.db.insert('memberships', {
      flatId: flat._id,
      userId,
      isAway: false,
      pointsBaseline,
      joinedAt: Date.now(),
    });

    return { flatId: flat._id };
  },
});

export const regenerateInviteCode = mutation({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.object({
    inviteCode: v.string(),
  }),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);
    const inviteCode = await generateUniqueInviteCode(ctx);
    await ctx.db.patch('flats', args.flatId, { inviteCode });
    return { inviteCode };
  },
});

export const setAwayMode = mutation({
  args: {
    flatId: v.id('flats'),
    isAway: v.boolean(),
  },
  returns: v.object({
    isAway: v.boolean(),
    pointsBaseline: v.number(),
  }),
  handler: async (ctx, args) => {
    const { userId, membership } = await requireFlatMembership(ctx, args.flatId);

    if (membership.isAway === args.isAway) {
      return {
        isAway: membership.isAway,
        pointsBaseline: membership.pointsBaseline,
      };
    }

    if (args.isAway) {
      await ctx.db.patch('memberships', membership._id, {
        isAway: true,
        awaySince: Date.now(),
      });
      return {
        isAway: true,
        pointsBaseline: membership.pointsBaseline,
      };
    }

    const pointsBaseline = await computeReentryBaselineForFlat(ctx, args.flatId, userId);
    await ctx.db.patch('memberships', membership._id, {
      isAway: false,
      awaySince: undefined,
      pointsBaseline,
    });

    return {
      isAway: false,
      pointsBaseline,
    };
  },
});

export const leaveFlat = mutation({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { membership } = await requireFlatMembership(ctx, args.flatId);

    const remainingMembers = (
      await ctx.db
        .query('memberships')
        .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
        .collect()
    ).filter((m) => m._id !== membership._id);

    await ctx.db.delete('memberships', membership._id);

    if (remainingMembers.length === 0) {
      await ctx.db.delete('flats', args.flatId);
    }

    return null;
  },
});

export const rotateWebhookToken = mutation({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.object({
    webhookToken: v.string(),
  }),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);
    const bytes = new Uint8Array(20);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const webhookToken = `shd_${hex}`;
    await ctx.db.patch('flats', args.flatId, { webhookToken });
    return { webhookToken };
  },
});

export const revokeWebhookToken = mutation({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);
    await ctx.db.patch('flats', args.flatId, { webhookToken: undefined });
    return null;
  },
});
