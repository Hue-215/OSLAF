// 図のソース（TikZ・matplotlib）をSVGに変換する（docs/content-schema.md#変換）。
// 結果はキャッシュに保存し、ソース・変換処理・ツールのバージョンが同じなら再利用する。
// 科目の図のソースは信頼しないため、ツールは隔離して実行する（docs/content-schema.md#変換の隔離）
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripProlog } from './svg.ts';

/** 変換に失敗した場合の誤り。message に図のソースのパスとツールのエラー出力を含む */
export class FigureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FigureError';
  }
}

export type FigureKind = 'tikz' | 'matplotlib';

export const figureKind = (path: string): FigureKind | undefined =>
  (({ '.tex': 'tikz', '.py': 'matplotlib' }) as const)[extname(path).toLowerCase() as '.tex' | '.py'];

/** TikZ の前文。図のデザインを統一するため、すべての図で同じものを使う */
const TIKZ_PREAMBLE = String.raw`\documentclass[tikz,border=2pt]{standalone}
\usepackage{luatexja}
\usepackage{tikz}
\begin{document}
`;
const TIKZ_END = '\n\\end{document}\n';

/**
 * matplotlib の実行用スクリプト。引数は、図のスクリプトと出力先。
 * スクリプトは文字列リテラルのため、メッセージと同じく、Python のコメントも英語にする（tests/unit/messages.test.ts）
 */
const MATPLOTLIB_RUNNER = `import runpy
import subprocess
import sys

import matplotlib

matplotlib.use("svg")
import matplotlib.pyplot as plt
from matplotlib import font_manager

script, output = sys.argv[1], sys.argv[2]

# Use Harano Aji Gothic from TeX Live (for Japanese text in figures). Fail if it is not found
try:
    path = subprocess.run(
        ["kpsewhich", "HaranoAjiGothic-Regular.otf"], capture_output=True, text=True, check=True
    ).stdout.strip()
except (OSError, subprocess.CalledProcessError):
    path = ""
if not path:
    sys.exit("Harano Aji Gothic (HaranoAjiGothic-Regular.otf) was not found. Install texlive-lang-japanese from TeX Live")
font_manager.fontManager.addfont(path)
family = font_manager.FontProperties(fname=path).get_name()

plt.rcParams.update(
    {
        "font.family": family,
        "svg.fonttype": "path",
        "svg.hashsalt": "oslaf",
        "axes.unicode_minus": False,
        "figure.dpi": 100,
    }
)
runpy.run_path(script, run_name="__main__")
plt.savefig(output, format="svg", transparent=True, bbox_inches="tight", metadata={"Date": None})
`;

/**
 * 起動スクリプトの状態。none：隔離していない（バージョンの取得と OSLAF_UNSAFE_FIGURES=1）、
 * ready：制限を適用して exec の前に通知を送った、failed：通知を送る前に終了した（隔離できなかった）
 */
type SandboxState = 'none' | 'ready' | 'failed';

interface RunResult {
  code: number | null;
  output: string;
  sandbox: SandboxState;
}

/** 1つの図の変換の時間の上限。無限ループや入力待ちでビルドが止まらないようにする */
const TIMEOUT_MS = 120_000;
/** 保持するツールの出力の上限（文字数）。末尾を残す */
const MAX_OUTPUT = 200_000;

/** 隔離用の起動スクリプト（docs/content-schema.md#変換の隔離） */
const SANDBOX = fileURLToPath(new URL('./sandbox.py', import.meta.url));
/** 起動スクリプトが隔離できない場合に、理由を表示して終了する終了コード */
const SANDBOX_UNAVAILABLE = 125;
/**
 * 起動スクリプトが制限を適用した後、exec の前に書いて閉じる通知と、その fd。
 * ツールが同じ終了コードと表示を返しても、通知の有無で起動スクリプトの失敗と区別する
 * （図のスクリプトが、隔離の無効化を勧める誤りを出せないようにする）
 */
const SANDBOX_READY = 'READY';
const SANDBOX_READY_FD = 3;
/** ツールの終了後とタイムアウトの後、グループを離脱した子孫が出力のパイプを保持していても、この時間でパイプを閉じる */
const PIPE_GRACE_MS = 1000;
const UNSAFE_HINT =
  'Set OSLAF_UNSAFE_FIGURES=1 to convert figures without isolation, only when all subjects are trusted (not for CI or published builds)';

