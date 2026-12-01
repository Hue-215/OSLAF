// Better Auth のエンドポイント（/api/auth/*。docs/auth.md#サーバーの構成）。認証なしのモードでは404とする

import { getDatabase } from 'virtual:oslaf/db';
import type { APIRoute } from 'astro';
import { createAuth } from '../auth.ts';
import { loadAuthConfig } from '../auth-runtime.ts';

export const prerender = false;

export const ALL: APIRoute = async ({ request }) => {
  try {
    const config = loadAuthConfig();
    if (!config.enabled) return new Response(null, { status: 404 });
    return await createAuth(await getDatabase(), config).handler(request);
  } catch (error) {
    // Astro はエンドポイントの例外を404として返すため、設定の誤りやDBの誤りを500として返す（docs/auth.md#設定）
    console.error('[oslaf] Failed to handle the authentication request', error);
    return new Response(null, { status: 500 });
  }
};
