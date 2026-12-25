import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const apiURL = env.VITE_API_URL || 'http://127.0.0.1:8787';
  const socialURL = env.VITE_SOCIAL_URL || 'http://127.0.0.1:3457';
  const android = mode === 'android';
  for (const value of [apiURL, socialURL]) {
    const url = new URL(value);
    if (url.username || url.password) throw Error('Public service URLs must not contain credentials.');
  }
  return {
  envPrefix: [],
  define: {
    'import.meta.env.VITE_API_URL': JSON.stringify(android ? (env.VITE_API_URL || '') : apiURL),
    'import.meta.env.VITE_SOCIAL_URL': JSON.stringify(android ? (env.VITE_SOCIAL_URL || '') : socialURL),
  },
  plugins: [react(), ...(android ? [{
    name: 'android-youtube-player',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'android-player.js', source: readFileSync(new URL('./shared/iframeBridge.js', import.meta.url)) });
    },
  }] : [])],
  base: './',
  build: {
    target: 'esnext',
    sourcemap: false,
    minify: 'terser',
    terserOptions: { compress: { drop_console: true, drop_debugger: true }, mangle: true },
  },
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ['**/release/**', '**/build/**', '**/android/**', '**/test-results/**', '**/playwright-report/**'],
    },
  }
  };
})
