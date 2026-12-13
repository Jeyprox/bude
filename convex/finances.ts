import { ConvexError, v } from 'convex/values';

import { components } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { internalMutation, mutation, query } from './_generated/server';
import type { MutationCtx } from './_generated/server';
import { requireAuthUserId, requireFlatMembership } from './model/auth';
import { formatMoneyForNotification, scheduleUserPushNotifications } from './notifications';

const MAX_AMOUNT_CENTS = 100_000_000;
const MAX_RECENT_EXPENSES = 50;

const splitTypeValidator = v.union(
  v.literal('equal'),
  v.literal('custom'),
  v.literal('shares'),
  v.literal('percent'),
);

const customSplitInputValidator = v.object({
  userId: v.id('users'),
  shareCents: v.number(),
});

const weightedSplitInputValidator = v.object({
  userId: v.id('users'),
  weight: v.number(),
});

const memberBalanceValidator = v.object({
  userId: v.id('users'),
  username: v.string(),
  name: v.optional(v.string()),
  avatarColor: v.string(),
  netBalanceCents: v.number(),
});

const transferValidator = v.object({
  fromUserId: v.id('users'),
  fromName: v.string(),
  fromUsername: v.string(),
  fromAvatarColor: v.string(),
  toUserId: v.id('users'),
  toName: v.string(),
  toUsername: v.string(),
  toAvatarColor: v.string(),
  amountCents: v.number(),
});

const expenseSplitViewValidator = v.object({
  userId: v.id('users'),
  name: v.string(),
  shareCents: v.number(),
});

const expenseViewValidator = v.object({
  id: v.id('expenses'),
  title: v.string(),
  amountCents: v.number(),
  paidBy: v.id('users'),
  paidByName: v.string(),
  paidByUsername: v.string(),
  paidByAvatarColor: v.string(),
  isSettlement: v.boolean(),
  category: v.optional(v.string()),
  note: v.optional(v.string()),
  expenseDate: v.number(),
  originalAmountCents: v.optional(v.number()),
  originalCurrency: v.optional(v.string()),
  exchangeRate: v.optional(v.number()),
  receiptStorageId: v.optional(v.id('_storage')),
  receiptUrl: v.optional(v.string()),
  splitType: splitTypeValidator,
  splitWeights: v.optional(v.record(v.string(), v.number())),
  recurringExpenseId: v.optional(v.id('recurringExpenses')),
  createdAt: v.number(),
  splits: v.array(expenseSplitViewValidator),
});

const splitPresetViewValidator = v.object({
  id: v.id('splitPresets'),
  name: v.string(),
  splitType: v.union(v.literal('shares'), v.literal('percent')),
  weights: v.record(v.string(), v.number()),
});

const recurringCadenceValidator = v.union(
  v.literal('weekly'),
  v.literal('biweekly'),
  v.literal('monthly'),
  v.literal('quarterly'),
  v.literal('yearly'),
);

type RecurringCadence = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';

const recurringExpenseViewValidator = v.object({
  id: v.id('recurringExpenses'),
  title: v.string(),
  amountCents: v.number(),
  paidBy: v.id('users'),
  paidByName: v.string(),
  category: v.optional(v.string()),
  splitType: splitTypeValidator,
  participantCount: v.number(),
  participantIds: v.array(v.id('users')),
  customSharesCents: v.optional(v.record(v.string(), v.number())),
  splitWeights: v.optional(v.record(v.string(), v.number())),
  dayOfMonth: v.number(),
  cadence: recurringCadenceValidator,
  nextRunAt: v.number(),
  active: v.boolean(),
});

function validateTitleAndAmount(title: string, amountCents: number) {
  const trimmedTitle = title.trim();
  if (trimmedTitle.length === 0 || trimmedTitle.length > 80) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Title must be between 1 and 80 characters.',
    });
  }
  if (!Number.isInteger(amountCents) || amountCents <= 0 || amountCents > MAX_AMOUNT_CENTS) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Amount must be greater than zero.',
    });
  }
  return { trimmedTitle, amountCents };
}

function normalizeOptionalText(raw: string | undefined, maxLen: number): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.slice(0, maxLen);
}

function splitEqualCents(
  amountCents: number,
  participantIds: readonly Id<'users'>[],
): { userId: Id<'users'>; shareCents: number }[] {
  const uniqueIds = Array.from(new Set(participantIds)).sort();
  if (uniqueIds.length === 0) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Select at least one roommate to split with.',
    });
  }
  const baseShare = Math.floor(amountCents / uniqueIds.length);
  const remainder = amountCents % uniqueIds.length;
  return uniqueIds.map((userId, index) => ({
    userId,
    shareCents: baseShare + (index < remainder ? 1 : 0),
  }));
}

