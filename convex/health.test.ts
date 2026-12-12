import { describe, expect, it } from 'vitest';

import { api } from './_generated/api';
import { createTestConvex } from './test.setup';

describe('health.ping', () => {
  it('returns status ok', async () => {
    const t = createTestConvex();
    const result = await t.query(api.health.ping, {});
    expect(result).toEqual({ status: 'ok' });
  });
});
