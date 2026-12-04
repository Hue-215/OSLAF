// integration が登録する認証のミドルウェア（docs/auth.md#サーバーの構成）。サーバー保存の構成のみで登録する
import { createAuthMiddleware } from './auth-middleware.ts';
import { resolveRequestAuth } from './auth-runtime.ts';

export const onRequest = createAuthMiddleware(resolveRequestAuth);
