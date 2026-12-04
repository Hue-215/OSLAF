// 図のソース（Typst）をSVGに変換する（docs/content-schema.md#図の変換）。
// フレームワークの前文を加えてコンパイルし、1ページのSVGにする。結果はキャッシュに保存する
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname } from 'node:path';
import {
  type CacheOptions,
  COMMON_CONVERTER_SOURCE,
  cached,
  compileTypst,
  formatDiagnostic,
  isUnknownFont,
  readTypstSibling,
  TypstError,
} from '../typst/compiler.ts';
import { stripProlog } from './svg.ts';

/** 変換に失敗した場合の誤り。message に図のソースのパスと Typst のエラーメッセージを含む */
export class FigureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FigureError';
  }
}

/** 外部の画像の参照か（http:・https:・data: のスキームを持つ）。lesson-body.ts の判定と同じ */
const isExternal = (url: string) => /^(https?|data):/i.test(url);

/**
 * .typ の図として変換する参照か。拡張子は小文字の .typ に限る。
 * 外部のスキームを持つ参照は、パスとして解決すると ../ で科目の外に届くため除く（docs/content-schema.md#図）
 */
export const isFigureSource = (url: string): boolean => !isExternal(url) && extname(url) === '.typ';

/** フレームワークの前文。図のデザインを統一するため、すべての図で同じものを使う */
const PREAMBLE = readTypstSibling('./preamble.typ');
const PREAMBLE_LINES = PREAMBLE.split('\n').length - 1;

/** 変換処理のファイル（このモジュール、キャッシュの前に適用する svg.ts とその補助関数、前文、共通の処理）の内容 */
const CONVERTER_SOURCE = [
  ...['./render.ts', './svg.ts', '../hast.ts'].map((path) => readFileSync(new URL(path, import.meta.url), 'utf8')),
  PREAMBLE,
  COMMON_CONVERTER_SOURCE,
].join('\0');

/** 図のソースを変換する。失敗は、図のソースのパスを付けた FigureError とする（TypstError は renderFigure で置き換える） */
async function convert(sourcePath: string, source: string): Promise<string> {
  const result = await compileTypst({ target: 'paged', source: PREAMBLE + source, lineOffset: PREAMBLE_LINES });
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

/**
 * figures/ の直下の通常のファイルである図のソースを読む（docs/content-schema.md#図の変換）。
 * シンボリックリンクのリンク先（科目の外のファイル）を読まないため、リンクとそれ以外の種類のファイルを誤りとする
 */
function readFigureSource(sourcePath: string, figuresDir: string): string {
  const cannotRead = (error: unknown) => new FigureError(`${sourcePath}: Cannot read the figure source (${(error as Error).message})`);
  const notRegularFile = () => new FigureError(`${sourcePath}: The figure source must be a regular file, not a symbolic link`);
  /** ファイルの操作の失敗を、読み込めない誤りにする */
  const attempt = <T>(operation: () => T): T => {
    try {
      return operation();
    } catch (error) {
      throw cannotRead(error);
    }
  };
  if (!attempt(() => lstatSync(figuresDir)).isDirectory()) {
    throw new FigureError(`${figuresDir}: The figures directory must be a directory, not a symbolic link`);
  }
  if (!attempt(() => lstatSync(sourcePath)).isFile()) throw notRegularFile();
  const realSourceDir = dirname(attempt(() => realpathSync(sourcePath)));
  const realFiguresDir = attempt(() => realpathSync(figuresDir));
  if (realSourceDir !== realFiguresDir) throw new FigureError(`${sourcePath}: The figure source must be in the unit's figures/`);
  // 確認の後にリンクや FIFO に置き換えられても、リンク先を読まず、処理が止まらないよう、開いたファイルを確認する
  let fd: number;
  try {
    fd = openSync(sourcePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    // O_NOFOLLOW で開くと、図のソースがリンクの場合は ELOOP になる
    if ((error as NodeJS.ErrnoException).code === 'ELOOP') throw notRegularFile();
    throw cannotRead(error);
  }
  try {
    if (!attempt(() => fstatSync(fd)).isFile()) throw notRegularFile();
    return attempt(() => readFileSync(fd, 'utf8'));
  } finally {
    closeSync(fd);
  }
}

/**
 * figures/ の図のソースをSVGに変換する。<svg から始まり、色とIDは加工前（transformSvg を通す前）のもの。
 * figuresDir は、図のソースを置けるユニットの figures/ のパス
 */
export async function renderFigure(sourcePath: string, figuresDir: string, options: CacheOptions): Promise<string> {
  if (!isFigureSource(sourcePath)) throw new FigureError(`${sourcePath}: The figure source must have the extension .typ`);
  const source = readFigureSource(sourcePath, figuresDir);
  try {
    return await cached(options, 'figure', source, CONVERTER_SOURCE, () => convert(sourcePath, source));
  } catch (error) {
    if (error instanceof TypstError) throw new FigureError(`${sourcePath}: ${error.message}`);
    throw error;
  }
}
