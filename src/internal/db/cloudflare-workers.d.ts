// cloudflare:workers の型の、フレームワークが使う部分のみ。@cloudflare/workers-types は DOM の型と重複する大域の型を宣言するため使わない
declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>;
}
