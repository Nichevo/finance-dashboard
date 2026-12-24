import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Tauri serves the built files; the dev server keeps one fixed port for `tauri dev`.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // The graph comes from the finance app, which has a React of its own when it is installed as well.
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { port: 5183, strictPort: true },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
  test: { environment: 'node' },
});