function splitByWeightsCents(
  amountCents: number,
  weights: readonly { userId: Id<'users'>; weight: number }[],
): { userId: Id<'users'>; shareCents: number }[] {
  const positive = weights.filter((w) => w.weight > 0);
  if (positive.length === 0) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'At least one roommate must have a positive share.',
    });
  }

  const totalWeight = positive.reduce((sum, w) => sum + w.weight, 0);
  const provisional = positive.map((entry) => {
    const exact = (amountCents * entry.weight) / totalWeight;
    const floored = Math.floor(exact);
    return {
      userId: entry.userId,
      shareCents: floored,
      fraction: exact - floored,
    };
  });

  const remaining = amountCents - provisional.reduce((sum, p) => sum + p.shareCents, 0);
  const byRemainder = [...provisional].sort((a, b) => {
    if (Math.abs(b.fraction - a.fraction) > 1e-12) {
      return b.fraction - a.fraction;
    }
    return a.userId.localeCompare(b.userId);
  });

  for (let i = 0; i < remaining; i += 1) {
    const target = byRemainder[i % byRemainder.length];
    if (target) {
      target.shareCents += 1;
    }
  }

  return provisional
    .sort((a, b) => a.userId.localeCompare(b.userId))
    .map(({ userId, shareCents }) => ({ userId, shareCents }));
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function computeNextRecurringRunAt(
  dayOfMonth: number,
  cadence: RecurringCadence,
  nowMs: number,
): number {
  if (cadence === 'weekly') {
    return nowMs + 7 * MS_PER_DAY;
  }
  if (cadence === 'biweekly') {
    return nowMs + 14 * MS_PER_DAY;
  }
  const now = new Date(nowMs);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const candidate = Date.UTC(year, month, dayOfMonth, 6, 0, 0, 0);
  if (candidate > nowMs) {
    return candidate;
  }
  const monthStep = cadence === 'quarterly' ? 3 : cadence === 'yearly' ? 12 : 1;
  return Date.UTC(year, month + monthStep, dayOfMonth, 6, 0, 0, 0);
}

async function getFlatMemberIdSet(
  ctx: MutationCtx,
  flatId: Id<'flats'>,
): Promise<Set<Id<'users'>>> {
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_flat', (q) => q.eq('flatId', flatId))
    .collect();
  return new Set(memberships.map((m) => m.userId));
}

function resolveValidatedSplits(
  amountCents: number,
  splitType: 'equal' | 'custom' | 'shares' | 'percent',
  memberIdSet: ReadonlySet<Id<'users'>>,
  participantIds?: readonly Id<'users'>[],
  customSplits?: readonly { userId: Id<'users'>; shareCents: number }[],
  weightedSplits?: readonly { userId: Id<'users'>; weight: number }[],
): {
  splits: { userId: Id<'users'>; shareCents: number }[];
  splitWeights?: Record<string, number>;
} {
  if (splitType === 'equal') {
    const ids = participantIds ?? [];
    if (ids.length === 0) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Select at least one roommate to split with.',
      });
    }
    for (const participantId of ids) {
      if (!memberIdSet.has(participantId)) {
        throw new ConvexError({
          code: 'FORBIDDEN',
          message: 'All split participants must belong to this flat.',
        });
      }
    }
    return { splits: splitEqualCents(amountCents, ids) };
  }

  if (splitType === 'shares' || splitType === 'percent') {
    const provided = weightedSplits ?? [];
    if (provided.length === 0) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Provide shares for at least one roommate.',
      });
    }

    const merged = new Map<Id<'users'>, number>();
    let totalWeight = 0;
    for (const entry of provided) {
      if (!memberIdSet.has(entry.userId)) {
        throw new ConvexError({
          code: 'FORBIDDEN',
          message: 'All split participants must belong to this flat.',
        });
      }
      if (!Number.isFinite(entry.weight) || entry.weight < 0) {
        throw new ConvexError({
          code: 'INVALID_INPUT',
          message: 'Shares must be non-negative numbers.',
        });
      }
      totalWeight += entry.weight;
      if (entry.weight > 0) {
        merged.set(entry.userId, (merged.get(entry.userId) ?? 0) + entry.weight);
      }
    }

    if (splitType === 'percent' && Math.abs(totalWeight - 100) > 0.01) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Percentages must add up to 100%.',
      });
    }

    const normalized = Array.from(merged.entries()).map(([userId, weight]) => ({ userId, weight }));
    return {
      splits: splitByWeightsCents(amountCents, normalized),
      splitWeights: Object.fromEntries(normalized.map((entry) => [entry.userId, entry.weight])),
    };
  }

  // Exact custom cents
  const provided = customSplits ?? [];
  if (provided.length === 0) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Provide at least one split share.',
    });
  }

  const merged = new Map<Id<'users'>, number>();
  let sum = 0;
  for (const split of provided) {
    if (!memberIdSet.has(split.userId)) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'All split participants must belong to this flat.',
      });
    }
    if (!Number.isInteger(split.shareCents) || split.shareCents < 0) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Custom shares must be non-negative whole cent amounts.',
      });
    }
    sum += split.shareCents;
    if (split.shareCents > 0) {
      merged.set(split.userId, (merged.get(split.userId) ?? 0) + split.shareCents);
    }
  }

  if (sum !== amountCents) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Custom shares must add up exactly to the total amount.',
    });
  }

  return {
    splits: Array.from(merged.entries()).map(([userId, shareCents]) => ({ userId, shareCents })),
  };
}

