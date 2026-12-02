// 自動デプロイ（.github/workflows/deploy.yml）で、build のジョブのartifactを、トークンを渡す前に確認する。
// build のジョブでは依存のコードが動くため、生成された設定（dist/server/wrangler.json）を信頼しない。改ざんした設定から、
// wrangler deploy がコマンドを実行し（build.command、containers）、ファイルを読んでWorkerに同梱し（text_blobs など）、
// ほかのWorkerを上書きし（name）、同じアカウントのほかのリソースを読み書きする（バインディング）ことを防ぐため、次を確認する。
// - @astrojs/cloudflare が加える項目は、ビルドが生成する値と一致する
// - それ以外の項目は、コミットした wrangler.jsonc を wrangler が正規化した値と一致する
// 確認した版: @astrojs/cloudflare 14.4.9、wrangler 4.169.1。アダプターが加える項目が増えると失敗するため、
// 増えた項目がコマンドの実行やファイルの読み取りに使われないことを確認してから、ADAPTER_KEYS に加える。
// 使い方: リポジトリのルートで node .github/scripts/check-artifact.mjs [distのディレクトリ（既定は dist）]
// ステージングなどの環境は、ビルドと同じ CLOUDFLARE_ENV で選ぶ
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

// package-lock.json で固定し、スクリプトなしで導入した wrangler で、コミットした設定を読む
const { unstable_readConfig } = createRequire(join(process.cwd(), 'package.json'))('wrangler');

/** JSON として表した値（wrangler の正規化が残す undefined の項目を除く） */
const asJson = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

const RULES = [{ type: 'ESModule', globs: ['**/*.js', '**/*.mjs'] }];

/** @astrojs/cloudflare が加える項目と、その値の確認。true なら妥当 */
const ADAPTER_KEYS = {
  // wrangler は、ファイルの中の値でなく、実際のファイルのパスを使う
  configPath: (value) => typeof value === 'string',
  userConfigPath: (value) => typeof value === 'string',
  topLevelName: (value, user) => value === user.topLevelName,
  definedEnvironments: (value) => Array.isArray(value) && value.every((name) => typeof name === 'string'),
  main: (value) => value === 'entry.mjs',
  rules: (value) => isDeepStrictEqual(value, RULES),
  no_bundle: (value) => value === true,
  assets: (value) => isDeepStrictEqual(value, { binding: 'ASSETS', directory: '../client' }),
  upload_source_maps: (value) => value === true,
  previews: (value) => isDeepStrictEqual(value, {}),
  // migrations_dir は wrangler d1 migrations のみが使い、公開では読まない
  d1_databases: (value, user) =>
    Array.isArray(value) &&
    isDeepStrictEqual(
      value.map(({ migrations_dir, ...rest }) => rest),
      asJson(user.d1_databases),
    ),
};

/** 誤りの一覧。空なら公開してよい */
function checkArtifact(dist) {
  const configFile = join(dist, 'server/wrangler.json');
  if (!existsSync(configFile)) return [`${configFile} is missing from the artifact`];
  const errors = [];
  // .assetsignore は . で始まるため、upload-artifact の include-hidden-files がないと抜ける
  const assetsIgnore = join(dist, 'client/.assetsignore');
  if (!existsSync(assetsIgnore)) errors.push(`${assetsIgnore} is missing from the artifact. Set include-hidden-files: true`);

  const env = process.env.CLOUDFLARE_ENV || undefined;
  const user = {
    ...unstable_readConfig({ config: 'wrangler.jsonc', env }, { hideWarnings: true }),
    topLevelName: unstable_readConfig({ config: 'wrangler.jsonc' }, { hideWarnings: true }).name,
  };
  const config = JSON.parse(readFileSync(configFile, 'utf8'));
  for (const [key, value] of Object.entries(config)) {
    const check = ADAPTER_KEYS[key];
    const valid = check ? check(value, user) : isDeepStrictEqual(value, asJson(user[key]));
    if (!valid) errors.push(`${configFile} has "${key}" that does not match wrangler.jsonc or the build: ${JSON.stringify(value)}`);
  }

  // wrangler は、モジュールの sourceMappingURL のファイルを読んで送るため、同じディレクトリのファイルに限る
  for (const entry of readdirSync(join(dist, 'server'), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.m?js$/.test(entry.name)) continue;
    const file = join(entry.parentPath, entry.name);
    for (const [, match] of readFileSync(file, 'utf8').matchAll(/# sourceMappingURL=(.+)/g)) {
      const url = match.trim();
      if (!/^[\w.-]+\.map$/.test(url)) errors.push(`${file} has an unexpected sourceMappingURL: ${url}`);
    }
  }
  return errors;
}

const errors = checkArtifact(process.argv[2] ?? 'dist');
for (const error of errors) console.error(`::error::${error}`);
process.exit(errors.length > 0 ? 1 : 0);
