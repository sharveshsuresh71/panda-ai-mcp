import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development, /mcp and /health are forwarded to the local API server (npm start).
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/mcp': 'http://localhost:8787',
      '/health': 'http://localhost:8787',
    },
  },
});