function simplifyDebts(
  balances: ReadonlyMap<Id<'users'>, number>,
): { fromUserId: Id<'users'>; toUserId: Id<'users'>; amountCents: number }[] {
  const creditors: { userId: Id<'users'>; amount: number }[] = [];
  const debtors: { userId: Id<'users'>; amount: number }[] = [];

  for (const [userId, balance] of balances.entries()) {
    if (balance > 0) {
      creditors.push({ userId, amount: balance });
    } else if (balance < 0) {
      debtors.push({ userId, amount: -balance });
    }
  }

  creditors.sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));
  debtors.sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));

  const transfers: { fromUserId: Id<'users'>; toUserId: Id<'users'>; amountCents: number }[] = [];

  // Pass 1: pair exact-amount matches first
  for (const debtor of debtors) {
    if (debtor.amount === 0) continue;
    const exactCreditor = creditors.find((c) => c.amount === debtor.amount);
    if (exactCreditor) {
      transfers.push({
        fromUserId: debtor.userId,
        toUserId: exactCreditor.userId,
        amountCents: debtor.amount,
      });
      exactCreditor.amount = 0;
      debtor.amount = 0;
    }
  }

  // Pass 2: greedy matching on remaining balances
  const remainingCreditors = creditors.filter((c) => c.amount > 0);
  const remainingDebtors = debtors.filter((d) => d.amount > 0);

  let cIdx = 0;
  let dIdx = 0;

  while (cIdx < remainingCreditors.length && dIdx < remainingDebtors.length) {
    const creditor = remainingCreditors[cIdx];
    const debtor = remainingDebtors[dIdx];
    if (!creditor || !debtor) {
      break;
    }

    const transferAmount = Math.min(creditor.amount, debtor.amount);
    if (transferAmount > 0) {
      transfers.push({
        fromUserId: debtor.userId,
        toUserId: creditor.userId,
        amountCents: transferAmount,
      });
    }

    creditor.amount -= transferAmount;
    debtor.amount -= transferAmount;

    if (creditor.amount === 0) cIdx += 1;
    if (debtor.amount === 0) dIdx += 1;
  }

  return transfers;
}

function computePairwiseDebts(
  entries: readonly {
    paidBy: Id<'users'>;
    splits: readonly { userId: Id<'users'>; shareCents: number }[];
  }[],
): { fromUserId: Id<'users'>; toUserId: Id<'users'>; amountCents: number }[] {
  const pairNet = new Map<
    string,
    { lowId: Id<'users'>; highId: Id<'users'>; netLowReceives: number }
  >();

  for (const expense of entries) {
    for (const split of expense.splits) {
      if (split.userId === expense.paidBy || split.shareCents <= 0) {
        continue;
      }
      const [lowId, highId] =
        expense.paidBy.localeCompare(split.userId) < 0
          ? [expense.paidBy, split.userId]
          : [split.userId, expense.paidBy];
      const key = `${lowId}|${highId}`;
      const delta = expense.paidBy === lowId ? split.shareCents : -split.shareCents;
      const existing = pairNet.get(key);
      if (existing) {
        existing.netLowReceives += delta;
      } else {
        pairNet.set(key, { lowId, highId, netLowReceives: delta });
      }
    }
  }

  const transfers: { fromUserId: Id<'users'>; toUserId: Id<'users'>; amountCents: number }[] = [];
  for (const entry of pairNet.values()) {
    if (entry.netLowReceives > 0) {
      transfers.push({
        fromUserId: entry.highId,
        toUserId: entry.lowId,
        amountCents: entry.netLowReceives,
      });
    } else if (entry.netLowReceives < 0) {
      transfers.push({
        fromUserId: entry.lowId,
        toUserId: entry.highId,
        amountCents: -entry.netLowReceives,
      });
    }
  }

  return transfers.sort(
    (a, b) =>
      b.amountCents - a.amountCents ||
      a.fromUserId.localeCompare(b.fromUserId) ||
      a.toUserId.localeCompare(b.toUserId),
  );
}

