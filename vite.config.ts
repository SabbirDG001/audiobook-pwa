import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/audiobook-pwa/',
  plugins: [react()],
  test: { include: ['src/**/*.test.ts'], setupFiles: ['src/test/setup.ts'], unstubGlobals: true },
});
