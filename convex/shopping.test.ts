import { describe, expect, it } from 'vitest';

import { api } from './_generated/api';
import { createTestConvex, signUpAs } from './test.setup';

describe('Phase 2: shopping list, catalog autocomplete, and checkout to expense', () => {
  it('adds items, updates catalog useCount/defaultCategory, and supports toggle/update/clear', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, { name: 'WG Shop' });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const { itemId: milkId } = await alice.mutation(api.shopping.addItem, {
      flatId,
      name: 'Oat Milk',
      category: 'Dairy',
      quantity: '2L',
    });

    await bob.mutation(api.shopping.addItem, {
      flatId,
      name: '  oat   milk ',
      category: 'Dairy',
      quantity: '1L',
    });

    await alice.mutation(api.shopping.addItem, {
      flatId,
      name: 'Apples',
      category: 'Produce',
      note: 'Crisp green ones',
    });

    const catalog = await alice.query(api.shopping.listCatalog, { flatId });
    expect(catalog.map((c) => [c.normalizedName, c.useCount, c.defaultCategory])).toEqual([
      ['oat milk', 2, 'Dairy'],
      ['apples', 1, 'Produce'],
    ]);

    await bob.mutation(api.shopping.toggleItem, { itemId: milkId, isChecked: true });
    await alice.mutation(api.shopping.updateItem, { itemId: milkId, quantity: '3L' });

    const items = await alice.query(api.shopping.listItems, { flatId });
    expect(items).toHaveLength(3);
    // Checked items sort after unchecked items
    expect(items[items.length - 1]).toMatchObject({
      id: milkId,
      isChecked: true,
      quantity: '3L',
    });

    const cleared = await alice.mutation(api.shopping.clearCheckedItems, { flatId });
    expect(cleared).toEqual({ deletedCount: 1 });

    const afterClear = await alice.query(api.shopping.listItems, { flatId });
    expect(afterClear).toHaveLength(2);
    expect(afterClear.every((item) => !item.isChecked)).toBe(true);
  });

  it('atomically checks out checked items into a split expense while keeping unchecked items', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');
    const charlie = await signUpAs(t, 'charlie');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, { name: 'WG Trio' });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });
    await charlie.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const { itemId: pastaId } = await alice.mutation(api.shopping.addItem, {
      flatId,
      name: 'Pasta',
      category: 'Pantry',
    });
    const { itemId: sauceId } = await bob.mutation(api.shopping.addItem, {
      flatId,
      name: 'Tomato Sauce',
      category: 'Pantry',
    });
    const { itemId: soapId } = await charlie.mutation(api.shopping.addItem, {
      flatId,
      name: 'Dish Soap',
      category: 'dm',
    });

    await alice.mutation(api.shopping.toggleItem, { itemId: pastaId, isChecked: true });
    await alice.mutation(api.shopping.toggleItem, { itemId: sauceId, isChecked: true });

    // €10.00 split across 3 roommates -> 334, 333, 333 cents
    const checkout = await alice.mutation(api.shopping.checkoutCheckedToExpense, {
      flatId,
      title: 'REWE run',
      amountCents: 1000,
    });

    expect(checkout.clearedCount).toBe(2);

    // Only unchecked Dish Soap remains
    const remaining = await alice.query(api.shopping.listItems, { flatId });
    expect(remaining.map((i) => i.id)).toEqual([soapId]);

    // Verify expense and splits in DB
    const stored = await t.run(async (ctx) => {
      const expense = await ctx.db.get('expenses', checkout.expenseId);
      const splits = await ctx.db
        .query('expenseSplits')
        .withIndex('by_expense', (q) => q.eq('expenseId', checkout.expenseId))
        .collect();
      return { expense, splits };
    });

    expect(stored.expense).toMatchObject({
      flatId,
      title: 'REWE run',
      amountCents: 1000,
      isSettlement: false,
    });
    const shareValues = stored.splits.map((s) => s.shareCents).sort((a, b) => b - a);
    expect(shareValues).toEqual([334, 333, 333]);
  });

  it('rejects cross-flat access and non-member checkout participants', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const outsider = await signUpAs(t, 'outsider');

    const { flatId } = await alice.mutation(api.flats.createFlat, { name: 'Private Flat' });
    const { itemId } = await alice.mutation(api.shopping.addItem, {
      flatId,
      name: 'Coffee',
      category: 'Pantry',
    });
    await alice.mutation(api.shopping.toggleItem, { itemId, isChecked: true });

    const outsiderMe = await outsider.query(api.users.me, {});
    if (!outsiderMe) throw new Error('Expected outsider user');

    await expect(outsider.query(api.shopping.listItems, { flatId })).rejects.toThrow();
    await expect(outsider.query(api.shopping.listCatalog, { flatId })).rejects.toThrow();
    await expect(
      outsider.mutation(api.shopping.addItem, { flatId, name: 'Sneaky' }),
    ).rejects.toThrow();
    await expect(
      outsider.mutation(api.shopping.toggleItem, { itemId, isChecked: false }),
    ).rejects.toThrow();
    await expect(
      outsider.mutation(api.shopping.updateItem, { itemId, name: 'Hacked' }),
    ).rejects.toThrow();
    await expect(outsider.mutation(api.shopping.removeItem, { itemId })).rejects.toThrow();
    await expect(outsider.mutation(api.shopping.clearCheckedItems, { flatId })).rejects.toThrow();
    await expect(
      outsider.mutation(api.shopping.checkoutCheckedToExpense, {
        flatId,
        title: 'Hack',
        amountCents: 500,
      }),
    ).rejects.toThrow();

    // Even Alice cannot include an outsider as a split participant
    await expect(
      alice.mutation(api.shopping.checkoutCheckedToExpense, {
        flatId,
        title: 'Bad Split',
        amountCents: 500,
        participantIds: [outsiderMe.id],
      }),
    ).rejects.toThrow();
  });

  it('remembers item prices, tracks store history, and recalculates on observation delete', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice_price');
    const { flatId } = await alice.mutation(api.flats.createFlat, {
      name: 'Price WG',
      currency: 'EUR',
    });

    const { itemId } = await alice.mutation(api.shopping.addItem, {
      flatId,
      name: 'Oat Milk',
      store: 'Aldi',
      quantity: '2',
    });
    await alice.mutation(api.shopping.toggleItem, { itemId, isChecked: true });

    await alice.mutation(api.shopping.checkoutCheckedToExpense, {
      flatId,
      title: 'Aldi',
      amountCents: 358,
      itemPrices: [{ itemId, unitPriceCents: 179, store: 'Aldi' }],
    });

    // Re-adding Oat Milk pre-fills the remembered unit price as unconfirmed
    const { itemId: secondItemId } = await alice.mutation(api.shopping.addItem, {
      flatId,
      name: 'oat milk',
      store: 'Rewe',
    });
    const items = await alice.query(api.shopping.listItems, { flatId });
    const readded = items.find((i) => i.id === secondItemId);
    expect(readded?.unitPriceCents).toBe(179);
    expect(readded?.priceConfirmed).toBe(false);

    // Updating price in the aisle logs a second observation at Rewe
    await alice.mutation(api.shopping.updateItem, {
      itemId: secondItemId,
      unitPriceCents: 199,
      store: 'Rewe',
    });

    const history = await alice.query(api.shopping.getItemPriceHistory, {
      flatId,
      itemName: 'Oat Milk',
    });
    expect(history.catalogItem?.lastPriceCents).toBe(199);
    expect(history.catalogItem?.lastPriceStore).toBe('Rewe');
    expect(history.observations).toHaveLength(2);

    // Deleting the newest observation reverts catalog lastPrice to Aldi €1.79
    const newestObs = history.observations[0];
    expect(newestObs).toBeDefined();
    if (newestObs) {
      await alice.mutation(api.shopping.deletePriceObservation, {
        observationId: newestObs.id,
      });
    }

    const afterDelete = await alice.query(api.shopping.getItemPriceHistory, {
      flatId,
      itemName: 'Oat Milk',
    });
    expect(afterDelete.observations).toHaveLength(1);
    expect(afterDelete.catalogItem?.lastPriceCents).toBe(179);
    expect(afterDelete.catalogItem?.lastPriceStore).toBe('Aldi');
  });
});