/** 隔離して実行する場合の、読み取り・書き込みを許可するパス（起動スクリプトが加えるシステムのパス以外） */
interface Isolation {
  reads: string[];
  writes: string[];
}

interface RunOptions {
  cwd: string;
  /** ツールに渡す環境変数。ビルドのプロセスの環境変数は引き継がない */
  env: Record<string, string>;
  /** 'none' はフレームワークの固定の引数でツールのバージョンを得る場合のみ。科目の図の変換は必ず隔離する */
  isolation: Isolation | 'none';
}

const python = () => process.env.OSLAF_PYTHON || 'python3';
const unsafe = () => process.env.OSLAF_UNSAFE_FIGURES === '1';

let warnedUnsafe = false;
function warnUnsafe(): void {
  if (warnedUnsafe) return;
  warnedUnsafe = true;
  console.warn('[oslaf] Converting figures without isolation (OSLAF_UNSAFE_FIGURES=1). Use this only when all subjects are trusted');
}

/** ツールに渡す環境変数。秘密情報を渡さないよう、ビルドのプロセスの環境変数のうち PATH のみを引き継ぐ */
const toolEnv = (work: string, extra: Record<string, string> = {}): Record<string, string> => ({
  PATH: process.env.PATH ?? '/usr/bin:/bin',
  HOME: work,
  TMPDIR: work,
  LANG: 'C.UTF-8',
  ...extra,
});

/** プロセスグループ全体を停止する。図のスクリプトが起動した子プロセスを残さないため */
function killGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch (error) {
    // ESRCH はすでに終了している場合。それ以外は停止できなかったため、警告する
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
      console.warn(`[oslaf] Could not stop the process group ${pid} of a figure tool: ${(error as Error).message}`);
    }
  }
}

/** 起動スクリプトを通してツールを実行するコマンドライン（docs/content-schema.md#変換の隔離） */
function sandboxCommand(command: string, args: string[], isolation: Isolation): { file: string; argv: string[] } {
  return {
    file: python(),
    argv: [
      '-I',
      SANDBOX,
      '--ready-fd',
      String(SANDBOX_READY_FD),
      ...isolation.reads.flatMap((path) => ['--read', path]),
      ...isolation.writes.flatMap((path) => ['--write', path]),
      '--',
      command,
      ...args,
    ],
  };
}

function run(command: string, args: string[], options: RunOptions): Promise<RunResult> {
  let file = command;
  let argv = args;
  let isolated = false;
  if (options.isolation !== 'none') {
    if (unsafe()) {
      warnUnsafe();
    } else {
      isolated = true;
      ({ file, argv } = sandboxCommand(command, args, options.isolation));
    }
  }
  return new Promise((resolve) => {
    let output = '';
    const append = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-MAX_OUTPUT);
    };
    // 新しいプロセスグループで起動し、終了時とタイムアウトの時に、グループ全体を停止する
    const child = spawn(file, argv, {
      cwd: options.cwd,
      env: options.env,
      // 隔離する場合のみ、起動スクリプトの通知の fd を渡す
      stdio: isolated ? ['ignore', 'pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let notified = '';
    child.stdio[SANDBOX_READY_FD]?.on('data', (chunk: Buffer) => {
      notified = (notified + chunk.toString()).slice(0, SANDBOX_READY.length);
    });
    // グループ全体を停止し、グループを離脱した子孫がパイプを保持していても、猶予の後にパイプを閉じる
    // （子孫がパイプを保持していると close が発生せず、ビルドが停止するため）
    const stopGroup = () => {
      killGroup(child.pid);
      setTimeout(() => {
        for (const stream of child.stdio) stream?.destroy();
      }, PIPE_GRACE_MS).unref();
    };
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      stopGroup();
    }, TIMEOUT_MS);
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    const sandbox = (): SandboxState => {
      if (!isolated) return 'none';
      return notified === SANDBOX_READY ? 'ready' : 'failed';
    };
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: null, output: `${output}${error.message}`, sandbox: sandbox() });
    });
    child.on('exit', stopGroup);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      // タイムアウトで停止した場合と、それ以外のシグナル（メモリ不足など）を区別する
      let reason = '';
      if (timedOut) reason = `Did not finish within ${TIMEOUT_MS / 1000} seconds`;
      else if (signal) reason = `Terminated by signal ${signal}`;
      resolve({ code: timedOut ? null : code, output: reason ? `${output}\n${reason}` : output, sandbox: sandbox() });
    });
  });
}

