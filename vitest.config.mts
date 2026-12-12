import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'domain',
          environment: 'node',
          include: ['src/domain/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'convex',
          environment: 'edge-runtime',
          include: ['convex/**/*.test.ts', 'tests/**/*.test.ts'],
          server: {
            deps: {
              inline: ['convex-test'],
            },
          },
        },
      },
    ],
  },
});
