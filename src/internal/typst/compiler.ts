// 数式と図に共通の Typst の変換（docs/content-schema.md#typstの変換）。
// コンパイラーは子プロセスで動かし、時間の上限で停止する。科目のソースを信頼しないため、子プロセスの環境変数で、
// パッケージを同梱のものに限り（フォントも同梱のものに限るのは Linux のみ）、ネットワークからの取得を失敗させる
import { type ChildProcess, fork } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { availableParallelism, platform, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 変換の失敗。message に、ソースの位置と Typst のエラーメッセージを含む */
export class TypstError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TypstError';
  }
}

export interface TypstDiagnostic {
  message: string;
  hints: string[];
  /** ソースの1始まりの行と列。前文と、同梱のパッケージの中の位置にはない */
  position?: { line: number; column: number };
  /** ソースの外（同梱のパッケージなど）の位置 */
  location?: string;
}

/** 変換の結果。成功した場合のみ出力を持つ。警告は成功・失敗のどちらでも持つ */
export type TypstResult =
  | { ok: true; output: string /** ページの出力（paged）のページ数 */; pages?: number; warnings: TypstDiagnostic[] }
  | { ok: false; errors: TypstDiagnostic[]; warnings: TypstDiagnostic[] };

export interface TypstRequest {
  target: 'paged' | 'html';
  source: string;
  /** source の先頭に加えた前文の行数。診断の行から引く */
  lineOffset: number;
}

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const WORKER = here('./worker.mjs');
/** 同梱のパッケージは <PACKAGE_ROOT>/typst/packages/preview/<名前>/<版>/ に置く（Linux の XDG_DATA_HOME の配置） */
const PACKAGE_ROOT = here('..');
const PACKAGES = join(PACKAGE_ROOT, 'typst/packages');
const FONT_DIR = here('./fonts');
const FONTS = ['NotoSansJP-Variable.ttf', 'STIXTwoMath-Regular.otf'].map((name) => join(FONT_DIR, name));

/** 1つの変換の時間の上限（ミリ秒）。無限ループなどでビルドが止まらないようにする。テストでのみ変更する */
export const limits = { timeoutMs: 60_000 };
/** 同梱していないパッケージの取得を失敗させるための、接続できないプロキシ */
const UNREACHABLE_PROXY = 'http://127.0.0.1:9';

/** typst.ts の版。キャッシュのキーに含める */
export const compilerVersion: string = (() => {
  const require = createRequire(import.meta.url);
  const manifest = require.resolve('@myriaddreamin/typst-ts-node-compiler/package.json');
  return (JSON.parse(readFileSync(manifest, 'utf8')) as { version: string }).version;
})();

/** 同梱のパッケージの版の一覧（cetz:0.5.3 など）。同梱していないパッケージを読み込んだ場合の表示に使う */
export function bundledPackages(): string[] {
  const preview = join(PACKAGES, 'preview');
  return readdirSync(preview)
    .flatMap((name) => readdirSync(join(preview, name)).map((version) => `${name}:${version}`))
    .sort();
}

/** 同梱のパッケージとフォントの内容のハッシュ。ビルドのプロセスごとに1回だけ求める */
let bundleHashValue: string | undefined;
export function bundleHash(): string {
  if (bundleHashValue) return bundleHashValue;
  const hash = createHash('sha256');
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else hash.update(path.slice(PACKAGE_ROOT.length)).update('\0').update(readFileSync(path)).update('\0');
    }
  };
  walk(PACKAGES);
  walk(FONT_DIR);
  bundleHashValue = hash.digest('hex');
  return bundleHashValue;
}

/** 削除に失敗しても、変換の結果（元の誤り）を置き換えないよう、警告に留める */
function removeQuietly(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 2 });
  } catch (error) {
    console.warn(`[oslaf] Could not remove ${path}: ${(error as Error).message}`);
  }
}

interface Environment {
  workspace: string;
  env: Record<string, string>;
}

/**
 * 子プロセスの環境。ビルドのプロセスごとに1回だけ、一時ディレクトリに作り、プロセスの終了時に削除する。
 * ワークスペースは空のディレクトリとし、ソースは文字列で渡す
 */
