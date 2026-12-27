import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

/** Where this build of the app connects. Fixed at build time, so it cannot be redirected later. */
function address(variable: string, local: string): URL {
  const url = new URL(process.env[variable] ?? local);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (!['https:', 'wss:'].includes(url.protocol) && !loopback) {
    throw new Error(`${variable} must use https or wss unless it is a loopback address`);
  }
  return url;
}

export default defineConfig({
  main: {
    define: {
      __ECLIPSE_API_URL__: JSON.stringify(
        address('ECLIPSE_API_URL', 'http://127.0.0.1:4000').origin,
      ),
      __ECLIPSE_STORAGE_URL__: JSON.stringify(
        address('ECLIPSE_STORAGE_URL', 'http://127.0.0.1:8333/eclipse').href.replace(/\/*$/, '/'),
      ),
      __ECLIPSE_MEDIA_URL__: JSON.stringify(
        address('ECLIPSE_MEDIA_URL', 'ws://127.0.0.1:7880').href.replace(/\/+$/, ''),
      ),
      __ECLIPSE_UPDATE_URL__: JSON.stringify(
        process.env['ECLIPSE_UPDATE_URL'] ? address('ECLIPSE_UPDATE_URL', '').href : null,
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
