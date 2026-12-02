// 科目単体のプレビュー（examples/subject）。ユニット一覧、図と数式の変換、問題数
// docs/distribution.md#確認項目、docs/content-schema.md#確認項目
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Locator, test } from '@playwright/test';
import { blockExternal, startServer, type TestServer } from '../helpers/server.ts';
import { exampleDirs } from './global-setup.ts';

let server: TestServer;
test.beforeAll(async () => {
  server = await startServer(exampleDirs.subject);
});
test.afterAll(async () => server?.stop());
test.beforeEach(async ({ page }) => {
  server.clear();
  await blockExternal(page, server.url);
});

test('ユニット一覧に、ユニットとレッスンが subject.yaml の列挙の順に表示される', async ({ page }) => {
  await page.goto(`${server.url}/math/`);

  await expect(page.locator('header')).toContainText('ユニット一覧');
  await expect(page.locator('header')).toContainText('数学（サンプル）');
  await expect(page.locator('main h2')).toHaveText(['三角関数', '微積分']);
  const trig = page.getByRole('region', { name: '三角関数' });
  await expect(trig.getByRole('link')).toHaveText([/単位円と三角比/, /三角関数の周期/]);
});

test('ユニット一覧の「n問」が、レッスンの問題ページの数になる', async ({ page }) => {
  await page.goto(`${server.url}/math/`);

  await expect(page.getByRole('link', { name: /単位円と三角比/ })).toContainText('3問');
  await expect(page.getByRole('link', { name: /三角関数の周期/ })).toContainText('1問');
  await expect(page.getByRole('link', { name: /導関数/ })).toContainText('1問');
});

test('レッスンで、数式がKaTeXで変換される', async ({ page }) => {
  await page.goto(`${server.url}/math/trig/unit-circle/`);

  const html = await page.content();
  expect(html).toContain('class="katex"');
  expect(html).toContain('katex-display');
  // 非表示のページ（2ページ目以降の問題文と選択肢）も含めて確認する
  const text = await page.locator('main').textContent();
  expect(text).not.toContain('$');
});

test('TikZ（日本語を含む）とmatplotlibの図が、インラインのSVGとして代替テキストとともに含まれる', async ({ page }) => {
  await page.goto(`${server.url}/math/trig/unit-circle/`);

  const tikz = page.locator('span.oslaf-figure[role="img"][aria-label="単位円上の点Pと角θ。点Pの座標はcos θとsin θ"]');
  await expect(tikz.first()).toBeAttached();
  await expect(tikz.first().locator('svg')).toBeAttached();
  const matplotlib = page.locator('span.oslaf-figure[role="img"][aria-label="原点を通り、90°で最大値1になる曲線"]');
  await expect(matplotlib.locator('svg')).toBeAttached();
  expect(await matplotlib.locator('svg path').count()).toBeGreaterThan(0);

  // 生成したSVGの加工：前景色に合わせ、同じページの複数の図でIDが重複しない
  const html = await tikz.first().innerHTML();
  expect(html).toContain('currentColor');
  const ids = await page.locator('main .oslaf-figure [id]').evaluateAll((elements) => elements.map((e) => e.id));
  expect(ids.length).toBeGreaterThan(0);
  expect(new Set(ids).size).toBe(ids.length);
});

test('Mermaidの図が、ライトとダークの <picture> として含まれる', async ({ page }) => {
  await page.goto(`${server.url}/math/calc/derivative/`);

  const picture = page.locator('main picture').first();
  await expect(picture).toBeAttached();
  await expect(picture.locator('source[media*="prefers-color-scheme: dark"]')).toBeAttached();
  await expect(picture.locator('img')).toBeAttached();
});

/** Mermaidの図の <img> の src、または <source> の srcset のデータURIを、SVGの文字列（小文字）に戻す */
async function mermaidSvg(locator: Locator, attribute: 'src' | 'srcset'): Promise<string> {
  const uri = (await locator.getAttribute(attribute))!;
  expect(uri.startsWith('data:image/svg+xml,')).toBe(true);
  return decodeURIComponent(uri.slice('data:image/svg+xml,'.length)).toLowerCase();
}

