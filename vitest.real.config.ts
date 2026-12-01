import { defineConfig } from 'vitest/config';

/** Tests mit Netzwerkzugriff (`npm run test:real`); laufen nicht in `npm test`. */
export default defineConfig({
  test: {
    include: ['tests/real/**/*.real.ts'],
    testTimeout: 180_000,
    hookTimeout: 60_000,
  },
});
