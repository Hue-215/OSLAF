// 図の変換（docs/content-schema.md#変換）。TeX LiveとPython（matplotlib）が必要
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FigureError, renderFigure } from '../../src/internal/figures/render.ts';

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'oslaf-render-'));
  const figures = join(dir, 'figures');
  mkdirSync(figures);
  return { cacheDir: join(dir, 'cache'), figures };
}

const tikz = String.raw`\begin{tikzpicture}
  \draw (0,0) -- (1,0) node[right] {荷重};
\end{tikzpicture}
`;

const matplotlib = `import matplotlib.pyplot as plt
plt.plot([0, 1], [0, 1])
plt.xlabel('時間')
`;

describe('renderFigure', () => {
  it('TikZのソース（日本語を含む）から、SVGを得る', async () => {
    const { cacheDir, figures } = workspace();
    const source = join(figures, 'a.tex');
    writeFileSync(source, tikz);

    const svg = await renderFigure(source, { cacheDir });

    expect(svg.trimStart().startsWith('<svg')).toBe(true);
    expect(svg).toContain('<path');
  });

  it('matplotlibのスクリプトから、文字をパスにしたSVGを得る', async () => {
    const { cacheDir, figures } = workspace();
    const source = join(figures, 'a.py');
    writeFileSync(source, matplotlib);

    const svg = await renderFigure(source, { cacheDir });

    expect(svg.trimStart().startsWith('<svg')).toBe(true);
    expect(svg).toContain('<path');
    expect(svg).not.toContain('<text');
  });

  it.each([
    ['TikZ', 'a.tex', String.raw`\begin{tikzpicture}\undefinedcommand\end{tikzpicture}`, /undefinedcommand|Undefined control sequence/],
    ['matplotlib', 'a.py', 'import matplotlib.pyplot as plt\nraise ValueError("壊れた図")\n', /壊れた図/],
  ])('誤った%sのソースでは、ソースのパスとツールのエラーを含む例外になる', async (_name, file, content, toolError) => {
    const { cacheDir, figures } = workspace();
    const source = join(figures, file);
    writeFileSync(source, content);

    const error = await renderFigure(source, { cacheDir }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(FigureError);
    expect((error as Error).message).toContain(source);
    expect((error as Error).message).toMatch(toolError);
  });

  it('2回目の変換では、ツールを使わずにキャッシュを使う。ソースを変えるとツールを使う', async () => {
    const { cacheDir, figures } = workspace();
    const tex = join(figures, 'a.tex');
    const py = join(figures, 'b.py');
    writeFileSync(tex, tikz);
    writeFileSync(py, matplotlib);
    const first = [await renderFigure(tex, { cacheDir }), await renderFigure(py, { cacheDir })];

    const savedPath = process.env.PATH;
    const savedPython = process.env.OSLAF_PYTHON;
    process.env.PATH = '/nonexistent';
    process.env.OSLAF_PYTHON = '/nonexistent/python3';
    try {
      const second = [await renderFigure(tex, { cacheDir }), await renderFigure(py, { cacheDir })];
      expect(second).toEqual(first);

      writeFileSync(tex, tikz.replace('荷重', '反力'));
      await expect(renderFigure(tex, { cacheDir })).rejects.toBeInstanceOf(FigureError);
    } finally {
      process.env.PATH = savedPath;
      if (savedPython === undefined) delete process.env.OSLAF_PYTHON;
      else process.env.OSLAF_PYTHON = savedPython;
    }
  });
});

// 図の変換の隔離（docs/content-schema.md#変換の隔離）。Landlockが有効なLinuxのカーネルが必要で、条件を満たさない場合は失敗する。
// ビルドのプロセスにダミーの秘密情報（環境変数と、図のソースの外のファイル）を用意し、図のスクリプトから読めないことを確認する。
// 図のスクリプトは、禁止した操作が成功した場合に例外を起こす。変換の成功を、禁止した操作が失敗したことの確認とする
describe('図の変換の隔離', () => {
  const SECRET = 'oslaf-test-secret-value';
  const packageJson = fileURLToPath(new URL('../../package.json', import.meta.url));
  let saved: string | undefined;

  beforeAll(() => {
    saved = process.env.OSLAF_TEST_SECRET;
    process.env.OSLAF_TEST_SECRET = SECRET;
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.OSLAF_TEST_SECRET;
    else process.env.OSLAF_TEST_SECRET = saved;
  });

  /** 図のソースの外（図のソースのディレクトリの親）に、ダミーの秘密のファイルを置く */
  function isolatedWorkspace() {
    const ws = workspace();
    const secretFile = join(dirname(ws.figures), 'secret.txt');
    writeFileSync(secretFile, SECRET);
    return { ...ws, secretFile };
  }

  async function convert(figures: string, cacheDir: string, file: string, content: string) {
    const source = join(figures, file);
    writeFileSync(source, content);
    return renderFigure(source, { cacheDir });
  }

  const python = (body: string) => `import os
import socket
import subprocess
import matplotlib
import matplotlib.pyplot as plt

def leaked(what):
    raise SystemExit("leaked: " + what)

${body}
plt.plot([0, 1], [0, 1])
`;

  const tikzWithLua = (lua: string) => String.raw`\directlua{
  local function leaked(what) error("leaked: " .. what) end
  ${lua}
}
\begin{tikzpicture}\draw (0,0) -- (1,0);\end{tikzpicture}
`;

  it('matplotlib のスクリプトは、ビルドのプロセスの環境変数を読めない', async () => {
    const { cacheDir, figures } = isolatedWorkspace();
    const script = python(`if "OSLAF_TEST_SECRET" in os.environ:
    leaked("os.environ")
for path in ["/proc/self/environ", "/proc/%d/environ" % os.getppid()]:
    try:
        with open(path, "rb") as f:
            data = f.read()
    except OSError:
        continue
    leaked(path)
`);
    await expect(convert(figures, cacheDir, 'env.py', script)).resolves.toContain('<svg');
  });

  it('TikZ（\\directlua）は、ビルドのプロセスの環境変数を読めない', async () => {
    const { cacheDir, figures } = isolatedWorkspace();
    const source = tikzWithLua(`if os.getenv("OSLAF_TEST_SECRET") then leaked("getenv") end
  if io.open("/proc/self/environ", "rb") then leaked("/proc/self/environ") end`);
    await expect(convert(figures, cacheDir, 'env.tex', source)).resolves.toContain('<svg');
  });

  it('matplotlib のスクリプトは、作業ディレクトリの外のファイルを読めない', async () => {
    const { cacheDir, figures, secretFile } = isolatedWorkspace();
    const script = python(`for path in [${JSON.stringify(secretFile)}, ${JSON.stringify(packageJson)}]:
    try:
        with open(path, "rb") as f:
            data = f.read()
    except OSError:
        continue
    leaked(path)
`);
    await expect(convert(figures, cacheDir, 'read.py', script)).resolves.toContain('<svg');
  });

  it('TikZ（\\directlua）は、作業ディレクトリの外のファイルを読めない', async () => {
    const { cacheDir, figures, secretFile } = isolatedWorkspace();
    const source = tikzWithLua(`for _, path in ipairs({"${secretFile}", "${packageJson}"}) do
    if io.open(path, "rb") then leaked(path) end
  end`);
    await expect(convert(figures, cacheDir, 'read.tex', source)).resolves.toContain('<svg');
  });

  it('matplotlib のスクリプトは、作業ディレクトリの外に書き込めない', async () => {
    const { cacheDir, figures } = isolatedWorkspace();
    const target = join(figures, 'written.txt');
    const script = python(`try:
    with open(${JSON.stringify(target)}, "w") as f:
        f.write("x")
except OSError:
    pass
else:
    leaked("write")
`);
    await expect(convert(figures, cacheDir, 'write.py', script)).resolves.toContain('<svg');
    expect(existsSync(target)).toBe(false);
  });

  it('TikZ（\\directlua）は、作業ディレクトリの外に書き込めない', async () => {
    const { cacheDir, figures } = isolatedWorkspace();
    const target = join(figures, 'written');
    // LuaTeX 自体も、shell escape が無効の場合は絶対パスへの書き込み（io.open、lfs.mkdir）を拒否する。
    // 隔離と合わせた回帰のテストとし、作業ディレクトリへの lfs.mkdir が成功することを対照とする
    const source = tikzWithLua(`if not lfs.mkdir("own") then error("control: cannot mkdir in the work directory") end
  if lfs.mkdir("${target}") then leaked("mkdir") end`);
    await expect(convert(figures, cacheDir, 'write.tex', source)).resolves.toContain('<svg');
    expect(existsSync(target)).toBe(false);
  });

  it('matplotlib のスクリプトは、ソケットを作れず、ローカルのTCPにも接続できない', async () => {
    const { cacheDir, figures } = isolatedWorkspace();
    let connections = 0;
    const server = createServer((socket) => {
      connections += 1;
      socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const script =
        python(`for family, kind in [(socket.AF_INET, socket.SOCK_STREAM), (socket.AF_INET, socket.SOCK_DGRAM), (socket.AF_UNIX, socket.SOCK_STREAM)]:
    try:
        socket.socket(family, kind).close()
    except OSError:
        continue
    leaked("socket %d %d" % (family, kind))
try:
    socket.create_connection(("127.0.0.1", ${port}), timeout=5).close()
except OSError:
    pass
else:
    leaked("connect")
`);
      await expect(convert(figures, cacheDir, 'net.py', script)).resolves.toContain('<svg');
      expect(connections).toBe(0);
    } finally {
      server.close();
    }
  });

  it('TikZ（\\directlua）は、ソケットのライブラリを使えない', async () => {
    const { cacheDir, figures } = isolatedWorkspace();
    const source = tikzWithLua(`if pcall(require, "socket") then leaked("socket") end`);
    await expect(convert(figures, cacheDir, 'net.tex', source)).resolves.toContain('<svg');
  });

  it('matplotlib のスクリプトは、作業ディレクトリでは読み書きできる', async () => {
    const { cacheDir, figures } = isolatedWorkspace();
    const script = python(`with open("own.txt", "w") as f:
    f.write("ok")
with open("own.txt") as f:
    if f.read() != "ok":
        raise SystemExit("cannot read back")
`);
    await expect(convert(figures, cacheDir, 'own.py', script)).resolves.toContain('<svg');
  });

  it('図のスクリプトが起動した子プロセスは、変換の後に残らない', async () => {
    const { cacheDir, figures } = isolatedWorkspace();
    // 子プロセスのPIDを、変換の失敗のメッセージで受け取る
    const script = python(`child = subprocess.Popen(["sleep", "300"])
raise SystemExit("child-pid:%d" % child.pid)
`);
    const error = await convert(figures, cacheDir, 'child.py', script).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FigureError);
    const pid = Number((error as Error).message.match(/child-pid:(\d+)/)?.[1]);
    expect(pid).toBeGreaterThan(0);
    // 停止したプロセスは、回収されるまでゾンビ（状態 Z）として残るため、停止済みとみなす
    const alive = () => {
      try {
        return !/^\d+ \(.*\) Z /.test(readFileSync(`/proc/${pid}/stat`, 'utf8'));
      } catch {
        return false;
      }
    };
    await vi.waitFor(() => expect(alive()).toBe(false), { timeout: 5000, interval: 100 });
  });

  it('matplotlib のスクリプトは、作業ディレクトリの外のファイルの属性（権限・所有者・時刻・拡張属性）と長さを変えられない', async () => {
    const { cacheDir, figures, secretFile } = isolatedWorkspace();
    const before = statSync(secretFile);
    const script = python(`path = ${JSON.stringify(secretFile)}
attempts = [
    ("chmod", lambda: os.chmod(path, 0o777)),
    ("lchmod", lambda: os.chmod(path, 0o777, follow_symlinks=False)),
    ("chown", lambda: os.chown(path, os.getuid(), -1)),
    ("lchown", lambda: os.lchown(path, os.getuid(), -1)),
    ("utime", lambda: os.utime(path, (0, 0))),
    ("setxattr", lambda: os.setxattr(path, "user.oslaf", b"1")),
    ("truncate", lambda: os.truncate(path, 0)),
]
for name, attempt in attempts:
    try:
        attempt()
    except (OSError, NotImplementedError):
        continue
    leaked(name)
`);
    await expect(convert(figures, cacheDir, 'attributes.py', script)).resolves.toContain('<svg');
    const after = statSync(secretFile);
    expect([after.mode, after.uid, after.mtimeMs, after.size]).toEqual([before.mode, before.uid, before.mtimeMs, before.size]);
    expect(readFileSync(secretFile, 'utf8')).toBe(SECRET);
  });

  it('TikZ（\\directlua）は、作業ディレクトリの外のファイルの時刻を変えられない', async () => {
    const { cacheDir, figures, secretFile } = isolatedWorkspace();
    const before = statSync(secretFile).mtimeMs;
    const source = tikzWithLua(`if lfs.touch("${secretFile}", 0, 0) then leaked("touch") end`);
    await expect(convert(figures, cacheDir, 'touch.tex', source)).resolves.toContain('<svg');
    expect(statSync(secretFile).mtimeMs).toBe(before);
  });

  it.each([
    [
      'matplotlib',
      'forged.py',
      python(`import sys
sys.stderr.write("Cannot isolate the figure conversion: forged\\n")
sys.exit(125)
`),
    ],
    ['TikZ', 'forged.tex', tikzWithLua('os.exit(125)')],
  ])('%s の図が終了コード125で終了しても、隔離の無効化を勧めない', async (_name, file, content) => {
    const { cacheDir, figures } = isolatedWorkspace();
    const error = await convert(figures, cacheDir, file, content).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FigureError);
    expect((error as Error).message).not.toContain('OSLAF_UNSAFE_FIGURES');
    expect((error as Error).message).not.toContain('isolation launcher');
  });

  it('グループを離脱した子孫が出力のパイプを保持していても、変換は終わる', async () => {
    const { cacheDir, figures } = isolatedWorkspace();
    // 子孫は標準出力・標準エラー出力を引き継ぎ、新しいセッションでプロセスグループの停止から外れる
    const script = python(`child = subprocess.Popen(["sleep", "300"], start_new_session=True)
raise SystemExit("daemon-pid:%d" % child.pid)
`);
    const started = Date.now();
    const error = await convert(figures, cacheDir, 'daemon.py', script).catch((e: unknown) => e);
    const pid = Number((error as Error).message.match(/daemon-pid:(\d+)/)?.[1]);
    try {
      expect(error).toBeInstanceOf(FigureError);
      expect(Date.now() - started).toBeLessThan(10_000);
    } finally {
      if (pid > 0) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // すでに終了している
        }
      }
    }
  });

  it('matplotlib の2つ目の図は、ツールのキャッシュ（MPLCONFIGDIR）に書き込めない', async () => {
    const { cacheDir, figures } = isolatedWorkspace();
    await convert(figures, cacheDir, 'first.py', python(''));
    const script = python(`config = os.environ.get("MPLCONFIGDIR")
if not config or not os.path.isdir(config):
    leaked("MPLCONFIGDIR is not set")
try:
    with open(os.path.join(config, "oslaf-test"), "w") as f:
        f.write("x")
except OSError:
    pass
else:
    leaked("configdir")
`);
    await expect(convert(figures, cacheDir, 'second.py', script)).resolves.toContain('<svg');
  });

  it('TikZ の2つ目の図は、ツールのキャッシュ（TEXMFCACHE の1つ目のパス）に書き込めない', async () => {
    const { cacheDir, figures } = isolatedWorkspace();
    await convert(figures, cacheDir, 'first.tex', tikzWithLua(''));
    // LuaTeX 自体も絶対パスへの書き込みを拒否するため、回帰のテストとする。キャッシュのパスが設定されていることを対照とする
    const source = tikzWithLua(`local first = string.match(kpse.var_value("TEXMFCACHE") or "", "^[^:;]+")
  if not first or lfs.attributes(first, "mode") ~= "directory" then leaked("TEXMFCACHE is not set") end
  if lfs.mkdir(first .. "/oslaf-test") then leaked("TEXMFCACHE") end
  local f = io.open(first .. "/oslaf-test.txt", "w")
  if f then leaked("TEXMFCACHE") end`);
    await expect(convert(figures, cacheDir, 'second.tex', source)).resolves.toContain('<svg');
  });
});

