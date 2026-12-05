// SQLiteのDBのファイルのパス（docs/progress.md#dbの実装）。integrationが設定時に読むため、node:sqlite を読み込まない
import { resolve, sep } from 'node:path';

/** DBのファイルのパス。OSLAF_DB_PATH、省略時は data/oslaf.db。相対パスは作業ディレクトリを基準とする */
export function resolveDbPath(env: Record<string, string | undefined> = process.env, cwd = process.cwd()): string {
  return resolve(cwd, env.OSLAF_DB_PATH || 'data/oslaf.db');
}

/** Viteの server.fs.deny の既定値。server.fs.deny を指定すると既定値が置き換わるため、DBのファイルを加える際に引き継ぐ */
export const VITE_DEFAULT_FS_DENY = ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**'];

/** SQLiteがDBのファイルと同じディレクトリに作るファイルの接尾辞（ジャーナルとWAL） */
const SQLITE_FILE_SUFFIXES = ['', '-journal', '-wal', '-shm'];

/**
 * 開発サーバーで配信しないDBのファイルの、server.fs.deny のパターン。
 * Viteは区切りを / にした絶対パスと照合するため、区切りを / にし、globの記号をエスケープする
 */
export function dbFsDenyPatterns(dbPath: string): string[] {
  const escaped = dbPath
    .split(sep)
    .join('/')
    .replace(/[\\*?[\]{}()!+@|^$.,]/g, '\\$&');
  return SQLITE_FILE_SUFFIXES.map((suffix) => `${escaped}${suffix}`);
}
