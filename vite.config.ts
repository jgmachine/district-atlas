import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

// Everything about the district (its data, map files, logos and name) lives in the
// district pack at ./district. The platform's own code names no district.
const districtDir = fileURLToPath(new URL('./district', import.meta.url));
const district = JSON.parse(readFileSync(`${districtDir}/district.json`, 'utf-8')) as {
  name: string;
};
const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// `base: './'` keeps the production build relocatable: it can be served from any
// sub-path or static host without rebuilding (see docs/decisions/0008-hosting.md).
export default defineConfig({
  base: './',
  publicDir: `${districtDir}/public`,
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'district-title',
      transformIndexHtml: (html) => html.replace('%DISTRICT_NAME%', escapeHtml(district.name)),
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@district': districtDir,
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    // MapLibre GL JS alone is about 1 MB minified; it is the bulk of the main chunk.
    chunkSizeWarningLimit: 1700,
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  test: {
    environment: 'node',
    // Tests that assert a district's own data live in its pack, under district/tests.
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'district/tests/unit/**/*.test.ts'],
  },
});
