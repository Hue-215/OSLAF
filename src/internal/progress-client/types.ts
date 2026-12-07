// 出題画面の完了の記録の型（docs/progress.md#ブラウザでの完了の記録）。
// virtual:oslaf/progress-client の宣言と、構成ごとの実装（server.ts、browser.ts）が共有し、ずれをコンパイル時に検出する

/** レッスンの完了を記録する。saved は、未ログインのため記録しなかった場合に false。記録に失敗した場合は例外とする */
export type RecordCompletion = (lessonId: string) => Promise<{ saved: boolean }>;
