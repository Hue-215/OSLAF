// integration が提供する仮想モジュール（src/index.ts）
declare module 'virtual:oslaf/curriculum' {
  const curriculum: import('./curriculum.ts').Curriculum;
  export default curriculum;
}

// アダプターに応じたDBの実装（docs/progress.md#dbの実装）
declare module 'virtual:oslaf/db' {
  export const getDatabase: import('./db/schema.ts').GetDatabase;
}

// 進捗の保存先に応じた、出題画面の完了の記録（docs/progress.md#ブラウザでの完了の記録）
declare module 'virtual:oslaf/progress-client' {
  export const recordCompletion: import('./progress-client/types.ts').RecordCompletion;
}

// ページのスクリプト（docs/distribution.md#ページのスクリプト）。構成でまとめた名前から、rolldown でまとめたIIFEのソースへの対応
declare module 'virtual:oslaf/browser-scripts' {
  const scripts: Partial<Record<import('./browser-scripts.ts').BrowserScriptName, string>>;
  export default scripts;
}