export const getOverview = query({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.object({
    simplifyDebts: v.boolean(),
    totalSpentThisMonthCents: v.number(),
    balances: v.array(memberBalanceValidator),
    transfers: v.array(transferValidator),
    expenses: v.array(expenseViewValidator),
    recurringExpenses: v.array(recurringExpenseViewValidator),
    splitPresets: v.array(splitPresetViewValidator),
  }),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);

    const [flat, memberships, allExpenses, recurringDocs, presetDocs] = await Promise.all([
      ctx.db.get('flats', args.flatId),
      ctx.db
        .query('memberships')
        .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
        .collect(),
      ctx.db
        .query('expenses')
        .withIndex('by_flat_and_created', (q) => q.eq('flatId', args.flatId))
        .order('desc')
        .collect(),
      ctx.db
        .query('recurringExpenses')
        .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
        .collect(),
      ctx.db
        .query('splitPresets')
        .withIndex('by_flat', (q) => q.eq('flatId', args.flatId))
        .collect(),
    ]);

    const splitsPerExpense = await Promise.all(
      allExpenses.map((expense) =>
        ctx.db
          .query('expenseSplits')
          .withIndex('by_expense', (q) => q.eq('expenseId', expense._id))
          .collect(),
      ),
    );

    const profileByUserId = new Map<
      Id<'users'>,
      { username: string; name?: string; avatarColor: string }
    >();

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
        avatarColor: user?.avatarColor ?? '#17594a',
      };
      profileByUserId.set(userId, resolved);
      return resolved;
    }

    await Promise.all(memberships.map((m) => resolveProfile(m.userId)));

    const balanceMap = new Map<Id<'users'>, number>();
    for (const membership of memberships) {
      balanceMap.set(membership.userId, 0);
    }

    const now = new Date();
    const startOfMonthMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    let totalSpentThisMonthCents = 0;

    const ledgerWithSplits: {
      expense: (typeof allExpenses)[number];
      splits: (typeof splitsPerExpense)[number];
    }[] = [];

    for (let i = 0; i < allExpenses.length; i += 1) {
      const expense = allExpenses[i];
      const splits = splitsPerExpense[i];
      if (!expense || !splits) {
        continue;
      }

      ledgerWithSplits.push({ expense, splits });

      const effectiveDate = expense.expenseDate ?? expense.createdAt;
      if (!expense.isSettlement && effectiveDate >= startOfMonthMs) {
        totalSpentThisMonthCents += expense.amountCents;
      }

      balanceMap.set(expense.paidBy, (balanceMap.get(expense.paidBy) ?? 0) + expense.amountCents);
      for (const split of splits) {
        balanceMap.set(split.userId, (balanceMap.get(split.userId) ?? 0) - split.shareCents);
      }
    }

    const balances = await Promise.all(
      Array.from(balanceMap.entries()).map(async ([userId, netBalanceCents]) => {
        const profile = await resolveProfile(userId);
        return {
          userId,
          username: profile.username,
          name: profile.name,
          avatarColor: profile.avatarColor,
          netBalanceCents,
        };
      }),
    );

    balances.sort((a, b) => {
      if (b.netBalanceCents !== a.netBalanceCents) {
        return b.netBalanceCents - a.netBalanceCents;
      }
      return (a.name ?? a.username).localeCompare(b.name ?? b.username);
    });

    const useSimplified = flat?.simplifyDebts ?? true;
    const rawTransfers = useSimplified
      ? simplifyDebts(balanceMap)
      : computePairwiseDebts(
          ledgerWithSplits.map(({ expense, splits }) => ({
            paidBy: expense.paidBy,
            splits,
          })),
        );

    const transfers = await Promise.all(
      rawTransfers.map(async (transfer) => {
        const [fromProfile, toProfile] = await Promise.all([
          resolveProfile(transfer.fromUserId),
          resolveProfile(transfer.toUserId),
        ]);
        return {
          fromUserId: transfer.fromUserId,
          fromName: fromProfile.name ?? `@${fromProfile.username}`,
          fromUsername: fromProfile.username,
          fromAvatarColor: fromProfile.avatarColor,
          toUserId: transfer.toUserId,
          toName: toProfile.name ?? `@${toProfile.username}`,
          toUsername: toProfile.username,
          toAvatarColor: toProfile.avatarColor,
          amountCents: transfer.amountCents,
        };
      }),
    );

    // Sort expenses by effective expenseDate desc, then createdAt desc
    ledgerWithSplits.sort((a, b) => {
      const aDate = a.expense.expenseDate ?? a.expense.createdAt;
      const bDate = b.expense.expenseDate ?? b.expense.createdAt;
      if (bDate !== aDate) return bDate - aDate;
      return b.expense.createdAt - a.expense.createdAt;
    });

    const recentSlice = ledgerWithSplits.slice(0, MAX_RECENT_EXPENSES);
    const expenses = await Promise.all(
      recentSlice.map(async ({ expense, splits: rawSplits }) => {
        const payerProfile = await resolveProfile(expense.paidBy);
        const splits = await Promise.all(
          rawSplits.map(async (split) => {
            const splitProfile = await resolveProfile(split.userId);
            return {
              userId: split.userId,
              name: splitProfile.name ?? `@${splitProfile.username}`,
              shareCents: split.shareCents,
            };
          }),
        );

        const receiptUrl = expense.receiptStorageId
          ? ((await ctx.storage.getUrl(expense.receiptStorageId)) ?? undefined)
          : undefined;

        return {
          id: expense._id,
          title: expense.title,
          amountCents: expense.amountCents,
          paidBy: expense.paidBy,
          paidByName: payerProfile.name ?? `@${payerProfile.username}`,
          paidByUsername: payerProfile.username,
          paidByAvatarColor: payerProfile.avatarColor,
          isSettlement: expense.isSettlement,
          category: expense.category,
          note: expense.note,
          expenseDate: expense.expenseDate ?? expense.createdAt,
          originalAmountCents: expense.originalAmountCents,
          originalCurrency: expense.originalCurrency,
          exchangeRate: expense.exchangeRate,
          receiptStorageId: expense.receiptStorageId,
          receiptUrl,
          splitType: expense.splitType ?? 'equal',
          splitWeights: expense.splitWeights,
          recurringExpenseId: expense.recurringExpenseId,
          createdAt: expense.createdAt,
          splits,
        };
      }),
    );

    const sortedRecurring = [...recurringDocs].sort((a, b) => {
      if (a.active !== b.active) {
        return a.active ? -1 : 1;
      }
      return a.dayOfMonth - b.dayOfMonth;
    });

    const recurringExpenses = await Promise.all(
      sortedRecurring.map(async (doc) => {
        const payerProfile = await resolveProfile(doc.paidBy);
        return {
          id: doc._id,
          title: doc.title,
          amountCents: doc.amountCents,
          paidBy: doc.paidBy,
          paidByName: payerProfile.name ?? `@${payerProfile.username}`,
          category: doc.category,
          splitType: doc.splitType,
          participantCount: doc.participantIds.length,
          participantIds: doc.participantIds,
          customSharesCents: doc.customSharesCents,
          splitWeights: doc.splitWeights,
          dayOfMonth: doc.dayOfMonth,
          cadence: doc.cadence ?? 'monthly',
          nextRunAt: doc.nextRunAt,
          active: doc.active,
        };
      }),
    );

    const splitPresets = [...presetDocs]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((doc) => ({
        id: doc._id,
        name: doc.name,
        splitType: doc.splitType,
        weights: doc.weights,
      }));

    return {
      simplifyDebts: useSimplified,
      totalSpentThisMonthCents,
      balances,
      transfers,
      expenses,
      recurringExpenses,
      splitPresets,
    };
  },
});

