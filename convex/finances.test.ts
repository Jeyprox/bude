import { describe, expect, it } from 'vitest';

import { api, internal } from './_generated/api';
import { createTestConvex, signUpAs } from './test.setup';

describe('Phase 4: shared finances, split modes, editing, debt simplification, and recurring bills', () => {
  it('supports equal, exact, shares, and percent splits, high-trust editing, and partial settlements', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');
    const clara = await signUpAs(t, 'clara');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, {
      name: 'WG Finances',
    });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });
    await clara.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const [aliceMe, bobMe, claraMe] = await Promise.all([
      alice.query(api.users.me, {}),
      bob.query(api.users.me, {}),
      clara.query(api.users.me, {}),
    ]);
    if (!aliceMe || !bobMe || !claraMe) throw new Error('Expected users');

    // Alice pays €30.00 split by shares 2:1 (Clara excluded via 0 weight -> Alice 2000, Bob 1000)
    const { expenseId: dinnerId } = await alice.mutation(api.finances.createExpense, {
      flatId,
      title: 'Pizza night',
      amountCents: 3000,
      category: 'dining',
      note: 'Two pizzas',
      splitType: 'shares',
      weightedSplits: [
        { userId: aliceMe.id, weight: 2 },
        { userId: bobMe.id, weight: 1 },
        { userId: claraMe.id, weight: 0 },
      ],
    });

    // High-trust edit: Bob edits Alice's expense to include Clara equally (€10 each -> Alice +2000, Bob -1000, Clara -1000)
    await bob.mutation(api.finances.updateExpense, {
      expenseId: dinnerId,
      title: 'REWE groceries',
      amountCents: 3000,
      paidBy: aliceMe.id,
      category: 'groceries',
      note: 'Updated split',
      splitType: 'equal',
      participantIds: [aliceMe.id, bobMe.id, claraMe.id],
    });

    // Bob pays €15.00 custom split (Clara owes €15.00 -> Alice +2000, Bob +500, Clara -2500)
    const { expenseId: customId } = await bob.mutation(api.finances.createExpense, {
      flatId,
      title: 'Shared detergent',
      amountCents: 1500,
      category: 'household',
      splitType: 'custom',
      customSplits: [{ userId: claraMe.id, shareCents: 1500 }],
    });

    const overview = await alice.query(api.finances.getOverview, { flatId });
    expect(overview.totalSpentThisMonthCents).toBe(4500);
    expect(overview.expenses[0]?.category).toBe('household');
    expect(overview.balances.map((b) => [b.username, b.netBalanceCents])).toEqual([
      ['alice', 2000],
      ['bob', 500],
      ['clara', -2500],
    ]);

    // Simplified transfers: Clara -> Alice €20, Clara -> Bob €5
    expect(
      overview.transfers.map((tr) => [tr.fromUsername, tr.toUsername, tr.amountCents]),
    ).toEqual([
      ['clara', 'alice', 2000],
      ['clara', 'bob', 500],
    ]);

    // Partial settlement: Clara pays Alice €12.00 of €20.00
    await clara.mutation(api.finances.recordSettlement, {
      flatId,
      fromUserId: claraMe.id,
      toUserId: aliceMe.id,
      amountCents: 1200,
    });
    const afterPartial = await alice.query(api.finances.getOverview, { flatId });
    expect(afterPartial.balances.find((b) => b.username === 'alice')?.netBalanceCents).toBe(800);
    expect(afterPartial.balances.find((b) => b.username === 'clara')?.netBalanceCents).toBe(-1300);

    // Finish settling remaining transfers
    await clara.mutation(api.finances.recordSettlement, {
      flatId,
      fromUserId: claraMe.id,
      toUserId: aliceMe.id,
      amountCents: 800,
    });
    await clara.mutation(api.finances.recordSettlement, {
      flatId,
      fromUserId: claraMe.id,
      toUserId: bobMe.id,
      amountCents: 500,
    });

    const settled = await bob.query(api.finances.getOverview, { flatId });
    expect(settled.transfers).toHaveLength(0);
    expect(settled.balances.every((b) => b.netBalanceCents === 0)).toBe(true);
    expect(settled.totalSpentThisMonthCents).toBe(4500);

    // Non-admin Clara cannot delete Bob's expense, but Bob (payer) can
    await expect(
      clara.mutation(api.finances.removeExpense, { expenseId: customId }),
    ).rejects.toThrow();
    await bob.mutation(api.finances.removeExpense, { expenseId: customId });
  });

  it('toggles between Simplified debts and Direct pairwise debts per flat', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');
    const clara = await signUpAs(t, 'clara');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, {
      name: 'WG Chain',
    });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });
    await clara.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const [bobMe, claraMe] = await Promise.all([
      bob.query(api.users.me, {}),
      clara.query(api.users.me, {}),
    ]);
    if (!bobMe || !claraMe) throw new Error('Expected users');

    // Alice pays €10 for Bob; Bob pays €10 for Clara
    await alice.mutation(api.finances.createExpense, {
      flatId,
      title: 'Coffee',
      amountCents: 1000,
      splitType: 'equal',
      participantIds: [bobMe.id],
    });
    await bob.mutation(api.finances.createExpense, {
      flatId,
      title: 'Snacks',
      amountCents: 1000,
      splitType: 'equal',
      participantIds: [claraMe.id],
    });

    // Simplified (default): Clara -> Alice €10 (1 transfer)
    const simplified = await alice.query(api.finances.getOverview, { flatId });
    expect(simplified.simplifyDebts).toBe(true);
    expect(
      simplified.transfers.map((tr) => [tr.fromUsername, tr.toUsername, tr.amountCents]),
    ).toEqual([['clara', 'alice', 1000]]);

    // Direct pairwise: Bob -> Alice €10 AND Clara -> Bob €10 (2 transfers)
    await bob.mutation(api.finances.setSimplifyDebts, { flatId, simplifyDebts: false });
    const direct = await alice.query(api.finances.getOverview, { flatId });
    expect(direct.simplifyDebts).toBe(false);
    expect(direct.transfers.map((tr) => [tr.fromUsername, tr.toUsername, tr.amountCents])).toEqual([
      ['bob', 'alice', 1000],
      ['clara', 'bob', 1000],
    ]);
  });

  it('materializes weighted/percent recurring bills idempotently via internal cron mutation', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, {
      name: 'WG Bills',
    });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const [aliceMe, bobMe] = await Promise.all([
      alice.query(api.users.me, {}),
      bob.query(api.users.me, {}),
    ]);
    if (!aliceMe || !bobMe) throw new Error('Expected users');

    // Rent split 60% / 40% by room size
    const { recurringExpenseId } = await alice.mutation(api.finances.createRecurringExpense, {
      flatId,
      title: 'Rent',
      amountCents: 100_000,
      category: 'rent',
      splitType: 'percent',
      weightedSplits: [
        { userId: aliceMe.id, weight: 60 },
        { userId: bobMe.id, weight: 40 },
      ],
      dayOfMonth: 1,
    });

    await t.run(async (ctx) => {
      await ctx.db.patch('recurringExpenses', recurringExpenseId, {
        nextRunAt: Date.now() - 1000,
      });
    });

    const firstRun = await t.mutation(internal.finances.materializeDueRecurringExpenses, {});
    expect(firstRun.createdCount).toBe(1);

    const secondRun = await t.mutation(internal.finances.materializeDueRecurringExpenses, {});
    expect(secondRun.createdCount).toBe(0);

    const overview = await alice.query(api.finances.getOverview, { flatId });
    expect(overview.expenses).toHaveLength(1);
    expect(overview.expenses[0]).toMatchObject({
      title: 'Rent',
      category: 'rent',
      amountCents: 100_000,
      recurringExpenseId,
    });
    expect(overview.transfers[0]).toMatchObject({
      fromUsername: 'bob',
      toUsername: 'alice',
      amountCents: 40_000,
    });
  });

  it('enforces flat membership guards and rejects mismatched custom/percent splits', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const outsider = await signUpAs(t, 'outsider');

    const { flatId } = await alice.mutation(api.flats.createFlat, { name: 'WG Private' });
    const [aliceMe, outsiderMe] = await Promise.all([
      alice.query(api.users.me, {}),
      outsider.query(api.users.me, {}),
    ]);
    if (!aliceMe || !outsiderMe) throw new Error('Expected users');

    await expect(outsider.query(api.finances.getOverview, { flatId })).rejects.toThrow();
    await expect(
      outsider.mutation(api.finances.setSimplifyDebts, { flatId, simplifyDebts: false }),
    ).rejects.toThrow();

    await expect(
      alice.mutation(api.finances.createExpense, {
        flatId,
        title: 'Bad percent',
        amountCents: 1000,
        splitType: 'percent',
        weightedSplits: [{ userId: aliceMe.id, weight: 80 }],
      }),
    ).rejects.toThrow();

    await expect(
      alice.mutation(api.finances.createExpense, {
        flatId,
        title: 'Bad split',
        amountCents: 1000,
        splitType: 'equal',
        participantIds: [aliceMe.id, outsiderMe.id],
      }),
    ).rejects.toThrow();
  });
});