let environment: Environment | undefined;
function prepareEnvironment(): Environment {
  if (environment) return environment;
  const os = platform();
  if (os === 'win32') {
    throw new TypstError(
      'Converting math and figures is not supported on Windows, because the bundled Typst packages cannot be provided there. Build on Linux or macOS (on Windows, use WSL)',
    );
  }
  const root = mkdtempSync(join(tmpdir(), 'oslaf-typst-'));
  process.once('exit', () => removeQuietly(root));
  const workspace = join(root, 'workspace');
  const home = join(root, 'home');
  const cache = join(root, 'cache');
  const noFonts = join(root, 'no-fonts');
  for (const dir of [workspace, home, cache, noFonts]) mkdirSync(dir);
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    HOME: home,
    HTTPS_PROXY: UNREACHABLE_PROXY,
    HTTP_PROXY: UNREACHABLE_PROXY,
    https_proxy: UNREACHABLE_PROXY,
    http_proxy: UNREACHABLE_PROXY,
  };
  if (os === 'darwin') {
    // macOS では、パッケージを $HOME/Library/Application Support/typst/packages から読む
    const support = join(home, 'Library/Application Support/typst');
    mkdirSync(support, { recursive: true });
    symlinkSync(PACKAGES, join(support, 'packages'));
  } else {
    // Linux では、XDG_DATA_HOME/typst/packages から読む。システムのフォントは、空のディレクトリのみを指す設定で隠す
    const fontsConf = join(root, 'fonts.conf');
    const escaped = noFonts.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    writeFileSync(
      fontsConf,
      `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig><dir>${escaped}</dir></fontconfig>\n`,
    );
    Object.assign(env, { XDG_DATA_HOME: PACKAGE_ROOT, XDG_CACHE_HOME: cache, XDG_CONFIG_HOME: home, FONTCONFIG_FILE: fontsConf });
  }
  environment = { workspace, env };
  return environment;
}

/** 子プロセスに送るメッセージ（worker.mjs が受け取る） */
export interface WorkerMessage {
  id: number;
  request: TypstRequest;
}

/** 子プロセスから受け取るメッセージ */
export interface WorkerReply {
  id: number;
  response: TypstResult;
}

interface Job {
  request: TypstRequest;
  resolve: (result: TypstResult) => void;
  reject: (error: Error) => void;
}

interface TypstWorker {
  child: ChildProcess;
  job?: Job & { id: number; timer: NodeJS.Timeout };
}

const MAX_WORKERS = Math.max(1, availableParallelism());
const workers = new Set<TypstWorker>();
const queue: Job[] = [];
let nextId = 0;

/** 待機中の子プロセスが、ビルドのプロセスの終了を妨げないようにする */
function setActive(worker: TypstWorker, active: boolean): void {
  const channel = worker.child.channel as { ref?: () => void; unref?: () => void } | undefined;
  if (active) {
    worker.child.ref();
    channel?.ref?.();
  } else {
    worker.child.unref();
    channel?.unref?.();
  }
}

/** 子プロセスの変換を失敗させ、子プロセスを割り当ての対象から外す */
function failWorker(worker: TypstWorker, error: TypstError): void {
  workers.delete(worker);
  const job = worker.job;
  worker.job = undefined;
  if (job) {
    clearTimeout(job.timer);
    job.reject(error);
  }
}

