// Workers で virtual:oslaf/db が解決するモジュール（src/index.ts）。cloudflare:workers の env のD1を使う
import { env } from 'cloudflare:workers';
import { openD1Database } from './d1.ts';

export const getDatabase = openD1Database(env);
