import { ConvexError, v } from 'convex/values';

import type { Id } from './_generated/dataModel';
import { mutation, query } from './_generated/server';
import { requireAuthUserId, requireFlatMembership } from './model/auth';
import { formatMoneyForNotification, scheduleUserPushNotifications } from './notifications';

const MAX_CATALOG_ITEMS = 150;

function normalizeCatalogName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function trimOptionalField(value: string | undefined, maxLen: number, label: string) {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: `${label} must be ${maxLen} characters or fewer.`,
    });
  }
  return trimmed.length > 0 ? trimmed : undefined;
}

function splitEqualCentsDeterministic(
  amountCents: number,
  participantIds: readonly Id<'users'>[],
): { userId: Id<'users'>; shareCents: number }[] {
  const sorted = [...participantIds].sort((a, b) => a.localeCompare(b));
  const baseShare = Math.floor(amountCents / sorted.length);
  const remainder = amountCents - baseShare * sorted.length;

  return sorted.map((userId, index) => ({
    userId,
    shareCents: baseShare + (index < remainder ? 1 : 0),
  }));
}

const shoppingItemValidator = v.object({
  id: v.id('shoppingItems'),
  flatId: v.id('flats'),
  name: v.string(),
  category: v.optional(v.string()),
  store: v.optional(v.string()),
  quantity: v.optional(v.string()),
  note: v.optional(v.string()),
  isChecked: v.boolean(),
  checkedBy: v.optional(v.id('users')),
  checkedAt: v.optional(v.number()),
  createdBy: v.id('users'),
  createdAt: v.number(),
});

const catalogItemValidator = v.object({
  id: v.id('itemCatalog'),
  normalizedName: v.string(),
  displayName: v.string(),
  defaultCategory: v.optional(v.string()),
  defaultStore: v.optional(v.string()),
  useCount: v.number(),
});

export const listItems = query({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.array(shoppingItemValidator),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);

    const items = await ctx.db
      .query('shoppingItems')
      .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
      .collect();

    items.sort((a, b) => {
      if (a.isChecked !== b.isChecked) {
        return a.isChecked ? 1 : -1;
      }
      if (a.isChecked && b.isChecked) {
        return (b.checkedAt ?? b.createdAt) - (a.checkedAt ?? a.createdAt);
      }
      return b.createdAt - a.createdAt;
    });

    return items.map((item) => ({
      id: item._id,
      flatId: item.flatId,
      name: item.name,
      category: item.category,
      store: item.store,
      quantity: item.quantity,
      note: item.note,
      isChecked: item.isChecked,
      checkedBy: item.checkedBy,
      checkedAt: item.checkedAt,
      createdBy: item.createdBy,
      createdAt: item.createdAt,
    }));
  },
});

export const listCatalog = query({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.array(catalogItemValidator),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);

    const entries = await ctx.db
      .query('itemCatalog')
      .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
      .collect();

    entries.sort((a, b) => {
      if (b.useCount !== a.useCount) {
        return b.useCount - a.useCount;
      }
      return a.displayName.localeCompare(b.displayName);
    });

    return entries.slice(0, MAX_CATALOG_ITEMS).map((entry) => ({
      id: entry._id,
      normalizedName: entry.normalizedName,
      displayName: entry.displayName,
      defaultCategory: entry.defaultCategory,
      defaultStore: entry.defaultStore,
      useCount: entry.useCount,
    }));
  },
});

export const addItem = mutation({
  args: {
    flatId: v.id('flats'),
    name: v.string(),
    category: v.optional(v.string()),
    store: v.optional(v.string()),
    quantity: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  returns: v.object({
    itemId: v.id('shoppingItems'),
  }),
  handler: async (ctx, args) => {
    const { userId } = await requireFlatMembership(ctx, args.flatId);

    const trimmedName = args.name.trim();
    if (trimmedName.length === 0 || trimmedName.length > 80) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Item name must be between 1 and 80 characters.',
      });
    }

    const category = trimOptionalField(args.category, 30, 'Category');
    const store = trimOptionalField(args.store, 30, 'Store');
    const quantity = trimOptionalField(args.quantity, 30, 'Quantity');
    const note = trimOptionalField(args.note, 160, 'Note');

    const itemId = await ctx.db.insert('shoppingItems', {
      flatId: args.flatId,
      name: trimmedName,
      category,
      store,
      quantity,
      note,
      isChecked: false,
      createdBy: userId,
      createdAt: Date.now(),
    });

    const normalizedName = normalizeCatalogName(trimmedName);
    const existingCatalog = await ctx.db
      .query('itemCatalog')
      .withIndex('by_flat_and_name', (q) =>
        q.eq('flatId', args.flatId).eq('normalizedName', normalizedName),
      )
      .unique();

    if (existingCatalog !== null) {
      await ctx.db.patch('itemCatalog', existingCatalog._id, {
        displayName: trimmedName,
        defaultCategory: category ?? existingCatalog.defaultCategory,
        defaultStore: store ?? existingCatalog.defaultStore,
        useCount: existingCatalog.useCount + 1,
      });
    } else {
      await ctx.db.insert('itemCatalog', {
        flatId: args.flatId,
        normalizedName,
        displayName: trimmedName,
        defaultCategory: category,
        defaultStore: store,
        useCount: 1,
      });
    }

    return { itemId };
  },
});

