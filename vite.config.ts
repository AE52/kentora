import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [preact()],
  base: '/',
  build: {
    // Oyun tek bir paket halinde yüklenir (Pixi + simülasyon); uyarı eşiği buna göre.
    chunkSizeWarningLimit: 1200,
  },
});
