// 本番用の依存（推移的な依存を含む）のライセンスを、各パッケージの package.json の license で確認する（docs/tech-stack.md#決定）。
// peerDependencies（Astro、@astrojs/node、@astrojs/cloudflare）と、その依存は利用者が導入するため対象外とする
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const allowed = new Set(['MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'ISC', '0BSD', 'Unlicense', 'CC0-1.0']);
/**
 * フォントのパッケージ。そのパッケージに限り、license に書かれた式をそのまま許可する。
 * フレームワークに同梱するフォントと Typst のパッケージは npm の依存でないため、ここでは確認しない（docs/tech-stack.md#決定）
 */
const fontPackages = new Map([['@fontsource-variable/noto-sans-jp', 'OFL-1.1']]);

function readManifest(dir) {
  return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
}

/** package.json のライセンス。古い形式（license の { type }、licenses の配列）も読む。ない場合は undefined */
function licenseOf({ license, licenses }) {
  if (typeof license === 'string') return license;
  if (typeof license?.type === 'string') return license.type;
  if (Array.isArray(licenses) && licenses.length > 0) return licenses.map((item) => (typeof item === 'string' ? item : item?.type));
  return undefined;
}

/** "(A OR B)" の式で、いずれかが許可されていれば可とする。配列は、すべての要素が許可されていれば可とする */
function isAllowed(name, licenses) {
  if (licenses === undefined) return false;
  if (fontPackages.get(name) === String(licenses)) return true;
  const expressions = Array.isArray(licenses) ? licenses : [licenses];
  return expressions.every((expression) =>
    String(expression)
      .replace(/[()]/g, '')
      .split(/\s+OR\s+/)
      .some((option) => allowed.has(option.trim())),
  );
}

/** from から親のディレクトリへ、root まで遡って node_modules/<name> を探す（Node.js の解決と同じ順） */
function findPackage(from, name, root) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    if (dir === root || dirname(dir) === dir) return undefined;
  }
}

/**
 * root の dependencies と optionalDependencies から、root の peerDependencies を除いてたどれる、導入済みのパッケージのライセンスを確認する。
 * 同じ名前とバージョンは、最初に見つかった1か所で1件として判定する
 */
export function checkLicenses(root) {
  const base = resolve(root);
  const peers = new Set(Object.keys(readManifest(base).peerDependencies ?? {}));
  /** 見つからない依存（optionalDependencies 以外）。確認から漏れないよう、失敗にする */
  const missing = [];
  /** 名前@バージョン → { name, licenses } */
  const packages = new Map();
  const visited = new Set([base]);
  const queue = [base];
  while (queue.length > 0) {
    const dir = queue.shift();
    const manifest = readManifest(dir);
    const id = `${manifest.name}@${manifest.version}`;
    if (dir !== base && !packages.has(id)) packages.set(id, { name: manifest.name, licenses: licenseOf(manifest) });
    const optional = new Set(Object.keys(manifest.optionalDependencies ?? {}));
    for (const name of [...Object.keys(manifest.dependencies ?? {}), ...optional]) {
      if (peers.has(name)) continue;
      const depDir = findPackage(dir, name, base);
      if (!depDir) {
        // 別のプラットフォーム用の optionalDependencies は導入されない
        if (!optional.has(name)) missing.push(`${name}（${dir} の依存）`);
        continue;
      }
      if (visited.has(depDir)) continue;
      visited.add(depDir);
      queue.push(depDir);
    }
  }
  const violations = [...packages]
    .filter(([, { name, licenses }]) => !isAllowed(name, licenses))
    .map(([id, { licenses }]) => ({ id, licenses }));
  return { count: packages.size, missing, violations };
}

/** checkLicenses の結果を出力し、終了コードを返す */
export function main(root) {
  const { count, missing, violations } = checkLicenses(root);
  for (const item of missing) console.error(`見つからない依存: ${item}`);
  for (const { id, licenses } of violations) console.error(`${id}: ${licenses ?? 'unknown'}`);
  if (missing.length > 0 || violations.length > 0) return 1;
  if (count === 0) {
    console.error('確認の対象の依存がありません。');
    return 1;
  }
  console.log(`${count}件の依存のライセンスを確認しました。`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = main(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
}
