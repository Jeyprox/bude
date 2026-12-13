import { describe, expect, it } from 'vitest';

import { api } from './_generated/api';
import { createTestConvex, signUpAs } from './test.setup';

describe('Phase 1: auth, flat onboarding, and authorization', () => {
  it('returns null for unauthenticated queries and rejects unauthenticated mutations', async () => {
    const t = createTestConvex();

    expect(await t.query(api.users.me, {})).toBeNull();
    expect(await t.query(api.flats.getMyFlat, {})).toBeNull();

    await expect(t.mutation(api.flats.createFlat, { name: 'WG Nord' })).rejects.toThrow();
    await expect(
      t.mutation(api.flats.joinFlatByInviteCode, { inviteCode: 'ABC234' }),
    ).rejects.toThrow();
    await expect(t.mutation(api.users.updateProfile, { name: 'Ghost' })).rejects.toThrow();
  });

  it('signs up users, updates profile, creates a flat, and lets roommates join by invite code', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    await alice.mutation(api.users.updateProfile, { name: 'Alice M.', avatarColor: '#059669' });
    const aliceMe = await alice.query(api.users.me, {});
    expect(aliceMe).toMatchObject({
      username: 'alice',
      name: 'Alice M.',
      avatarColor: '#059669',
    });

    const created = await alice.mutation(api.flats.createFlat, {
      name: 'Sonnenallee 42',
      currency: 'EUR',
    });
    expect(created.inviteCode).toHaveLength(6);

    // Bob joins with lowercase + whitespace around the code
    const joined = await bob.mutation(api.flats.joinFlatByInviteCode, {
      inviteCode: `  ${created.inviteCode.toLowerCase()} `,
    });
    expect(joined.flatId).toEqual(created.flatId);

    const flatState = await bob.query(api.flats.getMyFlat, {});
    expect(flatState?.flat.name).toBe('Sonnenallee 42');
    expect(flatState?.myMembership.role).toBe('member');
    expect(flatState?.members.map((m) => [m.username, m.role])).toEqual([
      ['alice', 'admin'],
      ['bob', 'member'],
    ]);
  });

  it('enforces flat membership and admin authorization guards', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');
    const charlie = await signUpAs(t, 'charlie');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, { name: 'Flat A' });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    // Non-member Charlie cannot touch Flat A
    await expect(
      charlie.mutation(api.flats.setAwayMode, { flatId, isAway: true }),
    ).rejects.toThrow();
    await expect(charlie.mutation(api.flats.regenerateInviteCode, { flatId })).rejects.toThrow();
    await expect(charlie.mutation(api.flats.leaveFlat, { flatId })).rejects.toThrow();

    // Non-admin Bob cannot rotate invite code
    await expect(bob.mutation(api.flats.regenerateInviteCode, { flatId })).rejects.toThrow();

    // Admin Alice can rotate invite code, invalidating the old one
    const rotated = await alice.mutation(api.flats.regenerateInviteCode, { flatId });
    expect(rotated.inviteCode).toHaveLength(6);
    if (rotated.inviteCode !== inviteCode) {
      await expect(
        charlie.mutation(api.flats.joinFlatByInviteCode, { inviteCode }),
      ).rejects.toThrow();
    }
  });

  it('re-baselines fairness points when returning from Away Mode', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, { name: 'WG Fair' });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const aliceMe = await alice.query(api.users.me, {});
    if (!aliceMe) throw new Error('Expected alice user');

    // Bob goes on vacation
    const away = await bob.mutation(api.flats.setAwayMode, { flatId, isAway: true });
    expect(away.isAway).toBe(true);

    // While Bob is away, Alice completes 30 points worth of chores
    await t.run(async (ctx) => {
      const choreId = await ctx.db.insert('chores', {
        flatId,
        title: 'Clean kitchen',
        points: 30,
        intervalDays: 7,
        nextDueAt: Date.now() + 7 * 86_400_000,
        createdAt: Date.now(),
      });
      await ctx.db.insert('choreLogs', {
        flatId,
        choreId,
        completedBy: aliceMe.id,
        pointsAwarded: 30,
        completedAt: Date.now(),
      });
    });

    // Bob returns -> baseline aligns to Alice's 30 active points
    const returned = await bob.mutation(api.flats.setAwayMode, { flatId, isAway: false });
    expect(returned).toEqual({ isAway: false, pointsBaseline: 30 });
  });

  it('promotes the next member to admin when the sole admin leaves and deletes empty flats', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, { name: 'WG Solo' });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    await alice.mutation(api.flats.leaveFlat, { flatId });
    expect(await alice.query(api.flats.getMyFlat, {})).toBeNull();

    const bobFlat = await bob.query(api.flats.getMyFlat, {});
    expect(bobFlat?.myMembership.role).toBe('admin');

    await bob.mutation(api.flats.leaveFlat, { flatId });
    expect(await bob.query(api.flats.getMyFlat, {})).toBeNull();

    // Flat doc should be cleaned up
    const remainingFlat = await t.run(async (ctx) => ctx.db.get('flats', flatId));
    expect(remainingFlat).toBeNull();
  });
});
