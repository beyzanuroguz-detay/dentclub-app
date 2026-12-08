import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Göreli yollar: derleme hem sunucuda hem önizleme linkinde çalışır.
  base: './',
  resolve: {
    // Ortak paket TypeScript kaynağından okunur; derlenmiş CommonJS çıktısı
    // Vite geliştirme sunucusunda "does not provide an export named" hatası veriyordu.
    alias: { '@dentclub/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)) },
  },
  server: {
    port: 3000,
    proxy: { '/api': 'http://localhost:4000' },
  },
});
