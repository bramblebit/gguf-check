/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';

/** Content-Security-Policy nur im Build einfügen (der Dev-Server braucht WebSockets für HMR). */
export const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'";

function cspPlugin(): Plugin {
  return {
    name: 'gguf-check-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) =>
        html.replace(
          '<head>',
          `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
        ),
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  // Veröffentlichung unter https://bramblebit.github.io/gguf-check/ (ADR 0016); Dev-Server läuft unter /.
  base: command === 'build' || isPreview ? '/gguf-check/' : '/',
  plugins: [cspPlugin()],
  build: {
    target: 'es2022',
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
  },
  worker: {
    format: 'es',
    rollupOptions: {
      output: {
        // Referenzsammlung als eigener, lazy geladener Chunk (ADR 0009).
        manualChunks: (id: string) =>
          id.includes('/src/reference/') ? 'reference' : undefined,
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30000 },
}));
