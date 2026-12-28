import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveApiConnectOrigin(): string {
  const raw = String(process.env.VITE_API_URL || '').trim();
  if (!raw) {
    return 'http://localhost:* http://127.0.0.1:* https:';
  }
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return parsed.origin;
  } catch {
    return 'https:';
  }
}

/** Inject a strict script-src 'self' Content Security Policy into built index.html. */
function buildTimeCspPlugin(): Plugin {
  return {
    name: 'ksrce-build-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const apiOrigin = resolveApiConnectOrigin();
      const csp = [
        "default-src 'self'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https:",
        `connect-src 'self' blob: ${apiOrigin} https://fonts.googleapis.com https://fonts.gstatic.com`,
        "frame-src 'self' blob:",
        "worker-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ');
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`
      );
    },
  };
}

export default defineConfig({
  root: __dirname,
  plugins: [react(), buildTimeCspPlugin()],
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
