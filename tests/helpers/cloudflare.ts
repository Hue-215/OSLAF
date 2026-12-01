// CloudflareのE2Eで、ビルドしたプロジェクトを astro preview（ローカルのworkerdとD1）で起動し、D1を読む（docs/testing.md#dbとaction）。
import { execFile } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { type CompletionRow, freePort, spawnServer } from './server.ts';

const execFileAsync = promisify(execFile);
/** wranglerのテレメトリを送らない（docs/testing.md#外部への通信） */
const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' };

export interface PreviewServer {
  url: string;
  stop(): Promise<void>;
  /** astro preview の標準出力と標準エラー出力 */
  log(): string;
  /** ローカルのD1の lesson_completions の全行。テーブルがなければ空 */
  rows(): Promise<CompletionRow[]>;
}

/** projectDir のローカルのD1の状態（.wrangler/state）を消してから、astro preview で起動する */
export async function startPreview(projectDir: string): Promise<PreviewServer> {
  // .wrangler/deploy はビルドが書き出し、astro preview が読むため残す
  rmSync(join(projectDir, '.wrangler/state'), { recursive: true, force: true });
  const port = await freePort();
  // 期限は、呼び出し元の beforeAll の制限時間より短くする（先にフックが時間切れになると、サーバーのログが表示されないため）
  const server = await spawnServer(['node_modules/astro/bin/astro.mjs', 'preview', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: projectDir,
    env,
    port,
    timeoutMs: 60_000,
  });

  return {
    ...server,
    rows: async () => {
      // ローカルのD1のファイルの配置は wrangler の内部の仕様のため、wrangler のコマンドで読む
      const sql = 'SELECT user_id, lesson_id, completed_at FROM lesson_completions ORDER BY lesson_id';
      try {
        const { stdout } = await execFileAsync(
          process.execPath,
          ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'OSLAF_DB', '--local', '--json', '--command', sql],
          { cwd: projectDir, env },
        );
        const [result] = JSON.parse(stdout) as [{ results?: CompletionRow[] }];
        if (!Array.isArray(result?.results)) throw new Error(`wrangler d1 execute の出力の形式が想定と異なります\n${stdout}`);
        return result.results;
      } catch (error) {
        // テーブルの作成は実装に任せる（テスト側で作ると、実装のテーブルの作成を通らなくなるため）
        const output = `${(error as { stdout?: string }).stdout ?? ''}${(error as { stderr?: string }).stderr ?? ''}`;
        if (output.includes('no such table: lesson_completions')) return [];
        throw error;
      }
    },
  };
}