export const toggleItem = mutation({
  args: {
    itemId: v.id('shoppingItems'),
    isChecked: v.boolean(),
  },
  returns: v.object({
    updated: v.boolean(),
  }),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const item = await ctx.db.get('shoppingItems', args.itemId);
    if (item === null) {
      return { updated: false };
    }

    const { userId } = await requireFlatMembership(ctx, item.flatId);
    await ctx.db.patch('shoppingItems', item._id, {
      isChecked: args.isChecked,
      checkedBy: args.isChecked ? userId : undefined,
      checkedAt: args.isChecked ? Date.now() : undefined,
    });

    return { updated: true };
  },
});

export const updateItem = mutation({
  args: {
    itemId: v.id('shoppingItems'),
    name: v.optional(v.string()),
    category: v.optional(v.string()),
    store: v.optional(v.string()),
    quantity: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const item = await ctx.db.get('shoppingItems', args.itemId);
    if (item === null) {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Shopping item not found.',
      });
    }

    await requireFlatMembership(ctx, item.flatId);

    const patch: {
      name?: string;
      category?: string;
      store?: string;
      quantity?: string;
      note?: string;
    } = {};

    if (args.name !== undefined) {
      const trimmedName = args.name.trim();
      if (trimmedName.length === 0 || trimmedName.length > 80) {
        throw new ConvexError({
          code: 'INVALID_INPUT',
          message: 'Item name must be between 1 and 80 characters.',
        });
      }
      patch.name = trimmedName;
    }

    if (args.category !== undefined) {
      patch.category = trimOptionalField(args.category, 30, 'Category');
    }
    if (args.store !== undefined) {
      patch.store = trimOptionalField(args.store, 30, 'Store');
    }
    if (args.quantity !== undefined) {
      patch.quantity = trimOptionalField(args.quantity, 30, 'Quantity');
    }
    if (args.note !== undefined) {
      patch.note = trimOptionalField(args.note, 160, 'Note');
    }

    await ctx.db.patch('shoppingItems', item._id, patch);

    if (args.category !== undefined || args.store !== undefined) {
      const effectiveName = patch.name ?? item.name;
      const normalizedName = normalizeCatalogName(effectiveName);
      const catalogEntry = await ctx.db
        .query('itemCatalog')
        .withIndex('by_flat_and_name', (q) =>
          q.eq('flatId', item.flatId).eq('normalizedName', normalizedName),
        )
        .unique();
      if (catalogEntry !== null) {
        await ctx.db.patch('itemCatalog', catalogEntry._id, {
          ...(args.category !== undefined ? { defaultCategory: patch.category } : {}),
          ...(args.store !== undefined ? { defaultStore: patch.store } : {}),
        });
      }
    }

    return null;
  },
});

export const removeItem = mutation({
  args: {
    itemId: v.id('shoppingItems'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const item = await ctx.db.get('shoppingItems', args.itemId);
    if (item === null) {
      return null;
    }

    await requireFlatMembership(ctx, item.flatId);
    await ctx.db.delete('shoppingItems', item._id);
    return null;
  },
});

export const clearCheckedItems = mutation({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.object({
    deletedCount: v.number(),
  }),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);

    const checkedItems = await ctx.db
      .query('shoppingItems')
      .withIndex('by_flat_and_checked', (q) => q.eq('flatId', args.flatId).eq('isChecked', true))
      .collect();

    for (const item of checkedItems) {
      await ctx.db.delete('shoppingItems', item._id);
    }

    return { deletedCount: checkedItems.length };
  },
});

