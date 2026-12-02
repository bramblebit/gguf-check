import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:4173/gguf-check/' },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort --bypass-lock',
    url: 'http://localhost:4173/gguf-check/',
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
