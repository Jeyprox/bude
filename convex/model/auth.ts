import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError } from 'convex/values';

import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';

type DbCtx = QueryCtx | MutationCtx;

export async function requireAuthUserId(ctx: DbCtx): Promise<Id<'users'>> {
  const userId = await getAuthUserId(ctx);
  if (userId === null) {
    throw new ConvexError({
      code: 'UNAUTHENTICATED',
      message: 'You must be signed in to perform this action.',
    });
  }
  return userId;
}

export async function requireFlatMembership(
  ctx: DbCtx,
  flatId: Id<'flats'>,
): Promise<{ userId: Id<'users'>; membership: Doc<'memberships'> }> {
  const userId = await requireAuthUserId(ctx);
  const membership = await ctx.db
    .query('memberships')
    .withIndex('by_flat_and_user', (q) => q.eq('flatId', flatId).eq('userId', userId))
    .unique();

  if (membership === null) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'You are not a member of this flat.',
    });
  }

  return { userId, membership };
}

export async function requireFlatAdmin(
  ctx: DbCtx,
  flatId: Id<'flats'>,
): Promise<{ userId: Id<'users'>; membership: Doc<'memberships'> }> {
  const result = await requireFlatMembership(ctx, flatId);
  if (result.membership.role !== 'admin') {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Only flat admins can perform this action.',
    });
  }
  return result;
}