/**
 * 隔離して実行したのに、起動スクリプトが通知を送らずに終了した場合に、誤りを投げる。終了コードによらず失敗とし、隔離のないツールの結果を
 * 受け入れない。終了コード125（起動スクリプトが隔離できない）の場合のみ、隔離を無効にする方法を加える。
 * 通知を送った後の終了コードは（exec の失敗を含め）ツールのものとして扱う
 */
function assertIsolated(prefix: string, result: RunResult): void {
  if (result.sandbox !== 'failed' || result.code === null) return;
  const hint = result.code === SANDBOX_UNAVAILABLE ? `\n${UNSAFE_HINT}` : '';
  throw new FigureError(
    `${prefix}\nThe isolation launcher exited before applying the restrictions (exit code ${result.code})\n${tail(result.output)}${hint}`,
  );
}

/** 種類ごとに1回だけ create を実行し、同じ Promise を返す（ビルドのプロセスごと） */
function oncePerKind<T>(results: Map<FigureKind, Promise<T>>, kind: FigureKind, create: () => Promise<T>): Promise<T> {
  let result = results.get(kind);
  if (!result) {
    result = create();
    results.set(kind, result);
  }
  return result;
}

/** ツールのバージョン。ビルドのプロセスごとに1回だけ取得する */
const toolVersions = new Map<FigureKind, Promise<string>>();

function toolVersion(kind: FigureKind): Promise<string> {
  return oncePerKind(toolVersions, kind, async () => {
    const cwd = tmpdir();
    const options: RunOptions = { cwd, env: toolEnv(cwd), isolation: 'none' };
    const firstLine = (result: RunResult) => (result.code === 0 ? result.output.split('\n')[0].trim() : 'unknown');
    if (kind === 'tikz') {
      const [lualatex, dvisvgm] = await Promise.all([run('lualatex', ['--version'], options), run('dvisvgm', ['--version'], options)]);
      return `${firstLine(lualatex)} / ${firstLine(dvisvgm)}`;
    }
    return firstLine(
      // 変換と同じく -I（隔離モード）で実行し、変換で使うPythonの環境のバージョンを得る
      await run(python(), ['-I', '-c', 'import sys, matplotlib; print(sys.version.split()[0], matplotlib.__version__)'], options),
    );
  });
}

/** 失敗したツールの出力のうち、原因の分かる末尾を返す */
function tail(output: string, lines = 30): string {
  return output.trim().split('\n').slice(-lines).join('\n');
}

/**
 * ツールのキャッシュ（フォントの一覧と表）の使い方。prepare はフレームワークの固定の図で準備する場合のみで、
 * preparedCache の中でのみ作る。科目の図（use）では読み取り専用とし、ほかの図に影響する改ざんを防ぐ
 */
interface ToolCache {
  dir: string;
  mode: 'prepare' | 'use';
}

/**
 * ツールの実行の設定。作業ディレクトリの読み書きと、キャッシュの読み取り（準備の場合のみ書き込みも）を許可し、
 * キャッシュの環境変数を加える。権限と環境変数を同じ場所で決め、食い違わないようにする
 */
function toolOptions(kind: FigureKind, work: string, cache: ToolCache): RunOptions {
  const prepare = cache.mode === 'prepare';
  let cacheEnv: Record<string, string>;
  if (kind === 'matplotlib') {
    cacheEnv = { MPLCONFIGDIR: cache.dir };
  } else {
    // luaotfload は書き込めるキャッシュのパスがないと終了するため、読み取り専用のキャッシュの後ろに作業ディレクトリを加える
    const own = join(work, 'texmf-var');
    cacheEnv = prepare ? { TEXMFVAR: cache.dir, TEXMFCACHE: cache.dir } : { TEXMFVAR: own, TEXMFCACHE: `${cache.dir}:${own}` };
  }
  return {
    cwd: work,
    env: toolEnv(work, cacheEnv),
    isolation: prepare ? { reads: [], writes: [work, cache.dir] } : { reads: [cache.dir], writes: [work] },
  };
}

