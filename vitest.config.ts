import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

export default defineConfig({
  plugins: [WxtVitest()],
  test: {
    environment: 'jsdom',
    // Live tests read the key from .env.local (git-ignored); it is never bundled into the extension.
    env: loadEnv('test', process.cwd(), 'AI_GATEWAY_'),
  },
});
