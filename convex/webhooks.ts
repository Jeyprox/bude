import { v } from 'convex/values';

import { internalMutation } from './_generated/server';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const addShoppingFromWebhook = internalMutation({
  args: {
    webhookToken: v.string(),
    name: v.string(),
    quantity: v.optional(v.string()),
    store: v.optional(v.string()),
    category: v.optional(v.string()),
  },
  returns: v.union(
    v.object({
      ok: v.literal(true),
      itemId: v.id('shoppingItems'),
      name: v.string(),
    }),
    v.object({
      ok: v.literal(false),
      status: v.number(),
      error: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    const flat = await ctx.db
      .query('flats')
      .withIndex('by_webhook_token', (q) => q.eq('webhookToken', args.webhookToken))
      .unique();
    if (!flat) {
      return { ok: false as const, status: 401, error: 'Invalid webhook token.' };
    }

    const trimmedName = args.name.trim();
    if (trimmedName.length === 0 || trimmedName.length > 80) {
      return { ok: false as const, status: 400, error: 'Item name must be 1–80 characters.' };
    }

    const firstMember = await ctx.db
      .query('memberships')
      .withIndex('by_flat', (q) => q.eq('flatId', flat._id))
      .first();
    if (!firstMember) {
      return { ok: false as const, status: 404, error: 'Flat has no active members.' };
    }

    const normalizedName = trimmedName.toLowerCase();
    const existingCatalog = await ctx.db
      .query('itemCatalog')
      .withIndex('by_flat_and_name', (q) =>
        q.eq('flatId', flat._id).eq('normalizedName', normalizedName),
      )
      .unique();

    const category = args.category?.trim() || existingCatalog?.defaultCategory;
    const store = args.store?.trim() || existingCatalog?.defaultStore;
    const quantity = args.quantity?.trim() || undefined;

    const itemId = await ctx.db.insert('shoppingItems', {
      flatId: flat._id,
      name: trimmedName,
      category,
      store,
      quantity,
      isChecked: false,
      createdBy: firstMember.userId,
      createdAt: Date.now(),
    });

    if (existingCatalog) {
      await ctx.db.patch('itemCatalog', existingCatalog._id, {
        useCount: existingCatalog.useCount + 1,
        defaultCategory: category ?? existingCatalog.defaultCategory,
        defaultStore: store ?? existingCatalog.defaultStore,
      });
    } else {
      await ctx.db.insert('itemCatalog', {
        flatId: flat._id,
        normalizedName,
        displayName: trimmedName,
        defaultCategory: category,
        defaultStore: store,
        useCount: 1,
      });
    }

    return { ok: true as const, itemId, name: trimmedName };
  },
});

export const completeChoreFromWebhook = internalMutation({
  args: {
    webhookToken: v.string(),
    title: v.string(),
  },
  returns: v.union(
    v.object({
      ok: v.literal(true),
      choreTitle: v.string(),
      pointsAwarded: v.number(),
    }),
    v.object({
      ok: v.literal(false),
      status: v.number(),
      error: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    const flat = await ctx.db
      .query('flats')
      .withIndex('by_webhook_token', (q) => q.eq('webhookToken', args.webhookToken))
      .unique();
    if (!flat) {
      return { ok: false as const, status: 401, error: 'Invalid webhook token.' };
    }

    const target = args.title.trim().toLowerCase();
    if (target.length === 0) {
      return { ok: false as const, status: 400, error: 'Chore title is required.' };
    }

    const allChores = await ctx.db
      .query('chores')
      .withIndex('by_flat', (q) => q.eq('flatId', flat._id))
      .collect();

    const chore = allChores.find(
      (c) => c.archivedAt === undefined && c.title.trim().toLowerCase() === target,
    );
    if (!chore) {
      return { ok: false as const, status: 404, error: `No active chore named "${args.title}".` };
    }

    const firstMember = await ctx.db
      .query('memberships')
      .withIndex('by_flat', (q) => q.eq('flatId', flat._id))
      .first();
    const creditedUserId = chore.assignedTo ?? firstMember?.userId;
    if (!creditedUserId) {
      return { ok: false as const, status: 404, error: 'Flat has no active members.' };
    }

    const now = Date.now();
    await ctx.db.insert('choreLogs', {
      flatId: flat._id,
      choreId: chore._id,
      completedBy: creditedUserId,
      pointsAwarded: chore.points,
      completedAt: now,
    });

    const scheduleType = chore.scheduleType ?? 'recurring';
    if (scheduleType === 'one_off') {
      await ctx.db.patch('chores', chore._id, {
        lastCompletedAt: now,
        archivedAt: now,
      });
    } else if (scheduleType === 'recurring') {
      const intervalDays = chore.intervalDays ?? 7;
      await ctx.db.patch('chores', chore._id, {
        lastCompletedAt: now,
        nextDueAt: now + intervalDays * MS_PER_DAY,
      });
    } else {
      await ctx.db.patch('chores', chore._id, {
        lastCompletedAt: now,
      });
    }

    return { ok: true as const, choreTitle: chore.title, pointsAwarded: chore.points };
  },
});
