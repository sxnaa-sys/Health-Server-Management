import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const serverDirectory = fileURLToPath(new URL('../server/', import.meta.url));

export default defineConfig(({ command, mode }) => {
  // Loading the server environment can override Vite's build mode.
  const { PORT = '5000' } =
    command === 'serve' && mode === 'development'
      ? loadEnv(mode, serverDirectory, 'PORT')
      : {};
  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target: `http://127.0.0.1:${PORT}` } },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/app/test-setup.js'],
      // Limit contention while preview suites compile their lazy route modules.
      maxWorkers: 2,
    },
  };
});
