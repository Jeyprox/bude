import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

function convexWasmPlugin() {
  return {
    name: 'convex-wasm-module',
    enforce: 'pre' as const,
    load(id: string) {
      if (!id.endsWith('.wasm')) {
        return null;
      }
      const bytes = readFileSync(id);
      const base64 = bytes.toString('base64');
      return `const bytes = Uint8Array.from(atob(${JSON.stringify(base64)}), (c) => c.charCodeAt(0));
export default new WebAssembly.Module(bytes);`;
    },
  };
}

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
        plugins: [convexWasmPlugin()],
        test: {
          name: 'convex',
          environment: 'edge-runtime',
          include: ['convex/**/*.test.ts', 'tests/**/*.test.ts'],
          server: {
            deps: {
              inline: [
                'convex-test',
                '@convex-dev/auth',
                '@convex-dev/rate-limiter',
                'password-hash-wasm',
              ],
            },
          },
        },
      },
    ],
  },
});