export const setSimplifyDebts = mutation({
  args: {
    flatId: v.id('flats'),
    simplifyDebts: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);
    await ctx.db.patch('flats', args.flatId, { simplifyDebts: args.simplifyDebts });
    return null;
  },
});

export const generateReceiptUploadUrl = mutation({
  args: {
    flatId: v.id('flats'),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    await requireFlatMembership(ctx, args.flatId);
    return await ctx.storage.generateUploadUrl();
  },
});

export const saveSplitPreset = mutation({
  args: {
    flatId: v.id('flats'),
    name: v.string(),
    splitType: v.union(v.literal('shares'), v.literal('percent')),
    weights: v.record(v.string(), v.number()),
  },
  returns: v.object({
    presetId: v.id('splitPresets'),
  }),
  handler: async (ctx, args) => {
    const { userId } = await requireFlatMembership(ctx, args.flatId);
    const trimmedName = args.name.trim();
    if (trimmedName.length === 0 || trimmedName.length > 40) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Preset name must be between 1 and 40 characters.',
      });
    }
    const total = Object.values(args.weights).reduce((sum, w) => sum + Math.max(0, w), 0);
    if (args.splitType === 'percent' && Math.abs(total - 100) > 0.01) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Percent preset must total 100%.',
      });
    }
    if (args.splitType === 'shares' && total <= 0) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Shares preset must total more than 0.',
      });
    }

    const presetId = await ctx.db.insert('splitPresets', {
      flatId: args.flatId,
      name: trimmedName,
      splitType: args.splitType,
      weights: args.weights,
      createdBy: userId,
      createdAt: Date.now(),
    });
    return { presetId };
  },
});

export const deleteSplitPreset = mutation({
  args: {
    presetId: v.id('splitPresets'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const preset = await ctx.db.get('splitPresets', args.presetId);
    if (preset === null) {
      return null;
    }
    await requireFlatMembership(ctx, preset.flatId);
    await ctx.db.delete('splitPresets', preset._id);
    return null;
  },
});

export const createExpense = mutation({
  args: {
    flatId: v.id('flats'),
    title: v.string(),
    amountCents: v.number(),
    paidBy: v.optional(v.id('users')),
    category: v.optional(v.string()),
    note: v.optional(v.string()),
    expenseDate: v.optional(v.number()),
    originalAmountCents: v.optional(v.number()),
    originalCurrency: v.optional(v.string()),
    exchangeRate: v.optional(v.number()),
    receiptStorageId: v.optional(v.id('_storage')),
    splitType: splitTypeValidator,
    participantIds: v.optional(v.array(v.id('users'))),
    customSplits: v.optional(v.array(customSplitInputValidator)),
    weightedSplits: v.optional(v.array(weightedSplitInputValidator)),
  },
  returns: v.object({
    expenseId: v.id('expenses'),
  }),
  handler: async (ctx, args) => {
    const { userId } = await requireFlatMembership(ctx, args.flatId);
    const { trimmedTitle, amountCents } = validateTitleAndAmount(args.title, args.amountCents);
    const memberIdSet = await getFlatMemberIdSet(ctx, args.flatId);

    const payerId = args.paidBy ?? userId;
    if (!memberIdSet.has(payerId)) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Payer must belong to this flat.',
      });
    }

    const { splits, splitWeights } = resolveValidatedSplits(
      amountCents,
      args.splitType,
      memberIdSet,
      args.participantIds,
      args.customSplits,
      args.weightedSplits,
    );

    const now = Date.now();
    const expenseId = await ctx.db.insert('expenses', {
      flatId: args.flatId,
      title: trimmedTitle,
      amountCents,
      paidBy: payerId,
      isSettlement: false,
      category: normalizeOptionalText(args.category, 32),
      note: normalizeOptionalText(args.note, 200),
      expenseDate: args.expenseDate ?? now,
      originalAmountCents: args.originalAmountCents,
      originalCurrency: normalizeOptionalText(args.originalCurrency, 8)?.toUpperCase(),
      exchangeRate: args.exchangeRate,
      receiptStorageId: args.receiptStorageId,
      splitType: args.splitType,
      splitWeights,
      createdAt: now,
    });

    await Promise.all(
      splits.map((split) =>
        ctx.db.insert('expenseSplits', {
          expenseId,
          userId: split.userId,
          shareCents: split.shareCents,
        }),
      ),
    );

    const [flat, actor] = await Promise.all([
      ctx.db.get('flats', args.flatId),
      ctx.db.get('users', userId),
    ]);
    const actorName = actor?.name?.trim() || 'A roommate';
    const amountLabel = formatMoneyForNotification(amountCents, flat?.currency ?? 'EUR');
    await scheduleUserPushNotifications(ctx, {
      recipientUserIds: splits.map((split) => split.userId),
      excludeUserId: userId,
      title: `New expense: ${trimmedTitle}`,
      body: `${actorName} added ${trimmedTitle} (${amountLabel}).`,
      route: '/(tabs)/(finances)',
    });

    return { expenseId };
  },
});

