import { defineConfig } from 'vite';

// Vite serves the frontend; /api/* is proxied to the tiny Express server.
export default defineConfig({
  server: {
    port: 5173,
    open: false,
    proxy: {
      '/api': { target: 'http://localhost:8787', changeOrigin: true },
    },
  },
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
  build: { target: 'es2022' },
});
