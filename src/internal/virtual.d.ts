// integration が提供する仮想モジュール（src/index.ts）
declare module 'virtual:oslaf/curriculum' {
  const curriculum: import('./curriculum.ts').Curriculum;
  export default curriculum;
}

// アダプターに応じたDBの実装（docs/progress.md#dbの実装）
declare module 'virtual:oslaf/db' {
  export function getDatabase(): Promise<import('./db/schema.ts').Database>;
}
