import { defineConfig } from 'astro/config';
import oslaf from 'oslaf';

export default defineConfig({
  // 進捗をブラウザに保存し、静的なファイルのみで動かす（アダプターと src/actions/index.ts は置かない）
  integrations: [oslaf({ progress: 'browser' })],
});