function startWorker(): TypstWorker {
  const { workspace, env } = prepareEnvironment();
  // 標準エラー出力は、ビルドのプロセスのものを引き継ぐ（異常終了の理由をそのまま表示する）。
  // パイプにすると、待機中の子プロセスがビルドのプロセスの終了を妨げる
  const child = fork(WORKER, [workspace, ...FONTS], { env, execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  const worker: TypstWorker = { child };
  child.on('message', (message: WorkerReply) => {
    const job = worker.job;
    // 時間切れで見切った変換の応答は捨てる
    if (!job || message.id !== job.id) return;
    clearTimeout(job.timer);
    worker.job = undefined;
    job.resolve(message.response);
    pumpSafely(() => dispatch(worker));
  });
  // 起動の失敗（EAGAIN など）と、送信の失敗は exit を伴わないことがあるため、ここでも変換を失敗させる
  child.on('error', (error) => {
    failWorker(worker, new TypstError(`The Typst compiler failed (${error.message})`));
    child.kill('SIGKILL');
    pumpSafely(pump);
  });
  child.on('exit', (code, signal) => {
    failWorker(worker, new TypstError(`The Typst compiler exited unexpectedly (${signal ?? `exit code ${code}`})`));
    // 残りの変換を、ほかの子プロセスか、新しく起動した子プロセスで続ける
    pumpSafely(pump);
  });
  workers.add(worker);
  return worker;
}

/** 子プロセスに次の変換を割り当てる。なければ待機させる */
function dispatch(worker: TypstWorker): void {
  const job = queue.shift();
  if (!job) {
    setActive(worker, false);
    return;
  }
  setActive(worker, true);
  const id = nextId++;
  const timer = setTimeout(() => {
    // 停止中の子プロセスに、次の変換を割り当てない
    failWorker(worker, new TypstError(`The conversion did not finish within ${limits.timeoutMs / 1000} seconds`));
    worker.child.kill('SIGKILL');
  }, limits.timeoutMs);
  worker.job = { ...job, id, timer };
  const message: WorkerMessage = { id, request: job.request };
  worker.child.send(message, (error) => {
    if (error) failWorker(worker, new TypstError(`Cannot send the source to the Typst compiler (${error.message})`));
  });
}

function pump(): void {
  for (const worker of workers) {
    if (queue.length === 0) return;
    if (!worker.job && worker.child.connected) dispatch(worker);
  }
  while (queue.length > 0 && workers.size < MAX_WORKERS) dispatch(startWorker());
}

/** 子プロセスの起動などに失敗した場合は、待っているすべての変換を失敗させる（Promise を未解決のまま残さない） */
function pumpSafely(run: () => void): void {
  try {
    run();
  } catch (error) {
    const reason = error instanceof Error ? error : new Error(String(error));
    for (const job of queue.splice(0)) job.reject(reason);
  }
}

/** Typst で変換する。時間の上限を超えた場合と、子プロセスが異常終了した場合は TypstError で失敗する */
export function compileTypst(request: TypstRequest): Promise<TypstResult> {
  return new Promise((resolve, reject) => {
    queue.push({ request, resolve, reject });
    pumpSafely(pump);
  });
}

const DOWNLOAD = /packages\.typst\.org\/preview\/([a-z0-9-]+)-([0-9.]+)\.tar\.gz/i;

/** 診断の1件を1行にする。同梱していないパッケージの取得の失敗は、同梱の版の一覧を表示する */
export function formatDiagnostic(diagnostic: TypstDiagnostic): string {
  const download = DOWNLOAD.exec(diagnostic.message);
  if (download) {
    return `Package @preview/${download[1]}:${download[2]} is not bundled with OSLAF (bundled: ${bundledPackages().join(', ')})`;
  }
  const hints = diagnostic.hints.map((hint) => `; hint: ${hint}`).join('');
  return `${diagnostic.message}${positionOf(diagnostic)}${hints}`;
}

/** 診断の位置の表示。ソースの行と列か、ソースの外の位置 */
function positionOf({ position, location }: TypstDiagnostic): string {
  if (position) return ` (line ${position.line}, column ${position.column})`;
  if (location) return ` (in ${location})`;
  return '';
}

/** 存在しないフォントの警告。ビルドの環境によって見た目が変わらないよう、失敗とする */
export const isUnknownFont = (diagnostic: TypstDiagnostic): boolean => /^unknown font family/i.test(diagnostic.message);

/** 変換の種類。図は SVG、数式は HTML（MathML）として保存する */
export type CacheKind = 'figure' | 'math-inline' | 'math-display';

export interface CacheOptions {
  /** 変換の結果を保存するディレクトリ */
  cacheDir: string;
}

/**
 * 1つのMDXの変換の結果（Promise.allSettled）から、想定した誤り（ErrorClass）を集める。想定外の例外はそのまま投げる。
 * 数式と図で、1つのMDXの誤りをまとめて表示するために使う（docs/content-schema.md#失敗）
 */
export function expectedFailures<E extends Error>(
  results: PromiseSettledResult<unknown>[],
  ErrorClass: abstract new (...args: never[]) => E,
): E[] {
  const failures = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
  const other = failures.find((reason) => !(reason instanceof ErrorClass));
  if (other) throw other;
  return failures as E[];
}

/** 変換処理のファイルの内容ごとの、typst.ts の版と同梱物を合わせたハッシュ。数式ごとに大きな文字列をハッシュし直さないよう、1回だけ求める */
const converterDigests = new Map<string, string>();
function converterDigest(converterSource: string): string {
  let digest = converterDigests.get(converterSource);
  if (digest === undefined) {
    digest = createHash('sha256')
      .update(JSON.stringify([converterSource, compilerVersion, bundleHash()]))
      .digest('hex');
    converterDigests.set(converterSource, digest);
  }
  return digest;
}

/**
 * 変換の結果をキャッシュから返すか、変換して保存する。キーは、種類・ソース・変換処理のファイルの内容・typst.ts の版・
 * 同梱のパッケージとフォントの内容（docs/content-schema.md#キャッシュ）
 */
export async function cached(
  options: CacheOptions,
  kind: CacheKind,
  source: string,
  converterSource: string,
  convert: () => Promise<string>,
): Promise<string> {
  const key = createHash('sha256')
    .update(JSON.stringify([kind, source, converterDigest(converterSource)]))
    .digest('hex');
  const path = join(options.cacheDir, `${key}.${kind === 'figure' ? 'svg' : 'html'}`);
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new TypstError(`Cannot read the conversion result from the cache (${options.cacheDir}) (${(error as Error).message})`);
    }
  }
  const output = await convert();
  try {
    await mkdir(dirname(path), { recursive: true });
    // 同じソースを並行して変換した場合（同じMDXの同じ数式など）も衝突しないよう、書き込みごとに別のファイルにする
    const partial = `${path}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(partial, output);
    await rename(partial, path);
  } catch (error) {
    throw new TypstError(`Cannot save the conversion result to the cache (${options.cacheDir}) (${(error as Error).message})`);
  }
  return output;
}

/** このモジュールと同じディレクトリのファイルの内容。変換処理のファイルとしてキャッシュのキーに含める */
export const readTypstSibling = (path: string): string => readFileSync(here(path), 'utf8');

/** 数式と図に共通の変換処理のファイルの内容 */
export const COMMON_CONVERTER_SOURCE = ['./compiler.ts', './worker.mjs'].map(readTypstSibling).join('\0');