async function renderTikz(source: string, sourcePath: string, work: string, cache: ToolCache): Promise<string> {
  writeFileSync(join(work, 'figure.tex'), TIKZ_PREAMBLE + source + TIKZ_END);
  const options = toolOptions('tikz', work, cache);
  const latexFailure = `${sourcePath}: Failed to convert the TikZ figure`;
  const latex = await run(
    'lualatex',
    ['-no-shell-escape', '--nosocket', '-interaction=nonstopmode', '-halt-on-error', 'figure.tex'],
    options,
  );
  assertIsolated(latexFailure, latex);
  if (latex.code !== 0) {
    const log = existsSync(join(work, 'figure.log')) ? readFileSync(join(work, 'figure.log'), 'utf8') : '';
    const errorLines = log.split('\n').filter((line, i, all) => line.startsWith('!') || all[i - 1]?.startsWith('!'));
    // ログの誤りの行がなければ、ツールの出力の末尾（タイムアウトや、ツールが見つからない場合の理由を含む）を表示する
    const detail = errorLines.length > 0 ? errorLines.join('\n') : tail(latex.code === null ? latex.output : log || latex.output);
    throw new FigureError(`${latexFailure}\n${detail}`);
  }
  const svgFailure = `${sourcePath}: Failed to convert the TikZ figure to SVG`;
  const svg = await run('dvisvgm', ['--pdf', '--no-fonts', '--exact-bbox', '-o', 'figure.svg', 'figure.pdf'], options);
  assertIsolated(svgFailure, svg);
  if (svg.code !== 0 || !existsSync(join(work, 'figure.svg'))) {
    throw new FigureError(`${svgFailure}\n${tail(svg.output)}`);
  }
  return readFileSync(join(work, 'figure.svg'), 'utf8');
}

async function renderMatplotlib(source: string, sourcePath: string, work: string, cache: ToolCache): Promise<string> {
  writeFileSync(join(work, 'runner.py'), MATPLOTLIB_RUNNER);
  writeFileSync(join(work, 'figure.py'), source);
  const failure = `${sourcePath}: Failed to convert the matplotlib figure`;
  const result = await run(python(), ['-I', 'runner.py', 'figure.py', 'figure.svg'], toolOptions('matplotlib', work, cache));
  assertIsolated(failure, result);
  if (result.code !== 0 || !existsSync(join(work, 'figure.svg'))) {
    throw new FigureError(`${failure}\n${tail(result.output)}`);
  }
  return readFileSync(join(work, 'figure.svg'), 'utf8');
}

export interface RenderOptions {
  /** 変換の結果を保存するディレクトリ */
  cacheDir: string;
}

/**
 * 変換処理のファイル（このモジュール、キャッシュの前に適用する svg.ts、隔離の起動スクリプト、準備の固定の図）の内容。
 * ツールの引数や前文、実行用スクリプトを変えたときにキャッシュを無効にするため、キーに含める
 */
/** このモジュールと同じディレクトリのファイルの内容 */
const readSibling = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

const CONVERTER_SOURCE = ['./render.ts', './svg.ts', './sandbox.py', './preparation/figure.tex', './preparation/figure.py']
  .map(readSibling)
  .join('\0');

/**
 * ツールのキャッシュを準備する固定の図（preparation/）。TikZ は日本語と数式を含め、科目の図でよく使うフォントの表を作る。
 * matplotlib のフォントの一覧は図の内容によらず作られ、固定の図は日本語と数式を描けることのみを確認する。
 * 日本語を含むため、文字列リテラルではなくファイルに置く（tests/unit/messages.test.ts）
 */
const PREPARATION_SOURCES: Record<FigureKind, string> = {
  tikz: readSibling('./preparation/figure.tex'),
  matplotlib: readSibling('./preparation/figure.py'),
};

/** 削除に失敗しても、変換の結果（元の誤り）を置き換えないよう、警告に留める */
function removeQuietly(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 2 });
  } catch (error) {
    console.warn(`[oslaf] Could not remove ${path}: ${(error as Error).message}`);
  }
}

