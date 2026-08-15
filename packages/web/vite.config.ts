import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 4040,
    // The dashboard talks to the API cross-origin in production (nginx proxies
    // /api), so the dev server mirrors that shape rather than inventing a
    // different one that would hide CORS problems until deploy.
    proxy: {
      '/api': { target: process.env.VITE_API_URL ?? 'http://localhost:3000', changeOrigin: true },
      // Recorder snippet routes are served at the API root (see snippet.controller.ts),
      // mirroring the nginx config used in production.
      '^/(network-)?recorder\\.js(\\.map)?$': {
        target: process.env.VITE_API_URL ?? 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: { outDir: 'dist', sourcemap: true },
});
