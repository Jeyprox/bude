import { convexTest } from 'convex-test';

import schema from './schema';

declare global {
  interface ImportMeta {
    glob: (pattern: string) => Record<string, () => Promise<unknown>>;
  }
}

const modules = import.meta.glob('./**/*.ts');

export function createTestConvex() {
  return convexTest(schema, modules);
}
