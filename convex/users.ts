import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';

import { components } from './_generated/api';
import { internalMutation, mutation, query } from './_generated/server';
import { requireAuthUserId } from './model/auth';

const AVATAR_PALETTE = [
  '#2563EB',
  '#059669',
  '#D97706',
  '#DC2626',
  '#7C3AED',
  '#DB2777',
  '#0891B2',
  '#4F46E5',
] as const;

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const PAYPAL_HANDLE_RE = /^[a-zA-Z0-9._-]{1,40}$/;
const IBAN_RE = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/;

function isValidIbanChecksum(compact: string): boolean {
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i += 1) {
    const code = rearranged.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      remainder = (remainder * 100 + (code - 55)) % 97;
    } else {
      return false;
    }
  }
  return remainder === 1;
}

function normalizeIban(raw: string): string | undefined {
  const compact = raw.replace(/[\s-]+/g, '').toUpperCase();
  if (compact.length === 0) {
    return undefined;
  }
  if (!IBAN_RE.test(compact) || !isValidIbanChecksum(compact)) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'Enter a valid IBAN (check for typos in the digits).',
    });
  }
  return compact;
}

function normalizePaypalHandle(raw: string): string | undefined {
  const trimmed = raw
    .trim()
    .replace(/^https?:\/\/(?:www\.)?paypal\.me\//i, '')
    .replace(/^@+/, '')
    .replace(/\/.*$/, '')
    .trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (!PAYPAL_HANDLE_RE.test(trimmed)) {
    throw new ConvexError({
      code: 'INVALID_INPUT',
      message: 'PayPal.me handle can only contain letters, numbers, dots, hyphens, or underscores.',
    });
  }
  return trimmed;
}

export const createUser = internalMutation({
  args: {
    method: v.union(
      v.object({
        name: v.literal('usernamePassword'),
        profile: v.object({}),
      }),
    ),
  },
  returns: v.id('users'),
  handler: async (ctx) => {
    const color = AVATAR_PALETTE[Math.floor(Math.random() * AVATAR_PALETTE.length)] ?? '#2563EB';
    return await ctx.db.insert('users', {
      avatarColor: color,
      pushTokens: [],
      createdAt: Date.now(),
    });
  },
});

export const me = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      id: v.id('users'),
      username: v.string(),
      name: v.optional(v.string()),
      avatarColor: v.string(),
      paypalHandle: v.optional(v.string()),
      iban: v.optional(v.string()),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) {
      return null;
    }

    const user = await ctx.db.get('users', userId);
    if (user === null) {
      return null;
    }

    const username = await ctx.runQuery(components.authUsername.public.getUsername, { userId });
    if (username === null) {
      throw new Error(`User ${userId} unexpectedly has no username`);
    }

    return {
      id: user._id,
      username,
      name: user.name,
      avatarColor: user.avatarColor,
      paypalHandle: user.paypalHandle,
      iban: user.iban,
      createdAt: user.createdAt,
    };
  },
});

export const updateProfile = mutation({
  args: {
    name: v.optional(v.string()),
    avatarColor: v.optional(v.string()),
    paypalHandle: v.optional(v.string()),
    iban: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireAuthUserId(ctx);
    const patch: { name?: string; avatarColor?: string; paypalHandle?: string; iban?: string } = {};

    if (args.name !== undefined) {
      const trimmed = args.name.trim();
      if (trimmed.length > 60) {
        throw new ConvexError({
          code: 'INVALID_INPUT',
          message: 'Display name must be 60 characters or fewer.',
        });
      }
      patch.name = trimmed.length > 0 ? trimmed : undefined;
    }

    if (args.avatarColor !== undefined) {
      if (!HEX_COLOR_RE.test(args.avatarColor)) {
        throw new ConvexError({
          code: 'INVALID_INPUT',
          message: 'Avatar color must be a valid hex color.',
        });
      }
      patch.avatarColor = args.avatarColor;
    }

    if (args.paypalHandle !== undefined) {
      patch.paypalHandle = normalizePaypalHandle(args.paypalHandle);
    }

    if (args.iban !== undefined) {
      patch.iban = normalizeIban(args.iban);
    }

    await ctx.db.patch('users', userId, patch);
    return null;
  },
});
