import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [tailwindcss()],
  build: {
    target: 'es2020',
  },
  // `npm run dev`: send the panel's public API to a panel running locally on :8080,
  // like Caddy does in production, so /account and the live plans work.
  server: {
    proxy: { '/api/app': 'http://127.0.0.1:8080' },
  },
});
