// 図のソース（TikZ・matplotlib）をSVGに変換する（docs/content-schema.md#変換）。
// 結果はキャッシュに保存し、ソース・変換処理・ツールのバージョンが同じなら再利用する
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs';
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
  ({ '.tex': 'tikz', '.py': 'matplotlib' } as const)[extname(path).toLowerCase() as '.tex' | '.py'];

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

interface RunResult {
  code: number | null;
  output: string;
}

/** 1つの図の変換の時間の上限。無限ループや入力待ちでビルドが止まらないようにする */
const TIMEOUT_MS = 120_000;
/** 保持するツールの出力の上限（文字数）。末尾を残す */
const MAX_OUTPUT = 200_000;

function run(command: string, args: string[], cwd: string): Promise<RunResult> {
  return new Promise((resolve) => {
    let output = '';
    const append = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-MAX_OUTPUT);
    };
    const child = spawn(command, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT_MS });
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.on('error', (error) => resolve({ code: null, output: `${output}${error.message}` }));
    child.on('close', (code, signal) => {
      // spawn の timeout で停止した場合は killed が true になる。それ以外のシグナル（メモリ不足など）と区別する
      let reason = '';
      if (child.killed) reason = `Did not finish within ${TIMEOUT_MS / 1000} seconds`;
      else if (signal) reason = `Terminated by signal ${signal}`;
      resolve({ code, output: reason ? `${output}\n${reason}` : output });
    });
  });
}

const python = () => process.env.OSLAF_PYTHON || 'python3';

/** ツールのバージョン。ビルドのプロセスごとに1回だけ取得する */
const toolVersions = new Map<FigureKind, Promise<string>>();

function toolVersion(kind: FigureKind): Promise<string> {
  let version = toolVersions.get(kind);
  if (!version) {
    version = (async () => {
      const cwd = tmpdir();
      const firstLine = (result: RunResult) => (result.code === 0 ? result.output.split('\n')[0].trim() : 'unknown');
      if (kind === 'tikz') {
        const [lualatex, dvisvgm] = await Promise.all([run('lualatex', ['--version'], cwd), run('dvisvgm', ['--version'], cwd)]);
        return `${firstLine(lualatex)} / ${firstLine(dvisvgm)}`;
      }
      return firstLine(
        // 変換と同じく -I（隔離モード）で実行し、変換で使うPythonの環境のバージョンを得る
        await run(python(), ['-I', '-c', 'import sys, matplotlib; print(sys.version.split()[0], matplotlib.__version__)'], cwd),
      );
    })();
    toolVersions.set(kind, version);
  }
  return version;
}

/** 失敗したツールの出力のうち、原因の分かる末尾を返す */
function tail(output: string, lines = 30): string {
  return output.trim().split('\n').slice(-lines).join('\n');
}

async function renderTikz(source: string, sourcePath: string, work: string): Promise<string> {
  writeFileSync(join(work, 'figure.tex'), TIKZ_PREAMBLE + source + TIKZ_END);
  const latex = await run('lualatex', ['-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error', 'figure.tex'], work);
  if (latex.code !== 0) {
    const log = existsSync(join(work, 'figure.log')) ? readFileSync(join(work, 'figure.log'), 'utf8') : '';
    const errorLines = log.split('\n').filter((line, i, all) => line.startsWith('!') || all[i - 1]?.startsWith('!'));
    // ログの誤りの行がなければ、ツールの出力の末尾（時間切れや、ツールが見つからない場合の理由を含む）を表示する
    const detail = errorLines.length > 0 ? errorLines.join('\n') : tail(latex.code === null ? latex.output : log || latex.output);
    throw new FigureError(`${sourcePath}: Failed to convert the TikZ figure\n${detail}`);
  }
  const svg = await run('dvisvgm', ['--pdf', '--no-fonts', '--exact-bbox', '-o', 'figure.svg', 'figure.pdf'], work);
  if (svg.code !== 0 || !existsSync(join(work, 'figure.svg'))) {
    throw new FigureError(`${sourcePath}: Failed to convert the TikZ figure to SVG\n${tail(svg.output)}`);
  }
  return readFileSync(join(work, 'figure.svg'), 'utf8');
}

async function renderMatplotlib(source: string, sourcePath: string, work: string): Promise<string> {
  writeFileSync(join(work, 'runner.py'), MATPLOTLIB_RUNNER);
  writeFileSync(join(work, 'figure.py'), source);
  const result = await run(python(), ['-I', 'runner.py', 'figure.py', 'figure.svg'], work);
  if (result.code !== 0 || !existsSync(join(work, 'figure.svg'))) {
    throw new FigureError(`${sourcePath}: Failed to convert the matplotlib figure\n${tail(result.output)}`);
  }
  return readFileSync(join(work, 'figure.svg'), 'utf8');
}

export interface RenderOptions {
  /** 変換の結果を保存するディレクトリ */
  cacheDir: string;
}

/**
 * 変換処理のファイル（このモジュールと、キャッシュの前に適用する svg.ts）の内容。
 * ツールの引数や前文、実行用スクリプトを変えたときにキャッシュを無効にするため、キーに含める
 */
const CONVERTER_SOURCE = ['./render.ts', './svg.ts']
  .map((path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8'))
  .join('\0');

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
    .update(JSON.stringify([kind, source, CONVERTER_SOURCE, await toolVersion(kind)]))
    .digest('hex');
  const cached = join(options.cacheDir, `${key}.svg`);
  if (existsSync(cached)) return readFileSync(cached, 'utf8');

  // 図のソースは1ファイルで完結させるため、一時ディレクトリで変換する
  const svg = await withLimit(async () => {
    const work = mkdtempSync(join(tmpdir(), 'oslaf-figure-'));
    try {
      return stripProlog(
        kind === 'tikz' ? await renderTikz(source, sourcePath, work) : await renderMatplotlib(source, sourcePath, work),
      );
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
  if (!svg.startsWith('<svg')) throw new FigureError(`${sourcePath}: The conversion result is not SVG`);
  try {
    mkdirSync(options.cacheDir, { recursive: true });
    const partial = `${cached}.${process.pid}.tmp`;
    writeFileSync(partial, svg);
    renameSync(partial, cached);
  } catch (error) {
    throw new FigureError(`${sourcePath}: Cannot save the conversion result to the cache (${options.cacheDir}) (${(error as Error).message})`);
  }
  return svg;
}