export const updateExpense = mutation({
  args: {
    expenseId: v.id('expenses'),
    title: v.string(),
    amountCents: v.number(),
    paidBy: v.id('users'),
    category: v.optional(v.string()),
    note: v.optional(v.string()),
    expenseDate: v.optional(v.number()),
    originalAmountCents: v.optional(v.number()),
    originalCurrency: v.optional(v.string()),
    exchangeRate: v.optional(v.number()),
    receiptStorageId: v.optional(v.union(v.id('_storage'), v.null())),
    splitType: splitTypeValidator,
    participantIds: v.optional(v.array(v.id('users'))),
    customSplits: v.optional(v.array(customSplitInputValidator)),
    weightedSplits: v.optional(v.array(weightedSplitInputValidator)),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const expense = await ctx.db.get('expenses', args.expenseId);
    if (expense === null) {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Expense not found.',
      });
    }
    if (expense.isSettlement) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Settlements cannot be edited — delete and record a new payment instead.',
      });
    }

    await requireFlatMembership(ctx, expense.flatId);
    const { trimmedTitle, amountCents } = validateTitleAndAmount(args.title, args.amountCents);
    const memberIdSet = await getFlatMemberIdSet(ctx, expense.flatId);

    if (!memberIdSet.has(args.paidBy)) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Payer must belong to this flat.',
      });
    }

    const { splits, splitWeights } = resolveValidatedSplits(
      amountCents,
      args.splitType,
      memberIdSet,
      args.participantIds,
      args.customSplits,
      args.weightedSplits,
    );

    const nextReceiptId =
      args.receiptStorageId === undefined
        ? expense.receiptStorageId
        : (args.receiptStorageId ?? undefined);
    if (
      expense.receiptStorageId !== undefined &&
      args.receiptStorageId !== undefined &&
      expense.receiptStorageId !== nextReceiptId
    ) {
      await ctx.storage.delete(expense.receiptStorageId);
    }

    await ctx.db.patch('expenses', expense._id, {
      title: trimmedTitle,
      amountCents,
      paidBy: args.paidBy,
      category: normalizeOptionalText(args.category, 32),
      note: normalizeOptionalText(args.note, 200),
      expenseDate: args.expenseDate ?? expense.expenseDate ?? expense.createdAt,
      originalAmountCents: args.originalAmountCents,
      originalCurrency: normalizeOptionalText(args.originalCurrency, 8)?.toUpperCase(),
      exchangeRate: args.exchangeRate,
      receiptStorageId: nextReceiptId,
      splitType: args.splitType,
      splitWeights,
    });

    const existingSplits = await ctx.db
      .query('expenseSplits')
      .withIndex('by_expense', (q) => q.eq('expenseId', expense._id))
      .collect();

    await Promise.all(existingSplits.map((s) => ctx.db.delete('expenseSplits', s._id)));
    await Promise.all(
      splits.map((split) =>
        ctx.db.insert('expenseSplits', {
          expenseId: expense._id,
          userId: split.userId,
          shareCents: split.shareCents,
        }),
      ),
    );

    return null;
  },
});

export const recordSettlement = mutation({
  args: {
    flatId: v.id('flats'),
    fromUserId: v.id('users'),
    toUserId: v.id('users'),
    amountCents: v.number(),
  },
  returns: v.object({
    expenseId: v.id('expenses'),
  }),
  handler: async (ctx, args) => {
    const { userId } = await requireFlatMembership(ctx, args.flatId);
    if (args.fromUserId === args.toUserId) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Settlement must be between two different roommates.',
      });
    }
    if (
      !Number.isInteger(args.amountCents) ||
      args.amountCents <= 0 ||
      args.amountCents > MAX_AMOUNT_CENTS
    ) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Settlement amount must be a positive whole cent amount.',
      });
    }

    const memberIdSet = await getFlatMemberIdSet(ctx, args.flatId);
    if (!memberIdSet.has(args.fromUserId) || !memberIdSet.has(args.toUserId)) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Both roommates in a settlement must belong to this flat.',
      });
    }

    const now = Date.now();
    const expenseId = await ctx.db.insert('expenses', {
      flatId: args.flatId,
      title: 'Settlement',
      amountCents: args.amountCents,
      paidBy: args.fromUserId,
      isSettlement: true,
      expenseDate: now,
      createdAt: now,
    });

    await ctx.db.insert('expenseSplits', {
      expenseId,
      userId: args.toUserId,
      shareCents: args.amountCents,
    });

    const [flat, fromUser] = await Promise.all([
      ctx.db.get('flats', args.flatId),
      ctx.db.get('users', args.fromUserId),
    ]);
    const fromName = fromUser?.name?.trim() || 'A roommate';
    const amountLabel = formatMoneyForNotification(args.amountCents, flat?.currency ?? 'EUR');
    await scheduleUserPushNotifications(ctx, {
      recipientUserIds: [args.fromUserId, args.toUserId],
      excludeUserId: userId,
      title: 'Settlement recorded',
      body: `${fromName} recorded a ${amountLabel} settlement.`,
      route: '/(tabs)/(finances)',
    });

    return { expenseId };
  },
});

