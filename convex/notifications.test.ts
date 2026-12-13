import { describe, expect, it } from 'vitest';

import { api, internal } from './_generated/api';
import { createTestConvex, signUpAs } from './test.setup';

describe('Phase 5: push notifications, token hygiene, and reminders', () => {
  it('registers, deduplicates, unregisters push tokens and toggles mute preference', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');

    const initial = await alice.query(api.notifications.getNotificationSettings, {});
    expect(initial).toEqual({ enabled: true, deviceCount: 0 });

    await expect(
      alice.mutation(api.notifications.registerPushToken, { token: 'not-a-valid-token' }),
    ).rejects.toThrow();

    const r1 = await alice.mutation(api.notifications.registerPushToken, {
      token: 'ExponentPushToken[device-a]',
    });
    expect(r1).toEqual({ registered: true, deviceCount: 1 });

    // Re-registering same token deduplicates
    const r2 = await alice.mutation(api.notifications.registerPushToken, {
      token: 'ExponentPushToken[device-a]',
    });
    expect(r2).toEqual({ registered: true, deviceCount: 1 });

    // Second device adds cleanly
    const r3 = await alice.mutation(api.notifications.registerPushToken, {
      token: 'ExpoPushToken[device-b]',
    });
    expect(r3).toEqual({ registered: true, deviceCount: 2 });

    // Mute toggle
    await alice.mutation(api.notifications.setNotificationsEnabled, { enabled: false });
    expect(await alice.query(api.notifications.getNotificationSettings, {})).toEqual({
      enabled: false,
      deviceCount: 2,
    });

    // Unregister one token
    const removed = await alice.mutation(api.notifications.unregisterPushToken, {
      token: 'ExponentPushToken[device-a]',
    });
    expect(removed).toEqual({ removed: true, deviceCount: 1 });
  });

  it('sends overdue chore reminders once per 24h and prunes invalid tokens', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, {
      name: 'WG Cron',
    });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const bobMe = await bob.query(api.users.me, {});
    expect(bobMe).not.toBeNull();
    if (!bobMe) return;

    await bob.mutation(api.notifications.registerPushToken, {
      token: 'ExponentPushToken[bob-device-1]',
    });

    await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Vacuum hallway',
      points: 10,
      scheduleType: 'recurring',
      intervalDays: 7,
      assignmentMode: 'fixed',
      assignedTo: bobMe.id,
      dueNow: true,
    });

    const now = Date.now() + 60_000;
    const firstRun = await t.mutation(internal.notifications.sendOverdueChoreReminders, {
      nowMs: now,
    });
    expect(firstRun).toEqual({ remindedChores: 1, queuedMessages: 1 });

    // Running again 1 hour later does not double-remind
    const secondRun = await t.mutation(internal.notifications.sendOverdueChoreReminders, {
      nowMs: now + 60 * 60 * 1000,
    });
    expect(secondRun).toEqual({ remindedChores: 0, queuedMessages: 0 });

    // Pruning invalid token removes it cleanly from Bob's device list
    const pruned = await t.mutation(internal.notifications.pruneInvalidTokens, {
      removals: [{ userId: bobMe.id, token: 'ExponentPushToken[bob-device-1]' }],
    });
    expect(pruned).toEqual({ prunedCount: 1 });

    expect(await bob.query(api.notifications.getNotificationSettings, {})).toEqual({
      enabled: true,
      deviceCount: 0,
    });
  });
});
