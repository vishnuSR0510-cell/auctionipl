// Test runner config for the multiplayer game. Separate from vite.config.ts so the existing
// analysis-site build is untouched; no React or Tailwind plugins are needed for rule tests.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['shared/**/*.test.ts'],
    environment: 'node',
  },
});
