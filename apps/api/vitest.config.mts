import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC, NestJS'in ihtiyaç duyduğu decorator metadata'sını üretir.
export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    fileParallelism: false,
    setupFiles: ['test/setup.ts'],
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
