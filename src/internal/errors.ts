// 誤りの補助関数

/**
 * 1つのMDXの変換の結果（Promise.allSettled）から、想定した誤り（ErrorClass）を集める。想定外の値はそのまま投げる。
 * 数式と図で、1つのMDXの誤りをまとめて表示するために使う（docs/content-schema.md#失敗）
 */
export function expectedFailures<E extends Error>(
  results: readonly PromiseSettledResult<unknown>[],
  ErrorClass: abstract new (...args: never[]) => E,
): E[] {
  const failures = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
  const other = failures.findIndex((reason) => !(reason instanceof ErrorClass));
  if (other !== -1) throw failures[other];
  return failures as E[];
}
