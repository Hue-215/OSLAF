// 図の変換と、Typst の変換の制限（docs/content-schema.md#図の変換、docs/content-schema.md#変換の制限）
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectedFailures } from '../../src/internal/errors.ts';
import { FigureError, renderFigure } from '../../src/internal/figures/render.ts';
import { cached, limits } from '../../src/internal/typst/compiler.ts';

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'oslaf-render-'));
  const figures = join(dir, 'figures');
  mkdirSync(figures);
  return { cacheDir: join(dir, 'cache'), figures };
}

/** 図のソースを書いて変換し、結果か例外を返す */
async function render(content: string, name = 'a.typ') {
  const { cacheDir, figures } = workspace();
  const source = join(figures, name);
  writeFileSync(source, content);
  const result = await renderFigure(source, { cacheDir }).then(
    (svg) => ({ svg, error: undefined }),
    (error: unknown) => ({ svg: undefined, error }),
  );
  return { ...result, source, cacheDir };
}

/** FigureError のメッセージ。FigureError でなければテストを失敗させる */
function figureMessage(error: unknown): string {
  expect(error).toBeInstanceOf(FigureError);
  return (error as FigureError).message;
}

afterEach(() => {
  limits.timeoutMs = 60_000;
  vi.restoreAllMocks();
});

describe('renderFigure', () => {
  it.each([
    ['CeTZ', '#import "@preview/cetz:0.5.3"\n#cetz.canvas({ import cetz.draw: *; circle((0, 0)); content((0, -1.5), [荷重]) })'],
    ['lilaq', '#import "@preview/lilaq:0.6.0" as lq\n#lq.diagram(xlabel: [時間], lq.plot((0, 1, 2), (0, 1, 0)))'],
    [
      'fletcher',
      '#import "@preview/fletcher:0.6.0" as fletcher: diagram, edge, node\n#diagram(node((0, 0), [関数]), edge("->"), node((1, 0), [導関数]))',
    ],
  ])('%sの図（日本語を含む）から、文字をパスにしたSVGを得る', async (_name, content) => {
    const { svg, error } = await render(content);

    expect(error).toBeUndefined();
    expect(svg?.startsWith('<svg')).toBe(true);
    expect(svg).toContain('<path');
    expect(svg).not.toContain('<text');
  });

  it('誤ったソースでは、ソースのパス、Typst のエラー、行と列を含む例外になる', async () => {
    const { error, source } = await render('#let x = 1\n#undefined-function()\n');

    const message = figureMessage(error);
    expect(message).toContain(source);
    expect(message).toMatch(/unknown variable: undefined-function/);
    expect(message).toContain('(line 2, column 2)');
  });

  it('複数のページになる図は、誤りになる', async () => {
    const { error } = await render('a\n#pagebreak()\nb\n');

    expect(figureMessage(error)).toContain('The figure must be a single page (it has 2 pages)');
  });

  it('拡張子が .typ でない図は、誤りになる', async () => {
    const { error } = await render('a', 'a.tex');

    expect(figureMessage(error)).toContain('The figure source must have the extension .typ');
  });

  it('2回目の変換では、キャッシュを使う。ソースを変えると変換し直す', async () => {
    const { svg, source, cacheDir } = await render('#box(width: 1cm, height: 1cm, fill: black)');
    expect(readdirSync(cacheDir)).toHaveLength(1);

    expect(await renderFigure(source, { cacheDir })).toBe(svg);
    expect(readdirSync(cacheDir)).toHaveLength(1);

    writeFileSync(source, '#box(width: 2cm, height: 1cm, fill: black)');
    expect(await renderFigure(source, { cacheDir })).not.toBe(svg);
    expect(readdirSync(cacheDir)).toHaveLength(2);
  });

  it('前文で、lilaq のグリッド線を不透明度30%の黒にする', async () => {
    const { svg } = await render('#import "@preview/lilaq:0.6.0" as lq\n#lq.diagram(lq.plot((0, 1), (0, 1)))');

    expect(svg).toContain('#0000004c');
    expect(svg).not.toContain('#cccccc');
  });
});

