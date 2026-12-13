import { describe, expect, it } from 'vitest';

import { api, internal } from './_generated/api';
import { createTestConvex, signUpAs } from './test.setup';

describe('Pro features: split presets, chore notes, multi-currency metadata, and webhooks', () => {
  it('supports split presets, chore notes, foreign currency metadata, and webhook endpoints', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, {
      name: 'WG Pro',
    });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const flatInfo = await alice.query(api.flats.getMyFlat, {});
    const aliceId = flatInfo!.members.find((m) => m.username === 'alice')!.userId;
    const bobId = flatInfo!.members.find((m) => m.username === 'bob')!.userId;

    // 1. Saved split preset CRUD
    const { presetId } = await alice.mutation(api.finances.saveSplitPreset, {
      flatId,
      name: 'Rent by room',
      splitType: 'percent',
      weights: { [aliceId]: 60, [bobId]: 40 },
    });

    const withPreset = await alice.query(api.finances.getOverview, { flatId });
    expect(withPreset.splitPresets).toHaveLength(1);
    expect(withPreset.splitPresets[0]).toMatchObject({
      id: presetId,
      name: 'Rent by room',
      splitType: 'percent',
    });

    // 2. Foreign currency metadata saved alongside normalized flat amountCents
    await alice.mutation(api.finances.createExpense, {
      flatId,
      title: 'Zurich snacks',
      amountCents: 2540,
      originalAmountCents: 2400,
      originalCurrency: 'CHF',
      exchangeRate: 1.0583,
      splitType: 'equal',
      participantIds: [aliceId, bobId],
    });
    const afterFx = await alice.query(api.finances.getOverview, { flatId });
    expect(afterFx.expenses[0]).toMatchObject({
      title: 'Zurich snacks',
      amountCents: 2540,
      originalAmountCents: 2400,
      originalCurrency: 'CHF',
    });

    await alice.mutation(api.finances.deleteSplitPreset, { presetId });
    const afterDeletePreset = await alice.query(api.finances.getOverview, { flatId });
    expect(afterDeletePreset.splitPresets).toHaveLength(0);

    // 3. Optional chore note
    const { choreId } = await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Clean kitchen',
      note: 'Wipe stovetop and empty compost',
      points: 3,
      scheduleType: 'recurring',
      intervalDays: 7,
      assignmentMode: 'rotating',
    });
    const choresOverview = await alice.query(api.chores.getOverview, { flatId });
    expect(choresOverview.chores.find((c) => c.id === choreId)?.note).toBe(
      'Wipe stovetop and empty compost',
    );

    // 4. Webhook token rotation + shopping & chore webhook mutations
    const { webhookToken } = await alice.mutation(api.flats.rotateWebhookToken, { flatId });
    expect(webhookToken).toMatch(/^shd_/);

    const badShop = await t.mutation(internal.webhooks.addShoppingFromWebhook, {
      webhookToken: 'shd_invalid',
      name: 'Oat milk',
    });
    expect(badShop).toMatchObject({ ok: false, status: 401 });

    const goodShop = await t.mutation(internal.webhooks.addShoppingFromWebhook, {
      webhookToken,
      name: 'Oat milk',
      quantity: '2L',
    });
    expect(goodShop).toMatchObject({ ok: true, name: 'Oat milk' });

    const goodChore = await t.mutation(internal.webhooks.completeChoreFromWebhook, {
      webhookToken,
      title: 'clean kitchen',
    });
    expect(goodChore).toMatchObject({ ok: true, choreTitle: 'Clean kitchen', pointsAwarded: 3 });

    await alice.mutation(api.flats.revokeWebhookToken, { flatId });
    const afterRevoke = await t.mutation(internal.webhooks.addShoppingFromWebhook, {
      webhookToken,
      name: 'Bread',
    });
    expect(afterRevoke).toMatchObject({ ok: false, status: 401 });
  });
});