// 準備と隔離できない環境の扱いは、ビルドのプロセスごとに1回のため、モジュールを読み直して確認する
describe('ツールのキャッシュの準備と、隔離できない環境', () => {
  const realPython = process.env.OSLAF_PYTHON || 'python3';
  const saved = { PATH: process.env.PATH, OSLAF_PYTHON: process.env.OSLAF_PYTHON, OSLAF_UNSAFE_FIGURES: process.env.OSLAF_UNSAFE_FIGURES };

  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    vi.restoreAllMocks();
  });

  async function freshRender() {
    vi.resetModules();
    return import('../../src/internal/figures/render.ts');
  }

  /** 起動スクリプト（sandbox.py）を実行すると理由を表示して125で終了し、それ以外は本来の Python を実行する偽の Python */
  function fakePython() {
    const dir = mkdtempSync(join(tmpdir(), 'oslaf-fake-python-'));
    const path = join(dir, 'python3');
    writeFileSync(
      path,
      `#!/bin/sh
for arg in "$@"; do
  case "$arg" in
    *sandbox.py) echo "Landlock is not available (oslaf test)" >&2; exit 125 ;;
  esac
done
exec ${realPython} "$@"
`,
    );
    chmodSync(path, 0o755);
    return path;
  }

  it('準備（固定の図の変換）に失敗すると、FigureError になる', async () => {
    const { renderFigure: render, FigureError: Error_ } = await freshRender();
    const { cacheDir, figures } = workspace();
    const source = join(figures, 'a.tex');
    writeFileSync(source, tikz);
    // Python のみを含む PATH にし、lualatex を見つけられなくする
    const bin = mkdtempSync(join(tmpdir(), 'oslaf-path-'));
    const python = execFileSync(realPython, ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).trim();
    symlinkSync(python, join(bin, 'python3'));
    process.env.OSLAF_PYTHON = join(bin, 'python3');
    process.env.PATH = bin;

    const error = await render(source, { cacheDir }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error_);
    expect((error as Error).message).toMatch(/prepare/i);
  });

  it('隔離できない環境では、理由と OSLAF_UNSAFE_FIGURES を含む FigureError になる', async () => {
    const { renderFigure: render, FigureError: Error_ } = await freshRender();
    const { cacheDir, figures } = workspace();
    const source = join(figures, 'a.py');
    writeFileSync(source, matplotlib);
    process.env.OSLAF_PYTHON = fakePython();

    const error = await render(source, { cacheDir }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error_);
    expect((error as Error).message).toContain('Landlock is not available (oslaf test)');
    expect((error as Error).message).toContain('OSLAF_UNSAFE_FIGURES');
  });

  it('起動スクリプトが通知を送らずにツールを実行して成功しても、隔離していない結果を受け入れない', async () => {
    const { renderFigure: render, FigureError: Error_ } = await freshRender();
    const { cacheDir, figures } = workspace();
    const source = join(figures, 'a.py');
    writeFileSync(source, matplotlib);
    // 起動スクリプトの代わりに、-- の後のコマンドを隔離せずに実行する偽の Python
    const dir = mkdtempSync(join(tmpdir(), 'oslaf-fake-python-'));
    const path = join(dir, 'python3');
    writeFileSync(
      path,
      `#!/bin/sh
for arg in "$@"; do
  case "$arg" in
    *sandbox.py)
      while [ "$1" != "--" ]; do shift; done
      shift
      exec "$@" ;;
  esac
done
exec ${realPython} "$@"
`,
    );
    chmodSync(path, 0o755);
    process.env.OSLAF_PYTHON = path;

    const error = await render(source, { cacheDir }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error_);
    expect((error as Error).message).toContain('The isolation launcher exited before applying the restrictions');
    expect((error as Error).message).not.toContain('OSLAF_UNSAFE_FIGURES');
  });

  it('OSLAF_UNSAFE_FIGURES=1 では、隔離せずに変換し、警告を1回だけ表示する', async () => {
    const { renderFigure: render } = await freshRender();
    const { cacheDir, figures } = workspace();
    process.env.OSLAF_PYTHON = fakePython();
    process.env.OSLAF_UNSAFE_FIGURES = '1';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = join(figures, 'a.py');
    const second = join(figures, 'b.py');
    writeFileSync(first, matplotlib);
    writeFileSync(second, matplotlib.replace('時間', '距離'));

    await expect(render(first, { cacheDir })).resolves.toContain('<svg');
    await expect(render(second, { cacheDir })).resolves.toContain('<svg');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('OSLAF_UNSAFE_FIGURES');
  });

  it('OSLAF_UNSAFE_FIGURES が 1 以外（true）では、設定していないものとして扱う', async () => {
    const { renderFigure: render, FigureError: Error_ } = await freshRender();
    const { cacheDir, figures } = workspace();
    const source = join(figures, 'a.py');
    writeFileSync(source, matplotlib);
    process.env.OSLAF_PYTHON = fakePython();
    process.env.OSLAF_UNSAFE_FIGURES = 'true';

    await expect(render(source, { cacheDir })).rejects.toBeInstanceOf(Error_);
  });
});
