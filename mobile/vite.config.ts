import { defineConfig } from 'vite';
import uni from '@dcloudio/vite-plugin-uni';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [uni()],
  // WeChat's device-preview and upload parser rejects ES2020 operators in bundled dependencies.
  build: { target: process.env.UNI_PLATFORM === 'mp-weixin' ? 'es2019' : undefined },
  server: { fs: { allow: [process.cwd(), resolve(process.cwd(), '../public/js'), resolve(process.cwd(), '../shared')] } },
});
