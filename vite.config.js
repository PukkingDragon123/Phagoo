import { defineConfig } from 'vite';
export default defineConfig({ base: './', server: { host: true }, build: { chunkSizeWarningLimit: 4000, assetsInlineLimit: 0 } });