/** ビルドのプロセスのツールのキャッシュの親ディレクトリ。プロセスの終了時に削除する */
let toolCacheRoot: string | undefined;
function cacheRoot(): string {
  if (!toolCacheRoot) {
    const root = mkdtempSync(join(tmpdir(), 'oslaf-tool-cache-'));
    toolCacheRoot = root;
    process.once('exit', () => removeQuietly(root));
  }
  return toolCacheRoot;
}

const renderers = { tikz: renderTikz, matplotlib: renderMatplotlib } as const;

/** 一時ディレクトリで変換し、ディレクトリを削除する */
async function renderIn(kind: FigureKind, source: string, sourcePath: string, cache: ToolCache): Promise<string> {
  const work = mkdtempSync(join(tmpdir(), 'oslaf-figure-'));
  try {
    return await renderers[kind](source, sourcePath, work, cache);
  } finally {
    removeQuietly(work);
  }
}

/** 種類ごとのツールのキャッシュ。ビルドのプロセスごとに1回だけ、固定の図で準備する */
const toolCaches = new Map<FigureKind, Promise<string>>();

/** 準備の失敗は、変換しようとした図の失敗として、図のソースのパスを付けて表示する */
async function preparedCacheFor(kind: FigureKind, sourcePath: string): Promise<string> {
  try {
    return await preparedCache(kind);
  } catch (error) {
    if (!(error instanceof FigureError)) throw error;
    throw new FigureError(`${sourcePath}: ${error.message}`);
  }
}

function preparedCache(kind: FigureKind): Promise<string> {
  return oncePerKind(toolCaches, kind, async () => {
    const dir = join(cacheRoot(), kind);
    mkdirSync(dir, { recursive: true });
    try {
      await renderIn(kind, PREPARATION_SOURCES[kind], `(preparation for ${kind} figures)`, { dir, mode: 'prepare' });
    } catch (error) {
      if (!(error instanceof FigureError)) throw error;
      throw new FigureError(`Failed to prepare the font cache for ${kind} figures\n${error.message}`);
    }
    return dir;
  });
}

/** 同時に実行する変換の数の上限。図の多い教材で lualatex が多数同時に起動しないようにする */
const MAX_CONCURRENT = Math.max(1, availableParallelism());
let running = 0;
const waiting: (() => void)[] = [];

async function withLimit<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve));
  running += 1;
  try {
    return await task();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

/** 図のソースをSVGに変換する。<svg から始まり、色とIDは加工前（transformSvg を通す前）のもの */
export async function renderFigure(sourcePath: string, options: RenderOptions): Promise<string> {
  const kind = figureKind(sourcePath);
  if (!kind) throw new FigureError(`${sourcePath}: The figure source must have the extension .tex or .py`);
  let source: string;
  try {
    source = readFileSync(sourcePath, 'utf8');
  } catch (error) {
    throw new FigureError(`${sourcePath}: Cannot read the figure source (${(error as Error).message})`);
  }

  const key = createHash('sha256')
    // 隔離せずに変換した結果（OSLAF_UNSAFE_FIGURES=1）を、隔離するビルドで再利用しない
    .update(JSON.stringify([kind, source, CONVERTER_SOURCE, await toolVersion(kind), unsafe()]))
    .digest('hex');
  const cached = join(options.cacheDir, `${key}.svg`);
  if (existsSync(cached)) return readFileSync(cached, 'utf8');

  // 図のソースは1ファイルで完結させるため、一時ディレクトリで変換する
  const svg = await withLimit(async () => {
    const dir = await preparedCacheFor(kind, sourcePath);
    return stripProlog(await renderIn(kind, source, sourcePath, { dir, mode: 'use' }));
  });
  if (!svg.startsWith('<svg')) throw new FigureError(`${sourcePath}: The conversion result is not SVG`);
  try {
    mkdirSync(options.cacheDir, { recursive: true });
    const partial = `${cached}.${process.pid}.tmp`;
    writeFileSync(partial, svg);
    renameSync(partial, cached);
  } catch (error) {
    throw new FigureError(
      `${sourcePath}: Cannot save the conversion result to the cache (${options.cacheDir}) (${(error as Error).message})`,
    );
  }
  return svg;
}
