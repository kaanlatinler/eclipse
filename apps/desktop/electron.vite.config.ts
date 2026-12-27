import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

/** Where this build of the app connects. Fixed at build time, so it cannot be redirected later. */
function origin(variable: string, local: string): string {
  const url = new URL(process.env[variable] ?? local);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !loopback) {
    throw new Error(`${variable} must use https unless it is a loopback address`);
  }
  return url.origin;
}

export default defineConfig({
  main: {
    define: {
      __ECLIPSE_API_URL__: JSON.stringify(origin('ECLIPSE_API_URL', 'http://127.0.0.1:4000')),
      __ECLIPSE_STORAGE_URL__: JSON.stringify(
        origin('ECLIPSE_STORAGE_URL', 'http://127.0.0.1:8333'),
      ),
    },
    build: { externalizeDeps: false },
  },
  preload: {
    build: {
      externalizeDeps: false,
      // A sandboxed preload script has to be one CommonJS file.
      rolldownOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: { plugins: [react(), tailwindcss()], server: { port: 5173, strictPort: true } },
});
