// integration が登録する認証のミドルウェア（docs/auth.md#サーバーの構成）。サーバー保存の構成のみで登録する
import { createAuthMiddleware } from './auth-middleware.ts';
import { resolveRequestAuth } from './auth-runtime.ts';

// locals.oslafAuth の型（virtual.d.ts）と、実際の解決の関数の型が一致することを、型チェックで確認する
const resolve: (request: Request) => ReturnType<App.Locals['oslafAuth']> = resolveRequestAuth;

export const onRequest = createAuthMiddleware(resolve);
