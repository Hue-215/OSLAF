// アダプターが @astrojs/cloudflare のときに virtual:oslaf/db が解決するモジュール（src/index.ts）。cloudflare:workers の env のD1を使う
import { env } from 'cloudflare:workers';
import { openD1Database } from './d1.ts';
import type { GetDatabase } from './schema.ts';

export const getDatabase: GetDatabase = openD1Database(env);
