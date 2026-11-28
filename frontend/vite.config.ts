import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: __dirname,
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-icons': ['lucide-react'],
        },
      },
    },
  },
  server: {
    host: 'localhost',
    port: 3000,
    // Fail loudly instead of silently moving to 3001. A stale static server on
    // 3000 would otherwise keep the browser on the production build while the
    // Vite dev server (and its HMR socket) lived on another port.
    strictPort: true,
    // HMR is Vite's default; this makes the requirement explicit and prevents
    // a future edit from silently disabling it.
    hmr: true,
    proxy: {
      '/api': {
        target: 'http://localhost:5050',
        changeOrigin: true,
      },
    },
    watch: {
      // Watch every source file under frontend/, but never rebuild/reload
      // because of generated production output or test builds.
      ignored: ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/dist-test/**'],
    },
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
