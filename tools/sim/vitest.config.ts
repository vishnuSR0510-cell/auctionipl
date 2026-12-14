// Development-only 10-participant harness. Not part of `npm test`; run with `npm run sim:ten`.
// Talks to an already running local Worker (`npm run dev:worker`) through its public API only.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tools/sim/**/*.sim.ts'],
    environment: 'node',
    testTimeout: 3_600_000,
    hookTimeout: 60_000,
  },
});
