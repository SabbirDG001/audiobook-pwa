import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';
import { APP_NAME } from './src/name';

const icon = (file: string, size: number, purpose?: 'maskable') => ({ src: file, sizes: `${size}x${size}`, type: 'image/png', ...(purpose && { purpose }) });

export default defineConfig({
  base: '/audiobook-pwa/',
  plugins: [
    react(),
    { name: 'app-name', transformIndexHtml: html => html.replace('%APP_NAME%', APP_NAME) },
    VitePWA({
      // A new version waits until the app is closed, so an update never stops a book.
      registerType: 'prompt',
      injectRegister: 'script-defer',
      manifest: {
        name: APP_NAME, short_name: APP_NAME, description: 'Your own audiobooks from Google Drive, with or without internet.',
        start_url: '/audiobook-pwa/', scope: '/audiobook-pwa/', id: '/audiobook-pwa/', display: 'standalone', background_color: '#1a1220', theme_color: '#1a1220',
        icons: [icon('icon-192.png', 192), icon('icon-512.png', 512), icon('icon-maskable-512.png', 512, 'maskable')],
      },
      // The app itself only. Audio is saved by the page, and Drive answers are never cached here.
      workbox: { globPatterns: ['**/*.{js,css,html,woff2,png}'], navigateFallback: '/audiobook-pwa/index.html' },
    }),
  ],
  test: { include: ['src/**/*.test.ts'], setupFiles: ['src/test/setup.ts'], unstubGlobals: true },
});
