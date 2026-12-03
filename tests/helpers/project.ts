// ビルドのテストで使う、一時的なAstroのプロジェクトの作成と実行。
// プロジェクトは tests/.tmp/projects/ に作る。tests/.tmp/node_modules/oslaf をリポジトリへのリンクにして、
// プロジェクトから `oslaf` と、リポジトリの node_modules の astro などを解決できるようにする。
import { spawn } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const tmpRoot = join(repoRoot, 'tests/.tmp');
export const projectsRoot = join(tmpRoot, 'projects');

/**
 * astro.config.mjs のソース。integration は oslaf() の引数、adapter は adapter に指定する式（undefined なら書かない）、
 * imports は加える import の行、rest は defineConfig に加えるプロパティ（JavaScriptのソース）
 */
export function astroConfigSource(options: { integration: string; adapter?: string; imports?: string[]; rest?: string }): string {
  return [
    "import { defineConfig } from 'astro/config';",
    ...(options.imports ?? []),
    "import oslaf from 'oslaf';",
    '',
    'export default defineConfig({',
    ...(options.adapter === undefined ? [] : [`  adapter: ${options.adapter},`]),
    `  integrations: [oslaf(${options.integration})],`,
    ...(options.rest === undefined ? [] : [`  ${options.rest},`]),
    '});',
    '',
  ].join('\n');
}

/**
 * astro を実行する環境変数。テレメトリを送らず（docs/testing.md#外部への通信）、出力の色を付けない。
 * AIエージェントからの実行でも、開発サーバーと preview を切り離さずにフォアグラウンドで動かす（docs/testing.md#実行環境）
 */
export const astroEnv: NodeJS.ProcessEnv = {
  ...process.env,
  ASTRO_TELEMETRY_DISABLED: '1',
  NO_COLOR: '1',
  FORCE_COLOR: '0',
  ASTRO_DEV_BACKGROUND: '0',
  ASTRO_PREVIEW_BACKGROUND: '0',
};

/** astro のCLI。dir に導入したもの（examples/）か、なければリポジトリのもの（tests/.tmp/projects/）を使う */
export function astroBin(dir?: string): string {
  const local = dir && join(dir, 'node_modules/astro/bin/astro.mjs');
  return local && existsSync(local) ? local : join(repoRoot, 'node_modules/astro/bin/astro.mjs');
}

function ensureFrameworkLink() {
  const link = join(tmpRoot, 'node_modules/oslaf');
  // 別の場所（以前のコンテナの中の実行で作られた /work など）を指すリンクは、張り直す
  const existing = lstatSync(link, { throwIfNoEntry: false });
  if (existing?.isSymbolicLink() && resolve(dirname(link), readlinkSync(link)) !== repoRoot) unlinkSync(link);
  else if (existsSync(link)) return;
  mkdirSync(dirname(link), { recursive: true });
  try {
    symlinkSync(repoRoot, link, 'dir');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}

/** パスから内容への対応。null のパスはファイルを作らない（既定のファイルや、重ねる前のファイルを消す） */
export type Files = Record<string, string | Buffer | null>;

export interface ProjectOptions {
  /**
   * 進捗の保存先（docs/progress.md#構成）。省略時は 'server'。
   * 'browser' ではアダプターと Actions の再エクスポートを置かない（docs/distribution.md#astroconfigmjs）
   */
  progress?: 'browser' | 'server';
  /** integrationの設定。progress に重ねて、JSONとして astro.config.mjs に埋め込む */
  integration?: Record<string, unknown>;
  /** defineConfig に追加する設定（JSONとして埋め込む） */
  astroConfig?: Record<string, unknown>;
  /** package.json の dependencies */
  dependencies?: Record<string, string>;
  /** 作成するディレクトリ。省略時は projectsRoot に `<name>-<乱数>` で作る */
  dir?: string;
}

/** 既定のファイル（astro.config.mjs、再エクスポート、package.json）に files を重ねたプロジェクトを作る */
export function createProject(name: string, files: Files, options: ProjectOptions = {}): string {
  ensureFrameworkLink();
  mkdirSync(projectsRoot, { recursive: true });
  const dir = options.dir ?? mkdtempSync(join(projectsRoot, `${name}-`));
  const progress = options.progress ?? 'server';
  const server = progress === 'server';
  const defaults: Files = {
    'package.json': JSON.stringify(
      { name: `fixture-${name}`, private: true, type: 'module', dependencies: options.dependencies ?? {} },
      null,
      2,
    ),
    'astro.config.mjs': astroConfigSource({
      imports: server ? ["import node from '@astrojs/node';"] : [],
      adapter: server ? "node({ mode: 'standalone' })" : undefined,
      integration: JSON.stringify({ progress, ...options.integration }),
      rest: `...${JSON.stringify(options.astroConfig ?? {})}`,
    }),
    'src/content.config.ts': "export { collections } from 'oslaf/content';\n",
    'src/actions/index.ts': server ? "export { server } from 'oslaf/actions';\n" : null,
  };
  for (const [path, content] of Object.entries({ ...defaults, ...files })) {
    if (content === null) continue;
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return dir;
}

export interface RunResult {
  code: number | null;
  /** 標準出力と標準エラー出力をつなげたもの */
  output: string;
}

/** プロジェクトで astro のコマンドを実行する */
export function runAstro(dir: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<RunResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [astroBin(), ...args], {
      cwd: dir,
      env: { ...astroEnv, ...env },
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolvePromise({ code, output }));
  });
}

export const build = (dir: string) => runAstro(dir, ['build']);

/** 誤りの表示（行頭の `<相対パス>: <理由>`）の行。同じ誤りが複数回出力されても1件と数える */
export function allIssueLines(output: string): string[] {
  return [...new Set(output.split('\n').filter((line) => /^\S+: /.test(line)))];
}

/** 誤りの表示の行のうち、行頭が file のもの */
export function issueLines(output: string, file: string): string[] {
  return allIssueLines(output).filter((line) => line.startsWith(`${file}: `));
}
