// 図の変換（docs/content-schema.md#変換）。TeX LiveとPython（matplotlib）が必要
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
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
