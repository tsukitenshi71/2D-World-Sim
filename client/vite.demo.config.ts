// Single-file build of the in-browser demo (no host needed): npm run build:demo
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  plugins: [react()],
  build: { minify: process.env.NOMINIFY ? false : 'esbuild',
    outDir: 'dist-demo', emptyOutDir: true, target: 'es2022', cssCodeSplit: false, assetsInlineLimit: 1e9, chunkSizeWarningLimit: 4000,
    rollupOptions: {
      input: fileURLToPath(new URL('demo.html', import.meta.url)),
      output: { inlineDynamicImports: true },
      onwarn(w, warn) {
        if (w.message.includes('annotation that Rollup cannot interpret')) return;
        warn(w);
      },
    },
  },
});