export const removeExpense = mutation({
  args: {
    expenseId: v.id('expenses'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const expense = await ctx.db.get('expenses', args.expenseId);
    if (expense === null) {
      return null;
    }

    await requireFlatMembership(ctx, expense.flatId);

    const splits = await ctx.db
      .query('expenseSplits')
      .withIndex('by_expense', (q) => q.eq('expenseId', expense._id))
      .collect();

    if (expense.receiptStorageId !== undefined) {
      await ctx.storage.delete(expense.receiptStorageId);
    }
    await Promise.all(splits.map((split) => ctx.db.delete('expenseSplits', split._id)));
    await ctx.db.delete('expenses', expense._id);

    return null;
  },
});

export const createRecurringExpense = mutation({
  args: {
    flatId: v.id('flats'),
    title: v.string(),
    amountCents: v.number(),
    paidBy: v.optional(v.id('users')),
    category: v.optional(v.string()),
    splitType: splitTypeValidator,
    participantIds: v.optional(v.array(v.id('users'))),
    customSplits: v.optional(v.array(customSplitInputValidator)),
    weightedSplits: v.optional(v.array(weightedSplitInputValidator)),
    dayOfMonth: v.number(),
    cadence: v.optional(recurringCadenceValidator),
    createFirstNow: v.optional(v.boolean()),
  },
  returns: v.object({
    recurringExpenseId: v.id('recurringExpenses'),
    firstExpenseId: v.optional(v.id('expenses')),
  }),
  handler: async (ctx, args) => {
    const { userId } = await requireFlatMembership(ctx, args.flatId);
    const { trimmedTitle, amountCents } = validateTitleAndAmount(args.title, args.amountCents);
    if (!Number.isInteger(args.dayOfMonth) || args.dayOfMonth < 1 || args.dayOfMonth > 28) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Day of month must be between 1 and 28.',
      });
    }

    const memberIdSet = await getFlatMemberIdSet(ctx, args.flatId);
    const payerId = args.paidBy ?? userId;
    if (!memberIdSet.has(payerId)) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Payer must belong to this flat.',
      });
    }

    const { splits: validatedSplits, splitWeights } = resolveValidatedSplits(
      amountCents,
      args.splitType,
      memberIdSet,
      args.participantIds,
      args.customSplits,
      args.weightedSplits,
    );

    const participantIds = validatedSplits.map((split) => split.userId);
    const customSharesCents =
      args.splitType === 'custom'
        ? Object.fromEntries(validatedSplits.map((split) => [split.userId, split.shareCents]))
        : undefined;

    const category = normalizeOptionalText(args.category, 32);
    const cadence: RecurringCadence = args.cadence ?? 'monthly';
    const now = Date.now();
    const nextRunAt = computeNextRecurringRunAt(args.dayOfMonth, cadence, now);

    const recurringExpenseId = await ctx.db.insert('recurringExpenses', {
      flatId: args.flatId,
      title: trimmedTitle,
      amountCents,
      paidBy: payerId,
      category,
      splitType: args.splitType,
      participantIds,
      customSharesCents,
      splitWeights,
      dayOfMonth: args.dayOfMonth,
      cadence,
      nextRunAt,
      active: true,
    });

    let firstExpenseId: Id<'expenses'> | undefined;
    if (args.createFirstNow) {
      firstExpenseId = await ctx.db.insert('expenses', {
        flatId: args.flatId,
        title: trimmedTitle,
        amountCents,
        paidBy: payerId,
        isSettlement: false,
        category,
        expenseDate: now,
        splitType: args.splitType,
        splitWeights,
        recurringExpenseId,
        createdAt: now,
      });
      await Promise.all(
        validatedSplits.map((split) =>
          ctx.db.insert('expenseSplits', {
            expenseId: firstExpenseId!,
            userId: split.userId,
            shareCents: split.shareCents,
          }),
        ),
      );
    }

    return { recurringExpenseId, firstExpenseId };
  },
});

