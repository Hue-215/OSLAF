// 本番用の依存（推移的な依存を含む）のライセンスを確認する（docs/tech-stack.md#決定）。
// peerDependencies（Astro、@astrojs/node、@astrojs/cloudflare）と、その依存は利用者が導入するため対象外とする
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const checker = require('license-checker');
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

const allowed = new Set(['MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'ISC', '0BSD', 'Unlicense', 'CC0-1.0']);
/** フォント・アイコンのパッケージ。そのパッケージに限り、license に書かれた式をそのまま許可する */
const fontPackages = new Map([
  ['@fontsource-variable/noto-sans-jp', 'OFL-1.1'],
  // rehype-mermaid → mermaid-isomorphic の依存。教材のMermaidの図ではFont Awesomeのアイコンを使わない
  ['@fortawesome/fontawesome-free', '(CC-BY-4.0 AND OFL-1.1 AND MIT)'],
]);

/** "(A OR B)" の式で、いずれかが許可されていれば可とする */
function isAllowed(name, licenses) {
  if (fontPackages.get(name) === String(licenses)) return true;
  const expressions = Array.isArray(licenses) ? licenses : [licenses];
  return expressions.every((expression) => {
    const options = String(expression)
      .replace(/[()*]/g, '')
      .split(/\s+OR\s+/);
    return options.some((option) => allowed.has(option.trim()));
  });
}

/** package.json の peerDependencies（Astro本体など、利用者が導入するもの）。この依存と、その先の依存は対象外とする */
const peers = new Set(Object.keys(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).peerDependencies ?? {}));
/** 見つからない依存（optionalDependencies 以外）。確認から漏れないよう、失敗にする */
const missing = [];

/** ルートの dependencies から、peers を除いてたどれる、インストール済みのパッケージのディレクトリ */
function targetDirectories() {
  const found = new Set();
  const queue = [root];
  while (queue.length > 0) {
    const dir = queue.shift();
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const optional = new Set(Object.keys(pkg.optionalDependencies ?? {}));
    const names = [...Object.keys(pkg.dependencies ?? {}), ...optional];
    for (const name of names) {
      if (peers.has(name)) continue;
      let manifest;
      try {
        manifest = createRequire(join(dir, 'package.json')).resolve(`${name}/package.json`);
      } catch {
        // package.json を exports しないパッケージは node_modules から探す。別のプラットフォーム用の optionalDependencies は導入されない
        manifest = findManifest(dir, name);
        if (!manifest) {
          if (!optional.has(name)) missing.push(`${name}（${dir} の依存）`);
          continue;
        }
      }
      const depDir = dirname(manifest);
      if (found.has(depDir)) continue;
      found.add(depDir);
      queue.push(depDir);
    }
  }
  return found;
}

/** node_modules を親のディレクトリへ遡って、name の package.json を探す */
function findManifest(from, name) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name, 'package.json');
    if (existsSync(candidate)) return candidate;
    if (dirname(dir) === dir) return undefined;
  }
}

const targetPaths = targetDirectories();

checker.init({ start: root, production: true }, (error, packages) => {
  if (error) throw error;
  // license-checker は同じ名前とバージョンの依存を1件にまとめるため、package.json の名前とバージョンで照合する
  const targetIds = new Set();
  for (const path of targetPaths) {
    const { name, version } = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'));
    const id = `${name}@${version}`;
    if (packages[id]) targetIds.add(id);
    else missing.push(`${id}（license-checker の結果にない）`);
  }
  const targets = Object.entries(packages).filter(([id]) => targetIds.has(id));
  for (const item of missing) console.error(`見つからない依存: ${item}`);
  if (missing.length > 0 || targets.length === 0) process.exit(1);
  const violations = targets
    .map(([id, info]) => ({ id, name: id.slice(0, id.lastIndexOf('@')), licenses: info.licenses }))
    .filter(({ name, licenses }) => !isAllowed(name, licenses));
  for (const { id, licenses } of violations) console.error(`${id}: ${licenses}`);
  if (violations.length > 0) process.exit(1);
  console.log(`${targets.length}件の依存のライセンスを確認しました。`);
});
