import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import oslaf from 'oslaf';

export default defineConfig({
  // 教材の画像は静的生成のページでのみ使うため、実行時の画像変換（Cloudflare Images）を使わない
  adapter: cloudflare({ imageService: 'compile' }),
  // セッションを使わないため、KVのバインディングを作らない
  session: false,
  integrations: [oslaf({ progress: 'server' })],
});
