export interface SplitAllocation {
  userId: string;
  shareCents: number;
}

export interface SettlementTransfer {
  fromUserId: string;
  toUserId: string;
  amountCents: number;
}

/**
 * Splits an integer cent amount evenly across participants, distributing
 * remainder cents deterministically (1 cent each to the first N participants
 * in sorted userId order) so shares always sum exactly to `amountCents`.
 */
export function splitEqualCents(
  amountCents: number,
  participantIds: readonly string[],
): SplitAllocation[] {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new Error('amountCents must be a non-negative integer');
  }
  if (participantIds.length === 0) {
    throw new Error('participantIds must not be empty');
  }

  const sortedIds = [...participantIds].sort();
  const baseShare = Math.floor(amountCents / sortedIds.length);
  const remainder = amountCents % sortedIds.length;

  return sortedIds.map((userId, index) => ({
    userId,
    shareCents: baseShare + (index < remainder ? 1 : 0),
  }));
}

/**
 * Validates that custom shares are non-negative integers summing exactly to `amountCents`.
 */
export function validateCustomSplits(
  amountCents: number,
  splits: readonly SplitAllocation[],
): boolean {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    return false;
  }
  let sum = 0;
  for (const split of splits) {
    if (!Number.isInteger(split.shareCents) || split.shareCents < 0) {
      return false;
    }
    sum += split.shareCents;
  }
  return sum === amountCents;
}

/**
 * Greedy debt simplification over net balances (in integer cents).
 * Positive balance = owed money by the flat; negative = owes money to the flat.
 */
export function simplifyDebts(
  netBalancesCents: Readonly<Record<string, number>>,
): SettlementTransfer[] {
  const creditors: { userId: string; amount: number }[] = [];
  const debtors: { userId: string; amount: number }[] = [];

  for (const [userId, balance] of Object.entries(netBalancesCents)) {
    if (!Number.isInteger(balance)) {
      throw new Error(`Balance for ${userId} must be an integer number of cents`);
    }
    if (balance > 0) {
      creditors.push({ userId, amount: balance });
    } else if (balance < 0) {
      debtors.push({ userId, amount: -balance });
    }
  }

  creditors.sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));
  debtors.sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));

  const transfers: SettlementTransfer[] = [];
  let creditorIdx = 0;
  let debtorIdx = 0;

  while (creditorIdx < creditors.length && debtorIdx < debtors.length) {
    const creditor = creditors[creditorIdx];
    const debtor = debtors[debtorIdx];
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

    if (creditor.amount === 0) creditorIdx += 1;
    if (debtor.amount === 0) debtorIdx += 1;
  }

  return transfers;
}
