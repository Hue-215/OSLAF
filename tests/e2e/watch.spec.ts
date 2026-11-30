// 開発サーバーでのファイルの監視（docs/content-schema.md#ビルド時の検証）。
// subject.yaml の変更の反映と、検証の誤りのあるレッスンの扱いを確認する。
// Gitで管理している examples/subject を書き換えないよう、一時ディレクトリへのコピーで実行する
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { blockExternal } from '../helpers/server.ts';
import { exampleDirs } from './global-setup.ts';

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });
}

interface DevServer {
  dir: string;
  origin: string;
  /** 標準出力と標準エラー出力をつなげたもの */
  log(): string;
  stop(): Promise<void>;
}

/** examples/subject のコピーで開発サーバーを起動し、path のページがステータス200を返すまで待つ。起動に失敗した場合はサーバーを止める */
async function startDevServer(path: string): Promise<DevServer> {
  const dir = mkdtempSync(join(tmpdir(), 'oslaf-watch-'));
  const skip = new Set(['node_modules', 'dist', '.astro', 'data']);
  cpSync(exampleDirs.subject, dir, { recursive: true, filter: (src) => !skip.has(basename(src)) });
  symlinkSync(join(exampleDirs.subject, 'node_modules'), join(dir, 'node_modules'), 'dir');

  const port = await freePort();
  const child = spawn(process.execPath, ['node_modules/astro/bin/astro.mjs', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: dir,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NO_COLOR: '1', OSLAF_DB_PATH: join(dir, 'data/oslaf.db') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout?.on('data', (chunk) => (log += chunk));
  child.stderr?.on('data', (chunk) => (log += chunk));
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const server: DevServer = {
    dir,
    origin: `http://127.0.0.1:${port}`,
    log: () => log,
    stop: async () => {
      child.kill();
      await exited;
    },
  };
  try {
    await expect
      .poll(
        async () =>
          fetch(`${server.origin}${path}`)
            .then((r) => r.status)
            .catch(() => 0),
        { timeout: 90_000, message: log },
      )
      .toBe(200);
  } catch (error) {
    await server.stop();
    throw error;
  }
  return server;
}

const count = (text: string, part: string) => text.split(part).length - 1;

test('開発サーバーの起動中に subject.yaml のユニット名を変更すると、ユニット一覧に反映される', async ({ page }) => {
  test.setTimeout(180_000);
  const server = await startDevServer('/math/');
  const yamlPath = join(server.dir, 'subject.yaml');
  const url = `${server.origin}/math/`;
  const firstUnit = page.locator('main h2').first();

  try {
    await blockExternal(page, url);
    await page.goto(url);
    await expect(firstUnit).toHaveText('三角関数');

    writeFileSync(yamlPath, readFileSync(yamlPath, 'utf8').replace('name: 三角関数', 'name: 三角関数（変更）'));

    await expect
      .poll(
        async () => {
          await page.goto(url).catch(() => undefined);
          return firstUnit.textContent({ timeout: 5_000 }).catch(() => null);
        },
        { timeout: 90_000, message: server.log() },
      )
      .toBe('三角関数（変更）');
  } finally {
    await server.stop();
  }
});

test('開発サーバーで、検証の誤りのあるレッスンには直前の正しい内容が描画され、式が評価されない', async () => {
  test.setTimeout(300_000);
  const lessonPath = '/math/trig/unit-circle';
  const server = await startDevServer(lessonPath);
  const mdxPath = join(server.dir, 'trig/unit-circle.mdx');
  const original = readFileSync(mdxPath, 'utf8');
  const originalWording = '原点を中心とする半径1の円を単位円といいます。';
  expect(original).toContain(originalWording);

  /** 本文の最初の段落を wording に置き換え、edit でさらに変更した内容 */
  const variant = (wording: string, edit: (source: string) => string = (source) => source) =>
    edit(original.replace(originalWording, wording));
  /** 評価されると、標準出力とページに flag を出力する式を、Explain の末尾（`</Explain>` の直前）に加える */
  const withExpression = (flag: string) => (source: string) =>
    source.replace('</Explain>', `\n{(() => { console.log('${flag}'); return '${flag}' })()}\n</Explain>`);
  const fetchLesson = async () => {
    const response = await fetch(`${server.origin}${lessonPath}`);
    return { status: response.status, html: await response.text() };
  };
  /**
   * 内容を書き込み、開発サーバーの出力に、検証の誤りと loader の処理の終了（Reloaded data from）が新たに表示されるのを待つ。
   * 誤りは標準エラー出力、処理の終了は標準出力に出るため、届く順序が定まらない。両方を待ち、次の手順の前に loader の処理を終える
   */
  const writeInvalid = async (content: string) => {
    const errors = count(server.log(), 'Content validation failed');
    const reloads = count(server.log(), 'Reloaded data from');
    writeFileSync(mdxPath, content);
    await expect
      .poll(() => count(server.log(), 'Content validation failed'), { timeout: 60_000, message: server.log() })
      .toBeGreaterThan(errors);
    await expect.poll(() => count(server.log(), 'Reloaded data from'), { timeout: 60_000, message: server.log() }).toBeGreaterThan(reloads);
  };

  try {
    // T1 本文の式
    await writeInvalid(variant('OSLAF_WORDING_1', withExpression('OSLAF_FLAG_1')));
    let result = await fetchLesson();
    expect(result.status).toBe(200);
    expect(result.html).toContain(originalWording);
    expect(result.html).not.toContain('OSLAF_WORDING_1');
    expect(result.html).not.toContain('OSLAF_FLAG_1');
    expect(server.log()).not.toContain('OSLAF_FLAG_1');

    // T2 export
    await writeInvalid(
      variant('OSLAF_WORDING_2', (source) =>
        source.replace(
          '<Explain title="単位円">',
          'export const x = (() => { console.log(\'OSLAF_FLAG_2\') })()\n\n<Explain title="単位円">',
        ),
      ),
    );
    result = await fetchLesson();
    expect(result.status).toBe(200);
    expect(result.html).toContain(originalWording);
    expect(result.html).not.toContain('OSLAF_WORDING_2');
    expect(server.log()).not.toContain('OSLAF_FLAG_2');

    // T3 frontmatter
    await writeInvalid(variant('OSLAF_WORDING_3', (source) => source.replace('title: 単位円と三角比\n', '')));
    result = await fetchLesson();
    expect(result.status).toBe(200);
    expect(result.html).toContain(originalWording);
    expect(result.html).not.toContain('OSLAF_WORDING_3');

    // T4 MDXの構文
    await writeInvalid(variant('OSLAF_WORDING_4', (source) => source.replace('<Explain title="単位円">', '<Explain title="単位円"')));
    result = await fetchLesson();
    expect(result.status).toBe(200);
    expect(result.html).toContain(originalWording);
    expect(result.html).not.toContain('OSLAF_WORDING_4');

    // T5 正しい内容への変更。T6で文言5の本文が記録にあるよう、loader がストアに反映するまで待つ。
    // 本文はプラグインがディスクから読むため、ストアのデータから描画するタイトルの変更で反映を確認する
    const t5 = (source: string) => source.replace('title: 単位円と三角比', 'title: OSLAF_TITLE_5');
    writeFileSync(mdxPath, variant('OSLAF_WORDING_5', t5));
    await expect
      .poll(
        async () => {
          const { html } = await fetchLesson();
          return html.includes('OSLAF_WORDING_5') && html.includes('<title>OSLAF_TITLE_5');
        },
        { timeout: 60_000, message: server.log() },
      )
      .toBe(true);

    // T6 再び誤りのある内容。T5の内容が描画される
    const t6 = (source: string) => withExpression('OSLAF_FLAG_6')(t5(source));
    await writeInvalid(variant('OSLAF_WORDING_6', t6));
    result = await fetchLesson();
    expect(result.status).toBe(200);
    expect(result.html).toContain('OSLAF_WORDING_5');
    expect(result.html).not.toContain(originalWording);
    expect(result.html).not.toContain('OSLAF_WORDING_6');
    expect(result.html).not.toContain('OSLAF_FLAG_6');
    expect(server.log()).not.toContain('OSLAF_FLAG_6');

    // 標準出力は応答より遅れて届く場合があるため、最後にすべてのフラグを確認し直す
    await fetchLesson();
    for (const flag of ['OSLAF_FLAG_1', 'OSLAF_FLAG_2', 'OSLAF_FLAG_6']) expect(server.log()).not.toContain(flag);
  } finally {
    await server.stop();
  }
});
