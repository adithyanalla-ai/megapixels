import { defineConfig } from 'vitest/config';

// Static single-page build. `VITE_BASE` lets the game live under a sub-path (e.g. /games/mega-pixels/)
// when it is later registered inside TimepassGames; the default '/' suits Vercel / GitHub Pages roots.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: { manualChunks: { phaser: ['phaser'] } },
    },
  },
  server: { host: '127.0.0.1', port: 5173 },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
