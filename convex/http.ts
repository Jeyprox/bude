import { httpRouter } from 'convex/server';

import { internal } from './_generated/api';
import { httpAction } from './_generated/server';

const http = httpRouter();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  });
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') ?? request.headers.get('Authorization');
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

http.route({
  path: '/api/v1/health',
  method: 'GET',
  handler: httpAction(async () => {
    return jsonResponse({ ok: true, service: 'shared' });
  }),
});

http.route({
  path: '/api/v1/shopping',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const token = extractBearerToken(request);
    if (!token) {
      return jsonResponse(
        { ok: false, error: 'Missing Authorization: Bearer <token> header.' },
        401,
      );
    }

    let payload: {
      text?: string;
      name?: string;
      quantity?: string;
      store?: string;
      category?: string;
    };
    try {
      payload = (await request.json()) as typeof payload;
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON body.' }, 400);
    }

    const name = (payload.name ?? payload.text ?? '').trim();
    const result = await ctx.runMutation(internal.webhooks.addShoppingFromWebhook, {
      webhookToken: token,
      name,
      quantity: payload.quantity,
      store: payload.store,
      category: payload.category,
    });

    if (!result.ok) {
      return jsonResponse({ ok: false, error: result.error }, result.status);
    }
    return jsonResponse(result, 200);
  }),
});

http.route({
  path: '/api/v1/chores/complete',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const token = extractBearerToken(request);
    if (!token) {
      return jsonResponse(
        { ok: false, error: 'Missing Authorization: Bearer <token> header.' },
        401,
      );
    }

    let payload: { title?: string };
    try {
      payload = (await request.json()) as typeof payload;
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON body.' }, 400);
    }

    const result = await ctx.runMutation(internal.webhooks.completeChoreFromWebhook, {
      webhookToken: token,
      title: payload.title ?? '',
    });

    if (!result.ok) {
      return jsonResponse({ ok: false, error: result.error }, result.status);
    }
    return jsonResponse(result, 200);
  }),
});

export default http;
