// 自動デプロイ（.github/workflows/deploy.yml）で、build のジョブのartifactを、トークンを渡す前に確認する。
// build のジョブでは依存のコードが動くため、生成された設定を信頼しない。wrangler deploy は、設定に従ってコマンドを実行し
// （build.command、containers）、ファイルを読んでWorkerに同梱する（text_blobs など）ため、トークンを持つステップで
// 環境変数を持ち出せる。そのため、ビルドが生成する項目のみを許可し、ファイルのパスを持つ項目は値を固定する。
// 確認した版: @astrojs/cloudflare 14.4.9、wrangler 4.169.1。どちらかの更新で項目が増えると失敗するため、
// 増えた項目がコマンドの実行やファイルの読み取りに使われないことを確認してから、ALLOWED_KEYS に加える。
// 使い方: node .github/scripts/check-artifact.mjs [distのディレクトリ（既定は dist）]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';

/** ビルドが生成する項目と、利用者が wrangler.jsonc に書く、ファイルを読まない項目 */
const ALLOWED_KEYS = new Set([
  // @astrojs/cloudflare 14.4.9 が生成する項目
  'configPath',
  'userConfigPath',
  'topLevelName',
  'definedEnvironments',
  'compatibility_date',
  'compatibility_flags',
  'jsx_factory',
  'jsx_fragment',
  'rules',
  'name',
  'main',
  'triggers',
  'assets',
  'vars',
  'durable_objects',
  'workflows',
  'migrations',
  'exports',
  'kv_namespaces',
  'cloudchamber',
  'send_email',
  'queues',
  'connect',
  'r2_buckets',
  'd1_databases',
  'vectorize',
  'ai_search_namespaces',
  'ai_search',
  'agent_memory',
  'hyperdrive',
  'services',
  'analytics_engine_datasets',
  'dispatch_namespaces',
  'mtls_certificates',
  'pipelines',
  'k2',
  'secrets_store_secrets',
  'artifacts',
  'unsafe_hello_world',
  'flagship',
  'worker_loaders',
  'ratelimits',
  'vpc_services',
  'vpc_networks',
  'logfwdr',
  'upload_source_maps',
  'python_modules',
  'previews',
  'dev',
  'no_bundle',
  // 利用者が書く項目（ドメイン、ログ、配置など）
  'account_id',
  'routes',
  'route',
  'workers_dev',
  'preview_urls',
  'observability',
  'placement',
  'limits',
  'logpush',
  'tail_consumers',
  'keep_vars',
]);

/** ファイルのパスを持つ項目の、ビルドが生成する値 */
const FIXED = {
  main: 'entry.mjs',
  no_bundle: true,
  rules: [{ type: 'ESModule', globs: ['**/*.js', '**/*.mjs'] }],
};
const ASSETS_DIRECTORY = '../client';
/** assets のうち、ファイルを読まない項目 */
const ASSETS_KEYS = new Set(['binding', 'directory', 'html_handling', 'not_found_handling', 'run_worker_first']);

/** 誤りの一覧。空なら公開してよい */
function checkArtifact(dist) {
  const errors = [];
  const configFile = join(dist, 'server/wrangler.json');
  if (!existsSync(configFile)) return [`${configFile} is missing from the artifact`];
  // .assetsignore は . で始まるため、upload-artifact の include-hidden-files がないと抜ける
  const assetsIgnore = join(dist, 'client/.assetsignore');
  if (!existsSync(assetsIgnore)) errors.push(`${assetsIgnore} is missing from the artifact. Set include-hidden-files: true`);

  const config = JSON.parse(readFileSync(configFile, 'utf8'));
  const unexpected = Object.keys(config).filter((key) => !ALLOWED_KEYS.has(key));
  if (unexpected.length > 0) errors.push(`${configFile} has keys that are not allowed: ${unexpected.join(', ')}`);
  for (const [key, value] of Object.entries(FIXED)) {
    if (!isDeepStrictEqual(config[key], value)) errors.push(`${configFile} has an unexpected "${key}": ${JSON.stringify(config[key])}`);
  }
  const assets = config.assets ?? {};
  if (assets.directory !== ASSETS_DIRECTORY) errors.push(`${configFile} has an unexpected "assets.directory": ${JSON.stringify(assets.directory)}`);
  const unexpectedAssets = Object.keys(assets).filter((key) => !ASSETS_KEYS.has(key));
  if (unexpectedAssets.length > 0) errors.push(`${configFile} has "assets" keys that are not allowed: ${unexpectedAssets.join(', ')}`);

  // wrangler は、モジュールの sourceMappingURL のファイルを読んで送るため、同じディレクトリのファイルに限る
  const serverDir = join(dist, 'server');
  for (const entry of readdirSync(serverDir, { recursive: true, withFileTypes: true })) {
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
