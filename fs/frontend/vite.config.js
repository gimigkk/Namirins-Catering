import { prepareImages } from './prepare-images.mjs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const proxyTarget = process.env.VITE_API_PROXY_TARGET || 'https://namirims.raftfeed.dev';

await prepareImages();

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: proxyTarget,
        changeOrigin: true,
        secure: true,
        cookieDomainRewrite: '',
      },
    },
  },
});