export const checkoutCheckedToExpense = mutation({
  args: {
    flatId: v.id('flats'),
    title: v.string(),
    amountCents: v.number(),
    originalAmountCents: v.optional(v.number()),
    originalCurrency: v.optional(v.string()),
    exchangeRate: v.optional(v.number()),
    participantIds: v.optional(v.array(v.id('users'))),
  },
  returns: v.object({
    expenseId: v.id('expenses'),
    clearedCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const { userId } = await requireFlatMembership(ctx, args.flatId);

    const trimmedTitle = args.title.trim();
    if (trimmedTitle.length === 0 || trimmedTitle.length > 80) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Expense title must be between 1 and 80 characters.',
      });
    }

    if (!Number.isInteger(args.amountCents) || args.amountCents <= 0) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Amount must be greater than zero.',
      });
    }

    const [checkedItems, flatMemberships] = await Promise.all([
      ctx.db
        .query('shoppingItems')
        .withIndex('by_flat_and_checked', (q) => q.eq('flatId', args.flatId).eq('isChecked', true))
        .collect(),
      ctx.db
        .query('memberships')
        .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
        .collect(),
    ]);

    if (checkedItems.length === 0) {
      throw new ConvexError({
        code: 'NO_CHECKED_ITEMS',
        message: 'Check off at least one item before checking out.',
      });
    }

    const validMemberIds = new Set(flatMemberships.map((m) => m.userId));
    const requestedParticipants =
      args.participantIds && args.participantIds.length > 0
        ? Array.from(new Set(args.participantIds))
        : flatMemberships.map((m) => m.userId);

    for (const participantId of requestedParticipants) {
      if (!validMemberIds.has(participantId)) {
        throw new ConvexError({
          code: 'FORBIDDEN',
          message: 'All split participants must be members of this flat.',
        });
      }
    }

    const splits = splitEqualCentsDeterministic(args.amountCents, requestedParticipants);

    const expenseId = await ctx.db.insert('expenses', {
      flatId: args.flatId,
      title: trimmedTitle,
      amountCents: args.amountCents,
      originalAmountCents: args.originalAmountCents,
      originalCurrency: args.originalCurrency?.trim().toUpperCase() || undefined,
      exchangeRate: args.exchangeRate,
      paidBy: userId,
      isSettlement: false,
      category: 'groceries',
      createdAt: Date.now(),
    });

    for (const split of splits) {
      await ctx.db.insert('expenseSplits', {
        expenseId,
        userId: split.userId,
        shareCents: split.shareCents,
      });
    }

    for (const item of checkedItems) {
      await ctx.db.delete('shoppingItems', item._id);
    }

    const [flat, actor] = await Promise.all([
      ctx.db.get('flats', args.flatId),
      ctx.db.get('users', userId),
    ]);
    const actorName = actor?.name?.trim() || 'A roommate';
    const amountLabel = formatMoneyForNotification(args.amountCents, flat?.currency ?? 'EUR');
    await scheduleUserPushNotifications(ctx, {
      recipientUserIds: requestedParticipants,
      excludeUserId: userId,
      title: `Shopping checked out: ${trimmedTitle}`,
      body: `${actorName} added ${trimmedTitle} (${amountLabel}).`,
      route: '/(tabs)/(finances)',
    });

    return {
      expenseId,
      clearedCount: checkedItems.length,
    };
  },
});

const SHOPPING_TRIP_COOLDOWN_MS = 15 * 60 * 1000;

export const announceShoppingTrip = mutation({
  args: {
    flatId: v.id('flats'),
    store: v.optional(v.string()),
  },
  returns: v.object({
    notifiedCount: v.number(),
    queuedMessages: v.number(),
  }),
  handler: async (ctx, args) => {
    const { userId } = await requireFlatMembership(ctx, args.flatId);
    const now = Date.now();

    const [flat, memberships, actor] = await Promise.all([
      ctx.db.get('flats', args.flatId),
      ctx.db
        .query('memberships')
        .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
        .collect(),
      ctx.db.get('users', userId),
    ]);

    if (!flat) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Flat not found.' });
    }

    if (
      flat.lastShoppingTripAt !== undefined &&
      now - flat.lastShoppingTripAt < SHOPPING_TRIP_COOLDOWN_MS
    ) {
      throw new ConvexError({
        code: 'COOLDOWN',
        message: 'A shopping trip was just announced — wait a few minutes before sending another.',
      });
    }

    const recipients = memberships
      .filter((m) => !m.isAway && m.userId !== userId)
      .map((m) => m.userId);

    const store = trimOptionalField(args.store, 30, 'Store');
    const actorName = actor?.name?.trim() || 'A roommate';
    const title = store ? `${actorName} is heading to ${store}` : `${actorName} is going shopping`;
    const body = store
      ? `Add anything you need from ${store} to the list now.`
      : 'Add anything you need to the shopping list now.';

    const { queuedCount } = await scheduleUserPushNotifications(ctx, {
      recipientUserIds: recipients,
      excludeUserId: userId,
      title,
      body,
      route: '/(tabs)/(shopping)',
    });

    await ctx.db.patch('flats', args.flatId, {
      lastShoppingTripAt: now,
    });

    return {
      notifiedCount: recipients.length,
      queuedMessages: queuedCount,
    };
  },
});
