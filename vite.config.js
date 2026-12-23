import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { profileApi } from './profile-api.js';

export default defineConfig({
  plugins: [vue(), profileApi()],
  server: {
    host: '0.0.0.0', port: 8787, strictPort: true,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.douyin-session/**', '**/.zhikan-data/**'] },
  },
  preview: { host: '0.0.0.0', port: 8787, strictPort: true },
});
