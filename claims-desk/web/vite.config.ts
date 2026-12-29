import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// WEB_PORT and API_PORT let the Playwright test run its own copy beside the dev app.
const webPort = Number(process.env.WEB_PORT ?? 5180);
const apiPort = Number(process.env.API_PORT ?? 4000);

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: webPort,
    strictPort: true,
    proxy: { '/api': `http://127.0.0.1:${apiPort}` },
  },
});
