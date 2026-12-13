import { registerPassword } from '@convex-dev/auth/components/password/test';
import { registerUsername } from '@convex-dev/auth/components/username/test';
import { registerCore, sessionIdentity } from '@convex-dev/auth/test';
import { convexTest } from 'convex-test';

import { api } from './_generated/api';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');

export function createTestConvex() {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  if (proc?.env) {
    proc.env.CONVEX_CLOUD_URL ??= 'https://test.convex.cloud';
  }
  const t = convexTest(schema, modules);
  registerCore(t);
  registerPassword(t);
  registerUsername(t);
  return t;
}

export async function signUpAs(
  t: ReturnType<typeof createTestConvex>,
  username: string,
  password = 'correct-horse-battery-99',
) {
  const result = await t.mutation(api.auth.signUpWithUsernamePassword, {
    username,
    password,
  });
  if (result.status !== 'complete') {
    throw new Error(`Expected signUpWithUsernamePassword to complete: ${JSON.stringify(result)}`);
  }
  return t.withIdentity(sessionIdentity(result.tokens));
}
