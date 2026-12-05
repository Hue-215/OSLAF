// SQLiteのDBのファイルのパス（docs/progress.md#dbの実装）。integrationが設定時に読むため、node:sqlite を読み込まない
import { realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/** DBのファイルのパス。OSLAF_DB_PATH、省略時は data/oslaf.db。相対パスは作業ディレクトリを基準とする */
export function resolveDbPath(env: Record<string, string | undefined> = process.env, cwd = process.cwd()): string {
  return resolve(cwd, env.OSLAF_DB_PATH || 'data/oslaf.db');
}

/** Viteの server.fs.deny の既定値。server.fs.deny を指定すると既定値が置き換わるため、DBのファイルを加える際に引き継ぐ */
export const VITE_DEFAULT_FS_DENY = ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**'];

/** SQLiteがDBのファイルと同じディレクトリに作るファイルの接尾辞（ジャーナルとWAL） */
const SQLITE_FILE_SUFFIXES = ['', '-journal', '-wal', '-shm'];

/**
 * シンボリックリンクを解決したパス。ファイルは未作成の場合があるため、存在する最も近い祖先のディレクトリで解決する。
 * ENOENT以外の理由で解決できない場合は、元のパスを返す（Viteも同じ理由で解決できず、そのパスで読めないため）
 */
function realPathOf(path: string): string {
  let existing = path;
  while (true) {
    try {
      return join(realpathSync(existing), relative(existing, path));
    } catch (error) {
      const parent = dirname(existing);
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || parent === existing) return path;
      existing = parent;
    }
  }
}

/**
 * 開発サーバーで配信しないDBのファイルの、server.fs.deny のパターン。
 * Viteはシンボリックリンクを解決したパスでも照合するため、解決の前後の両方のパスを対象とする。
 * Viteは区切りを / にした絶対パスと照合するため、区切りを / にし、globの記号をエスケープする
 */
export function dbFsDenyPatterns(dbPath: string): string[] {
  return [...new Set([dbPath, realPathOf(dbPath)])].flatMap((path) => {
    const escaped = path
      .split(sep)
      .join('/')
      .replace(/[\\*?[\]{}()!+@|^$.,]/g, '\\$&');
    return SQLITE_FILE_SUFFIXES.map((suffix) => `${escaped}${suffix}`);
  });
}

/**
 * 開発サーバーの server.fs.deny に加える値。Viteは config フックの戻り値の配列を既存の値に連結するため、
 * 既に指定されていればDBのパターンのみとし、指定がなければViteの既定値を含める
 */
export function devServerFsDeny(currentDeny: string[] | undefined, dbPath: string): string[] {
  const patterns = dbFsDenyPatterns(dbPath);
  return currentDeny ? patterns : [...VITE_DEFAULT_FS_DENY, ...patterns];
}