describe('cached', () => {
  it('同じソースを並行して変換しても、キャッシュの保存が衝突しない（同じMDXの同じ数式など）', async () => {
    const cacheDir = join(mkdtempSync(join(tmpdir(), 'oslaf-cache-')), 'cache');
    const outputs = await Promise.all(
      Array.from({ length: 5 }, () => cached({ cacheDir }, 'math-inline', 'x', 'converter', async () => '<math></math>')),
    );
    expect(outputs).toEqual(Array(5).fill('<math></math>'));
    const files = readdirSync(cacheDir);
    expect(files).toEqual([expect.stringMatching(/^[0-9a-f]{64}\.html$/)]);
    expect(readFileSync(join(cacheDir, files[0]), 'utf8')).toBe('<math></math>');
  });

  it('2回目は変換せずにキャッシュを返し、変換処理のファイルの内容が異なると変換し直す', async () => {
    const cacheDir = join(mkdtempSync(join(tmpdir(), 'oslaf-cache-')), 'cache');
    const convert = vi.fn(async () => '<math>1</math>');
    expect(await cached({ cacheDir }, 'math-inline', 'x', 'converter-a', convert)).toBe('<math>1</math>');
    expect(await cached({ cacheDir }, 'math-inline', 'x', 'converter-a', async () => '<math>2</math>')).toBe('<math>1</math>');
    expect(convert).toHaveBeenCalledTimes(1);

    expect(await cached({ cacheDir }, 'math-inline', 'x', 'converter-b', async () => '<math>3</math>')).toBe('<math>3</math>');
    expect(readdirSync(cacheDir)).toHaveLength(2);
  });

  it('キャッシュを読めない場合（ファイルがない場合以外）は、変換せずに誤りとする', async () => {
    const cacheDir = join(mkdtempSync(join(tmpdir(), 'oslaf-cache-')), 'cache');
    await cached({ cacheDir }, 'math-inline', 'x', 'converter', async () => '<math></math>');
    const [file] = readdirSync(cacheDir);
    rmSync(join(cacheDir, file));
    mkdirSync(join(cacheDir, file));
    const convert = vi.fn(async () => '<math></math>');

    await expect(cached({ cacheDir }, 'math-inline', 'x', 'converter', convert)).rejects.toThrow(
      /^Cannot read the conversion result from the cache/,
    );
    expect(convert).not.toHaveBeenCalled();
  });
});

describe('expectedFailures', () => {
  const rejected = (reason: unknown): PromiseSettledResult<unknown> => ({ status: 'rejected', reason });

  it('想定した誤りを集め、成功した結果は含めない', () => {
    const error = new FigureError('a');
    expect(expectedFailures([{ status: 'fulfilled', value: 1 }, rejected(error)], FigureError)).toEqual([error]);
  });

  it.each([undefined, null, '', new Error('other')])('想定外の値（%s）は、そのまま投げる', (reason) => {
    expect(() => expectedFailures([rejected(new FigureError('a')), rejected(reason)], FigureError)).toThrow(
      reason instanceof Error ? reason : undefined,
    );
  });
});

describe('変換の制限', () => {
  it('同梱していないパッケージ・版は、同梱の版の一覧を表示して誤りになる', async () => {
    const { error } = await render('#import "@preview/cetz:0.4.0"\n#cetz.canvas({})');

    const message = figureMessage(error);
    expect(message).toContain('Package @preview/cetz:0.4.0 is not bundled with OSLAF');
    expect(message).toContain('cetz:0.5.3');
  });

  it('絶対パスは空のワークスペースの中として解決され、ほかのファイルを読めない', async () => {
    const outside = join(mkdtempSync(join(tmpdir(), 'oslaf-outside-')), 'secret.txt');
    writeFileSync(outside, 'secret');

    const { error } = await render(`#read("${outside}")`);

    expect(figureMessage(error)).toMatch(/file not found/i);
  });

  it('../ でワークスペースの外（隣の fonts.conf など）を読めない', async () => {
    const { error } = await render('#read("../fonts.conf")');

    expect(figureMessage(error)).toContain('would escape the package root');
  });

  it('同梱のパッケージの中で起きた誤りは、パッケージの位置と、呼び出したソースの行と列を表示する', async () => {
    const { error, source } = await render('#import "@preview/cetz:0.5.3"\n#cetz.canvas({ import cetz.draw: *; line((0, 0)) })');

    const lines = figureMessage(error).split('\n');
    expect(lines).toContainEqual(expect.stringMatching(/^.*: assertion failed: .* \(in @preview\/cetz:0\.5\.3 \/src\/draw\/.*\.typ\)$/));
    expect(lines).toContain(`${source}: while calling line (line 2, column 37)`);
  });

  it('存在しないフォントの指定は、誤りになる', async () => {
    const { error } = await render('#set text(font: "No Such Font")\nあ');

    expect(figureMessage(error)).toContain('unknown font family: no such font');
  });

  // macOS・Windows ではシステムのフォントの検索を止められない（docs/testing.md#実行環境）
  it.runIf(process.platform === 'linux')('Linux では、システムのフォントを使わない', async () => {
    // 前提：システムに DejaVu Sans がある（ない環境では、隠せていなくても誤りになり、確認にならない）
    expect(execFileSync('fc-list', ['DejaVu Sans'], { encoding: 'utf8' }).trim()).not.toBe('');

    const { error } = await render('#set text(font: "DejaVu Sans")\nabc');

    expect(figureMessage(error)).toContain('unknown font family: dejavu sans');
  });

  it('時間の上限を超えた変換は誤りになり、その後の変換は続けられる', async () => {
    limits.timeoutMs = 1000;
    const slow = await render('#let n = 0\n#for i in range(100000000) { n += i }\n#n');

    expect(figureMessage(slow.error)).toContain('The conversion did not finish within 1 seconds');

    // 次の変換は、新しく起動した子プロセスで行われる。起動に時間がかかっても失敗しないよう、上限を戻す
    limits.timeoutMs = 60_000;
    const next = await render('#box(width: 1cm, height: 1cm)');
    expect(next.error).toBeUndefined();
  });

  it('警告は、ソースのパスを付けて表示し、変換は成功する', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // 空の強調（**）は、Typst が警告する
    const { error, source } = await render('a **');

    expect(error).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/no text within stars/));
    expect(warn.mock.calls.every(([message]) => String(message).includes(source))).toBe(true);
  });
});
