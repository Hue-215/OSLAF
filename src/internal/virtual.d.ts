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

// ブラウザ保存の構成の反映のスクリプト（docs/progress.md#ユニット一覧とマップへの反映）。rolldown でまとめたIIFEのソース
declare module 'virtual:oslaf/reflect-script' {
  const code: string;
  export default code;
}