export const updateRecurringExpense = mutation({
  args: {
    recurringExpenseId: v.id('recurringExpenses'),
    title: v.string(),
    amountCents: v.number(),
    paidBy: v.id('users'),
    category: v.optional(v.string()),
    splitType: splitTypeValidator,
    participantIds: v.optional(v.array(v.id('users'))),
    customSplits: v.optional(v.array(customSplitInputValidator)),
    weightedSplits: v.optional(v.array(weightedSplitInputValidator)),
    dayOfMonth: v.number(),
    cadence: v.optional(recurringCadenceValidator),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const template = await ctx.db.get('recurringExpenses', args.recurringExpenseId);
    if (template === null) {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Recurring bill not found.',
      });
    }

    await requireFlatMembership(ctx, template.flatId);
    const { trimmedTitle, amountCents } = validateTitleAndAmount(args.title, args.amountCents);
    if (!Number.isInteger(args.dayOfMonth) || args.dayOfMonth < 1 || args.dayOfMonth > 28) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: 'Day of month must be between 1 and 28.',
      });
    }

    const memberIdSet = await getFlatMemberIdSet(ctx, template.flatId);
    if (!memberIdSet.has(args.paidBy)) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Payer must belong to this flat.',
      });
    }

    const { splits: validatedSplits, splitWeights } = resolveValidatedSplits(
      amountCents,
      args.splitType,
      memberIdSet,
      args.participantIds,
      args.customSplits,
      args.weightedSplits,
    );

    const participantIds = validatedSplits.map((split) => split.userId);
    const customSharesCents =
      args.splitType === 'custom'
        ? Object.fromEntries(validatedSplits.map((split) => [split.userId, split.shareCents]))
        : undefined;

    const cadence: RecurringCadence = args.cadence ?? template.cadence ?? 'monthly';
    const nextRunAt =
      args.dayOfMonth !== template.dayOfMonth || cadence !== (template.cadence ?? 'monthly')
        ? computeNextRecurringRunAt(args.dayOfMonth, cadence, Date.now())
        : template.nextRunAt;

    await ctx.db.patch('recurringExpenses', template._id, {
      title: trimmedTitle,
      amountCents,
      paidBy: args.paidBy,
      category: normalizeOptionalText(args.category, 32),
      splitType: args.splitType,
      participantIds,
      customSharesCents,
      splitWeights,
      dayOfMonth: args.dayOfMonth,
      cadence,
      nextRunAt,
    });

    return null;
  },
});

export const toggleRecurringExpense = mutation({
  args: {
    recurringExpenseId: v.id('recurringExpenses'),
    active: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const template = await ctx.db.get('recurringExpenses', args.recurringExpenseId);
    if (template === null) {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Recurring bill not found.',
      });
    }

    await requireFlatMembership(ctx, template.flatId);

    const nextRunAt = args.active
      ? computeNextRecurringRunAt(template.dayOfMonth, template.cadence ?? 'monthly', Date.now())
      : template.nextRunAt;

    await ctx.db.patch('recurringExpenses', template._id, {
      active: args.active,
      nextRunAt,
    });

    return null;
  },
});

export const removeRecurringExpense = mutation({
  args: {
    recurringExpenseId: v.id('recurringExpenses'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthUserId(ctx);
    const template = await ctx.db.get('recurringExpenses', args.recurringExpenseId);
    if (template === null) {
      return null;
    }

    await requireFlatMembership(ctx, template.flatId);
    await ctx.db.delete('recurringExpenses', template._id);
    return null;
  },
});

/**
 * Idempotent internal mutation called by the daily cron job in `convex/crons.ts`.
 * Materializes all active recurring bills whose `nextRunAt <= now` and atomically
 * advances `nextRunAt` to the next monthly occurrence.
 */
export const materializeDueRecurringExpenses = internalMutation({
  args: {},
  returns: v.object({
    createdCount: v.number(),
  }),
  handler: async (ctx) => {
    const now = Date.now();
    const dueTemplates = await ctx.db
      .query('recurringExpenses')
      .withIndex('by_active_and_next_run', (q) => q.eq('active', true).lte('nextRunAt', now))
      .collect();

    let createdCount = 0;

    for (const template of dueTemplates) {
      let splits: { userId: Id<'users'>; shareCents: number }[];
      if (template.splitType === 'custom' && template.customSharesCents) {
        splits = template.participantIds
          .map((userId) => ({
            userId,
            shareCents: template.customSharesCents?.[userId] ?? 0,
          }))
          .filter((s) => s.shareCents > 0);
      } else if (
        (template.splitType === 'shares' || template.splitType === 'percent') &&
        template.splitWeights
      ) {
        const weighted = template.participantIds
          .map((userId) => ({
            userId,
            weight: template.splitWeights?.[userId] ?? 0,
          }))
          .filter((w) => w.weight > 0);
        splits = splitByWeightsCents(template.amountCents, weighted);
      } else {
        splits = splitEqualCents(template.amountCents, template.participantIds);
      }

      const expenseId = await ctx.db.insert('expenses', {
        flatId: template.flatId,
        title: template.title,
        amountCents: template.amountCents,
        paidBy: template.paidBy,
        isSettlement: false,
        category: template.category,
        expenseDate: now,
        splitType: template.splitType,
        splitWeights: template.splitWeights,
        recurringExpenseId: template._id,
        createdAt: now,
      });

      await Promise.all(
        splits.map((split) =>
          ctx.db.insert('expenseSplits', {
            expenseId,
            userId: split.userId,
            shareCents: split.shareCents,
          }),
        ),
      );

      const nextRunAt = computeNextRecurringRunAt(
        template.dayOfMonth,
        template.cadence ?? 'monthly',
        now,
      );
      await ctx.db.patch('recurringExpenses', template._id, { nextRunAt });
      createdCount += 1;
    }

    return { createdCount };
  },
});
