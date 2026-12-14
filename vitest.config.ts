// Test runner config for the multiplayer game. Separate from vite.config.ts so the existing
// analysis-site build is untouched; no React or Tailwind plugins are needed for these tests.
//
// - shared/**  and worker/*.test.ts: fast unit tests in Node.
// - worker/test/**: end-to-end tests that start the real Worker + Durable Object in Cloudflare's
//   local runtime (workerd, via Wrangler). No Cloudflare account or network access to Cloudflare is used.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['shared/**/*.test.ts', 'worker/**/*.test.ts', 'tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