// MermaidはSVGの中のCSSを、カンマの後の空白を省いて出力する
const mermaidFont = /font-family:'noto sans jp',\s*'noto sans cjk jp',\s*sans-serif/;

// docs/content-schema.md#mermaidの図の見た目。図の種類ごとの色とフォントは tests/unit/mermaid-theme.test.ts で確認する
const mermaidThemes = [
  {
    scheme: 'ライト',
    locator: 'main picture img',
    attribute: 'src',
    tokens: ['#e4dedb', '#6e6461', '#1f1b1a'],
    // Mermaidの default テーマの色
    defaults: ['#ececff', '#9370db'],
  },
  {
    scheme: 'ダーク',
    locator: 'main picture source[media*="prefers-color-scheme: dark"]',
    attribute: 'srcset',
    tokens: ['#2a2422', '#a0938e', '#ede7e4'],
    // Mermaidの dark テーマの色
    defaults: ['#1f2020', '#cccccc'],
  },
] as const;

for (const theme of mermaidThemes) {
  test(`Mermaidの図の${theme.scheme}テーマ版が、デザイントークンの色とフォントで描画される`, async ({ page }) => {
    await page.goto(`${server.url}/math/calc/derivative/`);

    const svg = await mermaidSvg(page.locator(theme.locator).first(), theme.attribute);
    for (const color of theme.tokens) expect(svg, color).toContain(color);
    for (const color of theme.defaults) expect(svg, color).not.toContain(color);
    expect(svg).toMatch(mermaidFont);
    expect(svg).not.toContain('arial');
  });
}

/** ディレクトリの中のファイルのパス（再帰） */
function filesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesIn(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

test('ビルドの成果物に、Material Symbolsのフォントのファイルと @font-face を含まない', () => {
  // docs/tech-stack.md#決定（アイコン）
  const files = filesIn(join(exampleDirs.subject, 'dist'));
  expect(files.length).toBeGreaterThan(0);
  expect(files.filter((file) => /material-symbols/i.test(file))).toEqual([]);
  for (const file of files.filter((file) => file.endsWith('.css'))) {
    expect(readFileSync(file, 'utf8'), file).not.toMatch(/Material Symbols/i);
  }
});

test('ユニット一覧・マップ・出題画面で、Material Symbolsのフォントを要求・読み込みしない', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (request) => requested.push(request.url()));

  for (const path of ['/math/', '/map/', '/math/trig/unit-circle/']) {
    await page.goto(`${server.url}${path}`);
    await page.evaluate(() => document.fonts.ready);
    const families = await page.evaluate(() => [...document.fonts].map((font) => font.family));
    expect(
      families.filter((family) => /Material Symbols/i.test(family)),
      path,
    ).toEqual([]);
  }
  expect(requested.filter((url) => /material-symbols/i.test(url))).toEqual([]);
});

test('PNGの画像が、Astroの標準の処理で表示される', async ({ page }) => {
  await page.goto(`${server.url}/math/trig/graph/`);

  const image = page.getByRole('img', { name: '1周期分の波の模式図' });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
});

test('図のみの段落の図とMermaidの図が、本文の幅の中央に表示される', async ({ page }) => {
  /** 図の中心と本文（.prose）の中心の水平方向の差。図が本文より狭い場合のみ、左寄せと区別できる */
  const offset = (figure: Locator) =>
    figure.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const prose = (element.closest('.prose') as HTMLElement).getBoundingClientRect();
      if (box.width > prose.width - 100) return Number.POSITIVE_INFINITY;
      return Math.abs(box.left + box.width / 2 - (prose.left + prose.width / 2));
    });

  await page.goto(`${server.url}/math/trig/unit-circle/`);
  await expect.poll(() => offset(page.locator('main .oslaf-figure').first())).toBeLessThan(1);
  const text = page.locator('main p', { hasText: '原点を中心とする半径1の円' });
  await expect(text).toHaveCSS('text-align', 'start');
  await page.goto(`${server.url}/math/trig/graph/`);
  await expect.poll(() => offset(page.getByRole('img', { name: '1周期分の波の模式図' }))).toBeLessThan(1);
  await page.goto(`${server.url}/math/calc/derivative/`);
  await expect.poll(() => offset(page.locator('main picture img').first())).toBeLessThan(1);
});
