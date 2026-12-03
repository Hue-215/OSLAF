// Typst の変換を行う子プロセス（docs/content-schema.md#コンパイラー）。compiler.ts が fork で起動する。
// 型を除去せずに Node.js で実行できるよう JavaScript で書く（node_modules の中の .ts は、Node.js の型の除去の対象外のため）。
// 引数は、ワークスペースのディレクトリと、同梱のフォントのファイルのパス
/** @import { TypstDiagnostic, TypstResult, WorkerMessage, WorkerReply } from './compiler.ts' */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';

const [workspace, ...fontPaths] = process.argv.slice(2);
const compiler = NodeCompiler.create({
  workspace,
  fontArgs: [{ fontBlobs: fontPaths.map((path) => readFileSync(path)) }],
});
/** ソースのパス。mainFileContent で渡すと、診断に位置が付かないため、ワークスペースのファイルとして登録する */
const MAIN = join(workspace, 'main.typ');
/** 変換の回数がこの数に達するごとに、Typst の内部のキャッシュの古い結果を捨てる */
const EVICT_INTERVAL = 50;
let count = 0;

/**
 * Typst の診断を、本文の位置（前文の行数を除いた1始まりの行と列）付きの形にする
 * @param {any[]} diagnostics
 * @param {number} lineOffset
 * @returns {TypstDiagnostic[]}
 */
function toDiagnostics(diagnostics, lineOffset) {
  return diagnostics.map((diagnostic) => {
    const inMain = !diagnostic.package && diagnostic.path === MAIN;
    const start = diagnostic.range?.start;
    const line = inMain && start ? start.line + 1 - lineOffset : 0;
    return {
      message: String(diagnostic.message),
      hints: Array.isArray(diagnostic.hints) ? diagnostic.hints.map(String) : [],
      position: line >= 1 ? { line, column: start.character + 1 } : undefined,
      location: inMain ? undefined : [diagnostic.package, diagnostic.path].filter(Boolean).join(' ') || undefined,
    };
  });
}

/**
 * @param {WorkerMessage['request']} request
 * @returns {TypstResult}
 */
function convert({ target, source, lineOffset }) {
  compiler.addSource(MAIN, source);
  const result = target === 'html' ? compiler.tryHtml({ mainFilePath: MAIN }) : compiler.compile({ mainFilePath: MAIN });
  const warnings = result.takeWarnings();
  const warningList = warnings ? toDiagnostics(compiler.fetchDiagnostics(warnings), lineOffset) : [];
  if (result.hasError()) {
    const error = result.takeError();
    const errors = error ? toDiagnostics(compiler.fetchDiagnostics(error), lineOffset) : [];
    // 診断のない失敗も、成功として扱わない
    if (errors.length === 0) errors.push({ message: 'Typst reported an error without diagnostics', hints: [] });
    return { ok: false, errors, warnings: warningList };
  }
  if (target === 'html') return { ok: true, output: result.result.body(), warnings: warningList };
  const document = result.result;
  return { ok: true, output: compiler.plainSvg(document), pages: document.numOfPages, warnings: warningList };
}

process.on('message', (/** @type {WorkerMessage} */ { id, request }) => {
  /** @type {TypstResult} */
  let response;
  try {
    response = convert(request);
  } catch (error) {
    const message = `Typst failed: ${error instanceof Error ? error.message : String(error)}`;
    response = { ok: false, errors: [{ message, hints: [] }], warnings: [] };
  }
  /** @type {WorkerReply} */
  const reply = { id, response };
  process.send?.(reply);
  // 応答を送ってから整理する。整理の失敗で、成功した変換を失敗にしない
  count += 1;
  if (count % EVICT_INTERVAL === 0) compiler.evictCache(10);
});

// ビルドのプロセスが終了したら終了する
process.on('disconnect', () => process.exit(0));
