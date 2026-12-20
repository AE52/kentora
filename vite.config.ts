import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [preact()],
  // GitHub Pages alt yolda yayınlar (/kentora/); yerelde ve diğer barındırmalarda kök.
  base: process.env.BASE_PATH ?? '/',
  build: {
    // Oyun tek bir paket halinde yüklenir (Pixi + simülasyon); uyarı eşiği buna göre.
    chunkSizeWarningLimit: 1200,
  },
});
