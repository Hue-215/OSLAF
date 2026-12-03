// 図のソース（Typst）をSVGに変換する（docs/content-schema.md#図の変換）。
// フレームワークの前文を加えてコンパイルし、1ページのSVGにする。結果はキャッシュに保存する
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type CacheOptions,
  COMMON_CONVERTER_SOURCE,
  cached,
  compileTypst,
  formatDiagnostic,
  isUnknownFont,
  readTypstSibling,
  TypstError,
  type TypstResult,
} from '../typst/compiler.ts';
import { stripProlog } from './svg.ts';

/** 変換に失敗した場合の誤り。message に図のソースのパスと Typst のエラーメッセージを含む */
export class FigureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FigureError';
  }
}

export const isFigureSource = (path: string): boolean => extname(path).toLowerCase() === '.typ';

/** フレームワークの前文。図のデザインを統一するため、すべての図で同じものを使う */
const PREAMBLE = readTypstSibling('./preamble.typ');
const PREAMBLE_LINES = PREAMBLE.split('\n').length - 1;

/** 変換処理のファイル（このモジュール、キャッシュの前に適用する svg.ts、前文、共通の処理）の内容 */
const CONVERTER_SOURCE = [
  readFileSync(fileURLToPath(new URL('./render.ts', import.meta.url)), 'utf8'),
  readFileSync(fileURLToPath(new URL('./svg.ts', import.meta.url)), 'utf8'),
  PREAMBLE,
  COMMON_CONVERTER_SOURCE,
].join('\0');

export type RenderOptions = CacheOptions;

/** 図のソースを変換する。失敗は、図のソースのパスを付けた FigureError とする */
async function convert(sourcePath: string, source: string): Promise<string> {
  let result: TypstResult;
  try {
    result = await compileTypst({ target: 'paged', source: PREAMBLE + source, lineOffset: PREAMBLE_LINES });
  } catch (error) {
    if (error instanceof TypstError) throw new FigureError(`${sourcePath}: ${error.message}`);
    throw error;
  }
  // 存在しないフォントの警告は、ビルドの環境によって見た目が変わらないよう、失敗とする
  const errors = [...(result.ok ? [] : result.errors), ...result.warnings.filter(isUnknownFont)];
  if (!result.ok || errors.length > 0) {
    throw new FigureError(errors.map((error) => `${sourcePath}: ${formatDiagnostic(error)}`).join('\n'));
  }
  // ほかの警告は、変換したときに表示する（キャッシュから読んだ場合は表示しない）
  for (const warning of result.warnings) console.warn(`[oslaf] ${sourcePath}: ${formatDiagnostic(warning)}`);
  if (result.pages !== 1) throw new FigureError(`${sourcePath}: The figure must be a single page (it has ${result.pages} pages)`);
  const svg = stripProlog(result.output);
  if (!svg.startsWith('<svg')) throw new FigureError(`${sourcePath}: The conversion result is not SVG`);
  return svg;
}

/** 図のソースをSVGに変換する。<svg から始まり、色とIDは加工前（transformSvg を通す前）のもの */
export async function renderFigure(sourcePath: string, options: RenderOptions): Promise<string> {
  if (!isFigureSource(sourcePath)) throw new FigureError(`${sourcePath}: The figure source must have the extension .typ`);
  let source: string;
  try {
    source = readFileSync(sourcePath, 'utf8');
  } catch (error) {
    throw new FigureError(`${sourcePath}: Cannot read the figure source (${(error as Error).message})`);
  }
  try {
    return await cached(options, 'figure', source, CONVERTER_SOURCE, () => convert(sourcePath, source));
  } catch (error) {
    if (error instanceof TypstError) throw new FigureError(`${sourcePath}: ${error.message}`);
    throw error;
  }
}
