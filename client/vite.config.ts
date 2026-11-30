import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  plugins: [react()],
  build: {
    outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500, target: 'es2022',
    rollupOptions: {
      onwarn(w, warn) {
        if (w.message.includes('annotation that Rollup cannot interpret')) return; // harmless notes from zod
        warn(w);
      },
      output: { manualChunks: { pixi: ['pixi.js'], react: ['react', 'react-dom'] } },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:4170',
      '/ws': { target: 'ws://127.0.0.1:4170', ws: true },
    },
    fs: { allow: ['..'] },
  },
});
