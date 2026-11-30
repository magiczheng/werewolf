import { defineConfig } from 'vite';
import uni from '@dcloudio/vite-plugin-uni';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [uni()],
  server: { fs: { allow: [process.cwd(), resolve(process.cwd(), '../public/js')] } },
});
