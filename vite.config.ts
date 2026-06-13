import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The web app lives in src/web and builds to dist/web (served statically by the
// Node server in production). In dev, Vite proxies /api to the server started by
// `tsx watch src/cli.ts --dev --port 7878`.
export default defineConfig({
  root: 'src/web',
  plugins: [react()],
  build: {
    outDir: '../../dist/web',
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:7878',
    },
  },
});
