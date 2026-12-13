import { describe, expect, it } from 'vitest';

import { api } from './_generated/api';
import { createTestConvex, signUpAs } from './test.setup';

describe('Phase 3: chores, tallies, smart rotation, fairness balance, and undo', () => {
  it('creates recurring chores, awards points on completion, computes fairness balance, and supports undo', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, { name: 'WG Clean' });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const { choreId } = await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Clean kitchen',
      points: 20,
      scheduleType: 'recurring',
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
    expect(afterComplete.chores[0]?.completionCount).toBe(1);
    expect(afterComplete.chores[0]?.tallies[0]).toMatchObject({
      username: 'alice',
      count: 1,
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
    expect(afterUndo.chores[0]?.completionCount).toBe(0);
    expect(afterUndo.fairness.map((f) => [f.username, f.balanceRelativeToAverage])).toEqual([
      ['alice', 0],
      ['bob', 0],
    ]);
  });

  it('supports anytime tally chores and one-off chores with archive + undo restore', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, {
      name: 'WG Tally',
    });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const { choreId: dishwasherId } = await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Empty dishwasher',
      points: 5,
      scheduleType: 'anytime',
    });

    const { choreId: freezerId } = await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Defrost freezer',
      points: 20,
      scheduleType: 'one_off',
    });

    // Log dishwasher twice by Alice and once by Bob
    await alice.mutation(api.chores.completeChore, { choreId: dishwasherId });
    await alice.mutation(api.chores.completeChore, { choreId: dishwasherId });
    await bob.mutation(api.chores.completeChore, { choreId: dishwasherId });

    // Complete one-off chore -> archived from active chores, points kept
    const freezerLog = await bob.mutation(api.chores.completeChore, { choreId: freezerId });

    const overview = await alice.query(api.chores.getOverview, { flatId });
    expect(overview.chores).toHaveLength(1);
    const dishwasher = overview.chores[0];
    expect(dishwasher).toMatchObject({
      title: 'Empty dishwasher',
      scheduleType: 'anytime',
      completionCount: 3,
    });
    expect(dishwasher?.nextDueAt).toBeUndefined();
    expect(dishwasher?.tallies.map((entry) => [entry.username, entry.count])).toEqual([
      ['alice', 2],
      ['bob', 1],
    ]);

    // Undo one-off chore restores it to active tasks
    await bob.mutation(api.chores.undoChoreLog, { logId: freezerLog.logId });
    const afterRestore = await alice.query(api.chores.getOverview, { flatId });
    expect(afterRestore.chores.map((c) => c.title)).toContain('Defrost freezer');
  });

  it('uses fairness-aware smart rotation without piling chores onto one roommate, and supports on-behalf credit', async () => {
    const t = createTestConvex();
    const alice = await signUpAs(t, 'alice');
    const bob = await signUpAs(t, 'bob');
    const clara = await signUpAs(t, 'clara');

    const { flatId, inviteCode } = await alice.mutation(api.flats.createFlat, {
      name: 'WG Smart Rotate',
    });
    await bob.mutation(api.flats.joinFlatByInviteCode, { inviteCode });
    await clara.mutation(api.flats.joinFlatByInviteCode, { inviteCode });

    const [aliceMe, bobMe, claraMe] = await Promise.all([
      alice.query(api.users.me, {}),
      bob.query(api.users.me, {}),
      clara.query(api.users.me, {}),
    ]);
    if (!aliceMe || !bobMe || !claraMe) {
      throw new Error('Expected users');
    }

    // Create 3 rotating chores -> Smart Rotation spreads them 1 per person instead of stacking on Alice
    const c1 = await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Kitchen',
      points: 15,
      scheduleType: 'recurring',
      intervalDays: 7,
      assignmentMode: 'rotating',
    });
    const c2 = await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Bathroom',
      points: 20,
      scheduleType: 'recurring',
      intervalDays: 7,
      assignmentMode: 'rotating',
    });
    const c3 = await alice.mutation(api.chores.createChore, {
      flatId,
      title: 'Vacuum',
      points: 15,
      scheduleType: 'recurring',
      intervalDays: 7,
      assignmentMode: 'rotating',
    });

    const initialAssignees = new Set([c1.assignedTo, c2.assignedTo, c3.assignedTo]);
    expect(initialAssignees.size).toBe(3);

    // Alice logs Bob's chore on Bob's behalf -> Bob gets the points and loggedBy = Alice
    const bobChoreId =
      c1.assignedTo === bobMe.id
        ? c1.choreId
        : c2.assignedTo === bobMe.id
          ? c2.choreId
          : c3.choreId;

    const onBehalf = await alice.mutation(api.chores.completeChore, {
      choreId: bobChoreId,
      creditedToUserId: bobMe.id,
    });
    expect(onBehalf.completedBy).toBe(bobMe.id);
    // Next assignee cannot be Bob (who just got credit)
    expect(onBehalf.nextAssignedTo).not.toBe(bobMe.id);

    const overview = await alice.query(api.chores.getOverview, { flatId });
    expect(overview.recentLogs[0]?.completedByUsername).toBe('bob');
    expect(overview.recentLogs[0]?.loggedByName).toBe('@alice');

    // Logger (Alice) can undo the on-behalf completion and restore Bob as assignee
    await alice.mutation(api.chores.undoChoreLog, { logId: onBehalf.logId });
    const afterUndo = await alice.query(api.chores.getOverview, { flatId });
    const restoredChore = afterUndo.chores.find((c) => c.id === bobChoreId);
    expect(restoredChore?.assignedTo).toBe(bobMe.id);
  });

  it('excludes away members, re-baselines in all-time view, supports admin reset and edit/delete', async () => {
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
      scheduleType: 'recurring',
      intervalDays: 3,
      assignmentMode: 'fixed',
      assignedTo: bobMe.id,
    });

    await alice.mutation(api.chores.completeChore, { choreId });

    const overview = await alice.query(api.chores.getOverview, { flatId, window: 'all' });
    const aliceFairness = overview.fairness.find((f) => f.username === 'alice');
    const bobFairness = overview.fairness.find((f) => f.username === 'bob');
    expect(aliceFairness?.balanceRelativeToAverage).toBe(0);
    expect(bobFairness?.isAway).toBe(true);
    expect(bobFairness?.balanceRelativeToAverage).toBe(0);

    // Returning from Away Mode re-baselines Bob to active average in all-time view
    await bob.mutation(api.flats.setAwayMode, { flatId, isAway: false });
    const afterReturn = await alice.query(api.chores.getOverview, { flatId, window: 'all' });
    expect(afterReturn.fairness.map((f) => [f.username, f.balanceRelativeToAverage])).toEqual([
      ['alice', 0],
      ['bob', 0],
    ]);

    // Non-admin Bob cannot reset fairness
    await expect(bob.mutation(api.chores.resetFairness, { flatId })).rejects.toThrow();

    // Admin Alice can reset fairness (zeroes scoreboard while preserving history logs)
    await alice.mutation(api.chores.resetFairness, { flatId });
    const afterReset = await alice.query(api.chores.getOverview, { flatId, window: '30d' });
    expect(afterReset.fairness.every((f) => f.earnedPoints === 0)).toBe(true);
    expect(afterReset.recentLogs).toHaveLength(1);

    await alice.mutation(api.chores.updateChore, {
      choreId,
      title: 'Take out recycling',
      points: 15,
      scheduleType: 'recurring',
      intervalDays: 5,
      assignmentMode: 'open',
    });
    const updated = await alice.query(api.chores.getOverview, { flatId });
    expect(updated.chores[0]).toMatchObject({
      title: 'Take out recycling',
      points: 15,
      intervalDays: 5,
      assignmentMode: 'open',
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
      scheduleType: 'recurring',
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
    await expect(outsider.mutation(api.chores.resetFairness, { flatId })).rejects.toThrow();

    // Even Alice cannot assign or credit a chore to an outsider
    await expect(
      alice.mutation(api.chores.createChore, {
        flatId,
        title: 'Bad Assign',
        points: 10,
        intervalDays: 7,
        assignmentMode: 'fixed',
        assignedTo: outsiderMe.id,
      }),
    ).rejects.toThrow();
    await expect(
      alice.mutation(api.chores.completeChore, {
        choreId,
        creditedToUserId: outsiderMe.id,
      }),
    ).rejects.toThrow();
  });
});
