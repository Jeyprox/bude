import { describe, expect, it } from 'vitest';

import { api } from './_generated/api';
import { createTestConvex, signUpAs } from './test.setup';

describe('Pinboard, PayPal profile, shopping trip broadcast, and chore snooze', () => {
  it('supports pinboard CRUD, pinning order, PayPal handle normalization, trip broadcast, and chore snooze', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, {
      name: 'WG Board',
    });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    // 1. PayPal handle & IBAN normalization on profile & visibility in flat members
    await alice.mutation(api.users.updateProfile, {
      name: 'Alice',
      paypalHandle: 'https://paypal.me/alice_wg/',
      iban: 'de89 3704 0044 0532 0130 00',
    });
    const aliceMe = await alice.query(api.users.me, {});
    expect(aliceMe?.paypalHandle).toBe('alice_wg');
    expect(aliceMe?.iban).toBe('DE89370400440532013000');

    const bobFlat = await bob.query(api.flats.getMyFlat, {});
    const aliceMember = bobFlat?.members.find((m) => m.username === 'alice');
    expect(aliceMember?.paypalHandle).toBe('alice_wg');
    expect(aliceMember?.iban).toBe('DE89370400440532013000');

    // 2. Pinboard CRUD & pinned-first ordering
    const { noteId: regularId } = await alice.mutation(api.pinboard.createNote, {
      flatId,
      title: 'Trash schedule',
      body: 'Restmüll every Tuesday',
      category: 'trash',
      isPinned: false,
    });
    const { noteId: wifiId } = await bob.mutation(api.pinboard.createNote, {
      flatId,
      title: 'Wi-Fi',
      body: 'WG-Net / supersecret',
      category: 'wifi',
      isPinned: true,
    });

    const notes = await alice.query(api.pinboard.listNotes, { flatId });
    expect(notes.map((n) => [n.title, n.isPinned])).toEqual([
      ['Wi-Fi', true],
      ['Trash schedule', false],
    ]);

    await alice.mutation(api.pinboard.updateNote, {
      noteId: regularId,
      title: 'Trash days',
      body: 'Restmüll Tuesday, Papier Friday',
      category: 'trash',
      isPinned: true,
    });
    await bob.mutation(api.pinboard.removeNote, { noteId: wifiId });

    const remaining = await bob.query(api.pinboard.listNotes, { flatId });
    expect(remaining).toHaveLength(1);
    expect(remaining[0]).toMatchObject({ title: 'Trash days', isPinned: true });

    // 3. "Going shopping!" broadcast with 15-min cooldown
    await bob.mutation(api.notifications.registerPushToken, {
      token: 'ExponentPushToken[bob-phone]',
    });
    const trip = await alice.mutation(api.shopping.announceShoppingTrip, {
      flatId,
      store: 'dm',
    });
    expect(trip).toEqual({ notifiedCount: 1, queuedMessages: 1 });

    await expect(
      alice.mutation(api.shopping.announceShoppingTrip, { flatId, store: 'dm' }),
    ).rejects.toThrow();

    // 4. Chore snooze advances nextDueAt by requested days
    const { choreId } = await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Clean bathroom',
      points: 20,
      scheduleType: 'recurring',
      intervalDays: 7,
      dueNow: true,
    });

    const beforeSnooze = Date.now();
    const { nextDueAt } = await alice.mutation(api.chores.snoozeChore, {
      choreId,
      days: 2,
    });
    expect(nextDueAt).toBeGreaterThanOrEqual(beforeSnooze + 2 * 24 * 60 * 60 * 1000 - 1000);
  });
});
