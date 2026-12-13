import { describe, expect, it } from 'vitest';

import { api } from './_generated/api';
import { createTestConvex, signUpAs } from './test.setup';

describe('Phase 3: chores, points, fairness balance, and undo', () => {
  it('creates chores, awards points on completion, computes fairness balance, and supports undo', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, { name: 'WG Clean' });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const { choreId } = await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Clean kitchen',
      points: 20,
      intervalDays: 7,
    });

    const before = await alice.query(api.chores.getOverview, { flatId });
    expect(before.chores).toHaveLength(1);
    expect(before.fairness.map((f) => [f.username, f.balanceRelativeToAverage])).toEqual([
      ['alice', 0],
      ['bob', 0],
    ]);

    // Alice completes Clean kitchen (+20 pts -> active avg 10 -> Alice +10, Bob -10)
    const completed = await alice.mutation(api.chores.completeChore, { choreId });
    expect(completed.pointsAwarded).toBe(20);

    const afterComplete = await bob.query(api.chores.getOverview, { flatId });
    expect(afterComplete.recentLogs).toHaveLength(1);
    expect(afterComplete.recentLogs[0]).toMatchObject({
      choreTitle: 'Clean kitchen',
      completedByUsername: 'alice',
      pointsAwarded: 20,
    });
    expect(afterComplete.fairness.map((f) => [f.username, f.balanceRelativeToAverage])).toEqual([
      ['alice', 10],
      ['bob', -10],
    ]);

    // Non-admin Bob cannot undo Alice's completion
    await expect(
      bob.mutation(api.chores.undoChoreLog, { logId: completed.logId }),
    ).rejects.toThrow();

    // Alice can undo her own completion, resetting fairness back to 0 / 0
    await alice.mutation(api.chores.undoChoreLog, { logId: completed.logId });
    const afterUndo = await alice.query(api.chores.getOverview, { flatId });
    expect(afterUndo.recentLogs).toHaveLength(0);
    expect(afterUndo.chores[0]?.lastCompletedAt).toBeUndefined();
    expect(afterUndo.fairness.map((f) => [f.username, f.balanceRelativeToAverage])).toEqual([
      ['alice', 0],
      ['bob', 0],
    ]);
  });

  it('excludes away members from fairness drift and supports editing/deleting chores', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, { name: 'WG Away' });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const bobMe = await bob.query(api.users.me, {});
    if (!bobMe) throw new Error('Expected bob user');

    await bob.mutation(api.flats.setAwayMode, { flatId, isAway: true });

    const { choreId } = await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Take out trash',
      points: 10,
      intervalDays: 3,
      assignedTo: bobMe.id,
    });

    await alice.mutation(api.chores.completeChore, { choreId });

    const overview = await alice.query(api.chores.getOverview, { flatId });
    const aliceFairness = overview.fairness.find((f) => f.username === 'alice');
    const bobFairness = overview.fairness.find((f) => f.username === 'bob');
    expect(aliceFairness?.balanceRelativeToAverage).toBe(0);
    expect(bobFairness?.isAway).toBe(true);
    expect(bobFairness?.balanceRelativeToAverage).toBe(0);

    // Returning from Away Mode re-baselines Bob to active average (0 balance) without shifting Alice
    await bob.mutation(api.flats.setAwayMode, { flatId, isAway: false });
    const afterReturn = await alice.query(api.chores.getOverview, { flatId });
    expect(afterReturn.fairness.map((f) => [f.username, f.balanceRelativeToAverage])).toEqual([
      ['alice', 0],
      ['bob', 0],
    ]);

    await alice.mutation(api.chores.updateChore, {
      choreId,
      title: 'Take out recycling',
      points: 15,
      intervalDays: 5,
    });
    const updated = await alice.query(api.chores.getOverview, { flatId });
    expect(updated.chores[0]).toMatchObject({
      title: 'Take out recycling',
      points: 15,
      intervalDays: 5,
    });
    expect(updated.chores[0]?.assignedTo).toBeUndefined();

    // Deleting the chore preserves historical points in choreLogs
    await alice.mutation(api.chores.removeChore, { choreId });
    const afterDelete = await alice.query(api.chores.getOverview, { flatId });
    expect(afterDelete.chores).toHaveLength(0);
    expect(afterDelete.recentLogs).toHaveLength(1);
    expect(afterDelete.recentLogs[0]?.choreTitle).toBe('Archived chore');
  });

  it('enforces flat membership guards on all chore queries and mutations', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const outsider = await signUpAs(t, 'outsider');

    const { flatId } = await alice.mutation(api.flats.createFlat, { name: 'Flat Secure' });
    const { choreId } = await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Vacuum',
      points: 15,
      intervalDays: 7,
    });
    const { logId } = await alice.mutation(api.chores.completeChore, { choreId });
    const outsiderMe = await outsider.query(api.users.me, {});
    if (!outsiderMe) throw new Error('Expected outsider');

    await expect(outsider.query(api.chores.getOverview, { flatId })).rejects.toThrow();
    await expect(
      outsider.mutation(api.chores.createChore, {
        flatId,
        title: 'Hack',
        points: 10,
        intervalDays: 1,
      }),
    ).rejects.toThrow();
    await expect(
      outsider.mutation(api.chores.updateChore, {
        choreId,
        title: 'Hack',
        points: 10,
        intervalDays: 1,
      }),
    ).rejects.toThrow();
    await expect(outsider.mutation(api.chores.completeChore, { choreId })).rejects.toThrow();
    await expect(outsider.mutation(api.chores.removeChore, { choreId })).rejects.toThrow();
    await expect(outsider.mutation(api.chores.undoChoreLog, { logId })).rejects.toThrow();

    // Even Alice cannot assign a chore to an outsider
    await expect(
      alice.mutation(api.chores.createChore, {
        flatId,
        title: 'Bad Assign',
        points: 10,
        intervalDays: 7,
        assignedTo: outsiderMe.id,
      }),
    ).rejects.toThrow();
  });
});
