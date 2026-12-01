import { defineConfig } from 'vite';
export default defineConfig({
  root: '.',
  publicDir: 'public',
  build: { outDir: 'dist', emptyOutDir: true, rollupOptions: { input: { main: 'index.html', widget: 'widget.html', dashboard: 'dashboard.html', studio: 'studio.html' } } },
  server: { port: 5173 },
});
