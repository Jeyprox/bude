import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
  users: defineTable({
    name: v.optional(v.string()),
    avatarColor: v.string(),
    paypalHandle: v.optional(v.string()),
    iban: v.optional(v.string()),
    pushTokens: v.array(v.string()),
    notificationsEnabled: v.optional(v.boolean()),
    createdAt: v.number(),
  }),

  flats: defineTable({
    name: v.string(),
    inviteCode: v.string(),
    currency: v.string(),
    choresResetAt: v.optional(v.number()),
    simplifyDebts: v.optional(v.boolean()),
    lastShoppingTripAt: v.optional(v.number()),
    webhookToken: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index('by_invite_code', ['inviteCode'])
    .index('by_webhook_token', ['webhookToken']),

  memberships: defineTable({
    flatId: v.id('flats'),
    userId: v.id('users'),
    isAway: v.boolean(),
    awaySince: v.optional(v.number()),
    pointsBaseline: v.number(),
    joinedAt: v.number(),
  })
    .index('by_flat', ['flatId'])
    .index('by_user', ['userId'])
    .index('by_flat_and_user', ['flatId', 'userId']),

  shoppingItems: defineTable({
    flatId: v.id('flats'),
    name: v.string(),
    category: v.optional(v.string()),
    store: v.optional(v.string()),
    quantity: v.optional(v.string()),
    note: v.optional(v.string()),
    unitPriceCents: v.optional(v.number()),
    priceConfirmed: v.optional(v.boolean()),
    isChecked: v.boolean(),
    checkedBy: v.optional(v.id('users')),
    checkedAt: v.optional(v.number()),
    createdBy: v.id('users'),
    createdAt: v.number(),
  })
    .index('by_flat', ['flatId'])
    .index('by_flat_and_checked', ['flatId', 'isChecked']),

  itemCatalog: defineTable({
    flatId: v.id('flats'),
    normalizedName: v.string(),
    displayName: v.string(),
    defaultCategory: v.optional(v.string()),
    defaultStore: v.optional(v.string()),
    useCount: v.number(),
    lastPriceCents: v.optional(v.number()),
    lastPriceStore: v.optional(v.string()),
    lastPriceAt: v.optional(v.number()),
  })
    .index('by_flat', ['flatId'])
    .index('by_flat_and_name', ['flatId', 'normalizedName']),

  itemPriceHistory: defineTable({
    flatId: v.id('flats'),
    catalogItemId: v.id('itemCatalog'),
    priceCents: v.number(),
    store: v.optional(v.string()),
    quantity: v.optional(v.string()),
    expenseId: v.optional(v.id('expenses')),
    recordedBy: v.id('users'),
    recordedAt: v.number(),
  })
    .index('by_catalog_item', ['catalogItemId', 'recordedAt'])
    .index('by_flat', ['flatId', 'recordedAt']),

  chores: defineTable({
    flatId: v.id('flats'),
    title: v.string(),
    note: v.optional(v.string()),
    points: v.number(),
    scheduleType: v.optional(
      v.union(v.literal('recurring'), v.literal('anytime'), v.literal('one_off')),
    ),
    intervalDays: v.optional(v.number()),
    assignmentMode: v.optional(
      v.union(v.literal('open'), v.literal('fixed'), v.literal('rotating')),
    ),
    assignedTo: v.optional(v.id('users')),
    lastCompletedAt: v.optional(v.number()),
    nextDueAt: v.optional(v.number()),
    lastReminderSentAt: v.optional(v.number()),
    archivedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index('by_flat', ['flatId'])
    .index('by_flat_and_due', ['flatId', 'nextDueAt']),

  choreLogs: defineTable({
    flatId: v.id('flats'),
    choreId: v.id('chores'),
    completedBy: v.id('users'),
    loggedBy: v.optional(v.id('users')),
    pointsAwarded: v.number(),
    completedAt: v.number(),
  })
    .index('by_flat', ['flatId'])
    .index('by_chore', ['choreId']),

  expenses: defineTable({
    flatId: v.id('flats'),
    title: v.string(),
    amountCents: v.number(),
    paidBy: v.id('users'),
    isSettlement: v.boolean(),
    category: v.optional(v.string()),
    note: v.optional(v.string()),
    expenseDate: v.optional(v.number()),
    originalAmountCents: v.optional(v.number()),
    originalCurrency: v.optional(v.string()),
    exchangeRate: v.optional(v.number()),
    receiptStorageId: v.optional(v.id('_storage')),
    splitType: v.optional(
      v.union(v.literal('equal'), v.literal('custom'), v.literal('shares'), v.literal('percent')),
    ),
    splitWeights: v.optional(v.record(v.string(), v.number())),
    recurringExpenseId: v.optional(v.id('recurringExpenses')),
    createdAt: v.number(),
  })
    .index('by_flat', ['flatId'])
    .index('by_flat_and_created', ['flatId', 'createdAt']),

  expenseSplits: defineTable({
    expenseId: v.id('expenses'),
    userId: v.id('users'),
    shareCents: v.number(),
  })
    .index('by_expense', ['expenseId'])
    .index('by_user', ['userId']),

  recurringExpenses: defineTable({
    flatId: v.id('flats'),
    title: v.string(),
    amountCents: v.number(),
    paidBy: v.id('users'),
    category: v.optional(v.string()),
    splitType: v.union(
      v.literal('equal'),
      v.literal('custom'),
      v.literal('shares'),
      v.literal('percent'),
    ),
    participantIds: v.array(v.id('users')),
    customSharesCents: v.optional(v.record(v.string(), v.number())),
    splitWeights: v.optional(v.record(v.string(), v.number())),
    dayOfMonth: v.number(),
    cadence: v.optional(
      v.union(
        v.literal('weekly'),
        v.literal('biweekly'),
        v.literal('monthly'),
        v.literal('quarterly'),
        v.literal('yearly'),
      ),
    ),
    nextRunAt: v.number(),
    active: v.boolean(),
  })
    .index('by_flat', ['flatId'])
    .index('by_active_and_next_run', ['active', 'nextRunAt']),

  pinboardNotes: defineTable({
    flatId: v.id('flats'),
    title: v.string(),
    body: v.string(),
    category: v.union(
      v.literal('wifi'),
      v.literal('trash'),
      v.literal('contact'),
      v.literal('info'),
      v.literal('note'),
    ),
    isPinned: v.boolean(),
    createdBy: v.id('users'),
    updatedAt: v.number(),
    createdAt: v.number(),
  }).index('by_flat', ['flatId']),

  splitPresets: defineTable({
    flatId: v.id('flats'),
    name: v.string(),
    splitType: v.union(v.literal('shares'), v.literal('percent')),
    weights: v.record(v.string(), v.number()),
    createdBy: v.id('users'),
    createdAt: v.number(),
  }).index('by_flat', ['flatId']),

  exchangeRates: defineTable({
    baseCurrency: v.string(),
    dateKey: v.string(),
    rates: v.record(v.string(), v.number()),
    fetchedAt: v.number(),
  }).index('by_base_and_date', ['baseCurrency', 'dateKey']),
});
