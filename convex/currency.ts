import { ConvexError, v } from 'convex/values';

import { internal } from './_generated/api';
import { action, internalMutation, internalQuery } from './_generated/server';

const SUPPORTED_CURRENCIES = ['EUR', 'CHF', 'USD', 'GBP', 'PLN', 'CZK', 'DKK', 'SEK', 'NOK', 'JPY'];

export const getCachedRates = internalQuery({
  args: {
    baseCurrency: v.string(),
    dateKey: v.string(),
  },
  returns: v.union(
    v.null(),
    v.object({
      rates: v.record(v.string(), v.number()),
      dateKey: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query('exchangeRates')
      .withIndex('by_base_and_date', (q) =>
        q.eq('baseCurrency', args.baseCurrency).eq('dateKey', args.dateKey),
      )
      .unique();
    if (!doc) {
      return null;
    }
    return {
      rates: doc.rates,
      dateKey: doc.dateKey,
    };
  },
});

export const saveCachedRates = internalMutation({
  args: {
    baseCurrency: v.string(),
    dateKey: v.string(),
    rates: v.record(v.string(), v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('exchangeRates')
      .withIndex('by_base_and_date', (q) =>
        q.eq('baseCurrency', args.baseCurrency).eq('dateKey', args.dateKey),
      )
      .unique();
    if (existing) {
      await ctx.db.patch('exchangeRates', existing._id, {
        rates: args.rates,
        fetchedAt: Date.now(),
      });
    } else {
      await ctx.db.insert('exchangeRates', {
        baseCurrency: args.baseCurrency,
        dateKey: args.dateKey,
        rates: args.rates,
        fetchedAt: Date.now(),
      });
    }
    return null;
  },
});

export const getExchangeRate = action({
  args: {
    fromCurrency: v.string(),
    toCurrency: v.string(),
  },
  returns: v.object({
    rate: v.number(),
    dateKey: v.string(),
  }),
  handler: async (ctx, args): Promise<{ rate: number; dateKey: string }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) {
      throw new ConvexError({ code: 'UNAUTHORIZED', message: 'Sign in required.' });
    }

    const from = args.fromCurrency.trim().toUpperCase();
    const to = args.toCurrency.trim().toUpperCase();
    const todayKey = new Date().toISOString().slice(0, 10);

    if (from === to) {
      return { rate: 1, dateKey: todayKey };
    }

    if (!SUPPORTED_CURRENCIES.includes(from) || !SUPPORTED_CURRENCIES.includes(to)) {
      throw new ConvexError({
        code: 'INVALID_INPUT',
        message: `Unsupported currency pair ${from} -> ${to}.`,
      });
    }

    const cached: { rates: Record<string, number>; dateKey: string } | null = await ctx.runQuery(
      internal.currency.getCachedRates,
      {
        baseCurrency: from,
        dateKey: todayKey,
      },
    );
    if (cached && typeof cached.rates[to] === 'number') {
      return { rate: cached.rates[to], dateKey: cached.dateKey };
    }

    const response = await fetch(`https://api.frankfurter.dev/v2/rates?base=${from}`);
    if (!response.ok) {
      throw new ConvexError({
        code: 'UPSTREAM_ERROR',
        message: 'Could not fetch live exchange rates right now.',
      });
    }

    const entries = (await response.json()) as {
      date?: string;
      base?: string;
      quote?: string;
      rate?: number;
    }[];
    if (!Array.isArray(entries) || entries.length === 0) {
      throw new ConvexError({
        code: 'UPSTREAM_ERROR',
        message: `No exchange rates returned for ${from}.`,
      });
    }

    const rates: Record<string, number> = {};
    let observedDate = todayKey;
    for (const entry of entries) {
      if (
        typeof entry.quote === 'string' &&
        typeof entry.rate === 'number' &&
        Number.isFinite(entry.rate) &&
        entry.rate > 0
      ) {
        rates[entry.quote.toUpperCase()] = entry.rate;
        if (typeof entry.date === 'string' && entry.date.length > 0) {
          observedDate = entry.date;
        }
      }
    }

    const rate = rates[to];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
      throw new ConvexError({
        code: 'UPSTREAM_ERROR',
        message: `No exchange rate available for ${from} -> ${to}.`,
      });
    }

    await ctx.runMutation(internal.currency.saveCachedRates, {
      baseCurrency: from,
      dateKey: todayKey,
      rates,
    });

    return { rate, dateKey: observedDate };
  },
});
