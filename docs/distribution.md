# 配布とリポジトリの構成

フレームワークの配布方法と、フレームワーク・カリキュラム・科目のリポジトリの構成。[Issue #5](https://github.com/Hue-215/OSLAF/issues/5)で決定した。用語は[ユニット一覧とマップ](unit-list.md#用語)、ファイル構成とIDは[教材の構成](content-schema.md)に従う。

## 構成

フレームワークは、Astroのintegrationとして配布する。公開するカリキュラムのリポジトリ（以下、カリキュラムのプロジェクト）が、フレームワークと科目を依存として取り込み、ビルドする。

| リポジトリ | 内容 | 依存 |
| --- | --- | --- |
| フレームワーク | integration、ページ、出題画面、DB、Actions、認証 | Astro（peerDependencies） |
| カリキュラムのプロジェクト | `curriculum.yaml`、自作の科目、Astroの設定、Dockerfile（`@astrojs/node`の場合） | フレームワーク、Astro、アダプター（`@astrojs/node`か`@astrojs/cloudflare`）、他のリポジトリの科目 |
| 科目 | `subject.yaml`とレッスンのMDX、図のソース | フレームワーク（peerDependencies） |

フレームワークと科目は、カリキュラムのプロジェクトの`npm install`で`node_modules`に取得し、`package-lock.json`でバージョンを固定する。

配布には、gitのタグ（`github:<所有者>/<リポジトリ>#<タグ>`）を使う。タグは`package.json`の`version`に`v`を付けた値とする。取得元は公開リポジトリを想定する。npmのレジストリへの公開と、非公開リポジトリの認証は、必要になった時点で検討する。

## 公開API

フレームワークの公開APIは、次の2つのインターフェースからなる。破壊的な変更はメジャーバージョンを上げる（1.0.0の前はマイナーバージョン）。

| インターフェース | 内容 | 仕様 |
| --- | --- | --- |
| カリキュラムのプロジェクトとフレームワーク | integrationの設定、`curriculum.yaml`の形式、再エクスポートのエントリーポイント、対応するバージョン | 本書の[カリキュラムのプロジェクト](#カリキュラムのプロジェクト)、[教材の構成](content-schema.md#curriculumyaml) |
| 科目とフレームワーク | `subject.yaml`とレッスンのMDXの形式、科目のパッケージの形式 | [教材の構成](content-schema.md)、本書の[科目のリポジトリ](#科目のリポジトリ) |

`package.json`の`exports`には、公開APIのエントリーポイント（`.`、`./content`、`./actions`）と、integrationが内部で参照する`./internal/*`のみを挙げる。`./internal/*`、画面の実装（ページ、Reactのコンポーネント）、DBのスキーマ、ブラウザとサーバーの間の通信は、公開APIに含めない。

## カリキュラムのプロジェクト

```
package.json
astro.config.mjs
curriculum.yaml
src/content.config.ts
src/actions/index.ts
Dockerfile
<ディレクトリ>/subject.yaml ...   自作の科目（任意）
```

本節と次節の例のバージョンは、本書の作成時の値とする。最新の値は`examples/`の各ファイルを参照する。

### package.json

```json
{
  "type": "module",
  "scripts": { "dev": "astro dev", "build": "astro build" },
  "dependencies": {
    "oslaf": "github:Hue-215/OSLAF#v0.1.0",
    "@x/math": "github:x/math#v1.2.0",
    "astro": "^7.4.13",
    "@astrojs/node": "^11.1.14"
  }
}
```

利用者が依存に追加するのは、フレームワーク、科目、Astro、[アダプター](#アダプター)とする。MDX、React、`@astrojs/markdown-remark`とremark・rehypeのプラグイン、Playwright（rehype-mermaidが使用）は、フレームワークの`dependencies`に含める。

### astro.config.mjs

```js
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import oslaf from 'oslaf';

export default defineConfig({
  adapter: node({ mode: 'standalone' }),
  integrations: [oslaf()],
});
```

アダプターは利用者が指定する（[アダプター](#アダプター)）。MDX、React、Markdownの処理系は、integrationが追加・設定する。`srcDir`、`publicDir`、`outDir`は既定値とする。

| 設定 | 型 | 内容 |
| --- | --- | --- |
| `subject` | 文字列 | 指定すると科目単体のプロジェクトとなり、プロジェクトのルートを、この値を科目IDとする科目として読む（[科目単体のプレビュー](#科目単体のプレビュー)）。省略時は、カリキュラムのプロジェクトとして読む |

| `subject` | ルートの`curriculum.yaml` | 動作 |
| --- | --- | --- |
| 省略 | あり | カリキュラムのプロジェクトとして読む |
| 省略 | なし | ビルドを失敗させる |
| 指定 | なし | 科目単体のプロジェクトとして読む |
| 指定 | あり | ビルドを失敗させる |

### アダプター

アダプターは、`@astrojs/node`（standalone）か`@astrojs/cloudflare`とする。integrationが`config.adapter`の名前を見て、進捗のDBを切り替える（[DBの実装](progress.md#dbの実装)）。

| アダプター | 実行環境 | DB |
| --- | --- | --- |
| `@astrojs/node`（standalone） | Node.js（[Dockerfile](#dockerfile)） | SQLite |
| `@astrojs/cloudflare` | Cloudflare Workers（[Cloudflare](#cloudflare)） | D1 |

上記以外のアダプターを指定した場合と、アダプターを指定しない場合は、`astro build`、`astro dev`などのコマンドを失敗させる。設定の誤りのため、[ビルド時の検証](#ビルド時の検証)の誤りとは別に、教材の検証より前に表示する。

| 条件 | エラー |
| --- | --- |
| 対応しないアダプター | `Unsupported adapter "<名前>". Use @astrojs/node or @astrojs/cloudflare` |
| アダプターの未指定 | `No adapter is set. Use @astrojs/node or @astrojs/cloudflare` |

### 再エクスポート

Astro 7.4の時点で、integrationのフック（`astro:config:setup`など）には、Content CollectionsとActionsを追加する手段がない。このため、次の2ファイルを置き、フレームワークの定義を再エクスポートする。

```ts
// src/content.config.ts
export { collections } from 'oslaf/content';
```

```ts
// src/actions/index.ts
export { server } from 'oslaf/actions';
```

フレームワークがコレクションやActionを追加・変更しても、この2ファイルは変更しない。

### 科目の取得元

`curriculum.yaml`の`sources`に、科目IDごとの取得元を書く。

```yaml
subjects: [math, phys, mat]
sources:
  math: '@x/math'
  phys: ./subjects/phys
prereqs:
  phys/mech: [math/vec]
```

| 項目 | 型 | 内容 |
| --- | --- | --- |
| `sources` | 科目IDから、取得元への対応 | `.`か`/`で始まる値はパス、それ以外はパッケージ名とする。省略した科目は`./<科目ID>`とする |

- パスは、`./`で始まり、プロジェクトのルートの中のディレクトリ（ルート自体を除く）を指すものとする（Dockerのビルドコンテキストに含めるため）
- パッケージは、カリキュラムのプロジェクトの`package.json`の`dependencies`に挙げたものとする。プロジェクトのルートを起点に`<パッケージ名>/package.json`をNode.jsの解決方法で探し、そのディレクトリを取得元とする
- 2つの科目IDの取得元が同じかは、取得元のディレクトリの実パスで判定する

### 科目のディレクトリ

カリキュラムのプロジェクトのルートの直下で、`subject.yaml`を含むディレクトリを、科目のディレクトリとする。[教材の構成](content-schema.md#ビルド時の検証)の「存在する科目のファイルが列挙されていない」は、科目のディレクトリのうち、どの科目の取得元にもならないものを指す。

ルートの直下より深い位置にある`subject.yaml`は、取得元に指定した場合のみ読む。

### 対応するバージョン

| 対象 | 範囲 | 指定する場所 |
| --- | --- | --- |
| Astro | 7.4.13以上、8未満（試作で動作を確認したバージョンを下限とする） | フレームワークの`peerDependencies` |
| `@astrojs/node` | 11.1.14以上、12未満（同上） | フレームワークの`peerDependencies`（省略可能） |
| `@astrojs/cloudflare` | 14.4.9以上、15未満（同上） | フレームワークの`peerDependencies`（省略可能） |
| Node.js | 22.23.4以上（Astro 7.4.13の要件） | フレームワークの`engines` |

アダプターは、利用者が使う方のみを導入するため、`peerDependenciesMeta`で省略可能とする（必須にすると、npmが使わない方のアダプターも導入する）。`@astrojs/cloudflare`が必要とする`wrangler`は、利用者が導入する。

Astroのメジャーバージョンへの対応は、フレームワークのメジャーバージョンを上げて行う。

## 科目のリポジトリ

1つのリポジトリに1つの科目を置く。リポジトリのルートを科目のパッケージのルートとし、`subject.yaml`とユニットのディレクトリを置く。あわせて、単体でプレビューするためのAstroのプロジェクトのファイルを置く。

```
package.json
subject.yaml
<ユニットID>/<レッスンID>.mdx
astro.config.mjs               プレビュー用
src/content.config.ts          プレビュー用（再エクスポート）
src/actions/index.ts           プレビュー用（再エクスポート）
```

```json
{
  "name": "@x/math",
  "version": "1.2.0",
  "type": "module",
  "files": ["subject.yaml", "*/*.mdx", "*/figures/*"],
  "scripts": { "dev": "astro dev", "build": "astro build" },
  "peerDependencies": { "oslaf": "^0.1.0" },
  "devDependencies": {
    "oslaf": "github:Hue-215/OSLAF#v0.1.0",
    "astro": "^7.4.13",
    "@astrojs/node": "^11.1.14"
  }
}
```

- `peerDependencies`の`oslaf`に、対応する教材の形式を、フレームワークのバージョンの範囲で指定する
- プレビュー用のファイルは`files`に含めないため、カリキュラムのプロジェクトに取り込まれない。`devDependencies`も、依存先としてはインストールされない
- `exports`と`prepare`スクリプトは置かない（`exports`は`<パッケージ名>/package.json`の解決を妨げ、`prepare`はgit依存の取得時に`devDependencies`をインストールさせるため）
- `files`の`*/figures/*`は、図のソースと画像（[図](content-schema.md#図)）を含めるためのもの

### 科目単体のプレビュー

`astro.config.mjs`で`oslaf({ subject: '<科目ID>' })`を設定し、`npm run dev`でその科目だけを表示する。ここで指定する科目IDはプレビュー用で、カリキュラムで使う科目IDとは無関係とする。

### 科目のバージョン

科目の作成者は、次の変更でメジャーバージョンを上げる（1.0.0の前はマイナーバージョン）。

- ユニットIDまたはレッスンIDの変更・削除（カリキュラムの前提と、変更前の進捗が無効になる）
- `peerDependencies`の`oslaf`の範囲から、既存のバージョンを外す変更

## 予約名

次のディレクトリは、カリキュラムのプロジェクトでは科目のディレクトリ、科目単体のプロジェクトではユニットのディレクトリとして扱わず、教材の検証の対象から外す。

- `node_modules`、`src`、`public`、`dist`、`data`（DBの既定の保存先。[進捗と表示状態の保存](progress.md#dbの実装)）
- `.`で始まる名前

科目IDとユニットIDに`src`、`public`、`dist`、`data`を使うと、予約名であることを理由としてビルドを失敗させる（`node_modules`と`.`で始まる名前は、[ID](content-schema.md#id)の規則により使えない）。

科目IDには、さらに`map`、`login`、`account`、`api`を使えない。マップのURL（`/map/`。[ユニット一覧とマップ](unit-list.md#url)）、ログイン画面とアカウント画面のURL（`/login/`、`/account/`）、Better AuthのエンドポイントのURL（`/api/auth/*`。[認証](auth.md#サーバーの構成)）が、ユニット一覧のURL（`/<科目ID>/`）や出題画面のURLと重なるためである。`curriculum.yaml`の科目IDと、科目単体のプロジェクトのintegrationの設定の`subject`のどちらでも、予約名であることを理由としてビルドを失敗させる。ユニットIDはURLの1階層目に現れないため、これらの名前を使える。

## ビルド時の検証

[教材の構成](content-schema.md#ビルド時の検証)の検証に、次の条件を加える。いずれも、ファイルと理由を表示してビルドを失敗させる。

| 対象 | 条件 |
| --- | --- |
| integrationの設定 | [astro.config.mjs](#astroconfigmjs)の表で、ビルドを失敗させる組み合わせに該当する |
| Astroの設定 | `srcDir`、`publicDir`、`outDir`が既定値と異なる |
| 取得元 | `sources`のキーが`subjects`にない |
| 取得元 | パスが`./`で始まらない、またはプロジェクトのルートの中のディレクトリ（ルート自体を除く）を指さない |
| 取得元 | パッケージが`dependencies`にない、または解決できない |
| 取得元 | 取得元に`subject.yaml`がない |
| 取得元 | 同じ取得元を、複数の科目IDに対応させている |
| ID | 科目IDまたはユニットIDが[予約名](#予約名)である |

## フレームワークのリポジトリ

```
package.json           name: oslaf
src/                   integrationと、公開APIのエントリーポイント
src/internal/          integrationが内部で参照するエントリーポイント
requirements.txt       ビルドに使うPythonのパッケージ
tex-packages.txt       ビルドに使うTeX Liveと図の変換のaptのパッケージ
docker/dev.Dockerfile  テスト用のイメージ
examples/curriculum/   カリキュラムのプロジェクトの雛形
examples/cloudflare/   Cloudflare Workersで動かすカリキュラムのプロジェクトの雛形
examples/subject/      科目のリポジトリの雛形
tests/                 テストとテスト用の教材
docs/                  仕様書
```

| エントリーポイント | ファイル |
| --- | --- |
| `.` | `src/index.ts`（integration） |
| `./content` | `src/content.ts`（コレクション） |
| `./actions` | `src/actions.ts`（Actions） |
| `./internal/*` | `src/internal/*`（ページ、コンポーネント、loader、remarkプラグイン、DB、認証、図の変換） |

- `requirements.txt`は、matplotlibとnumpyをバージョンを固定して挙げる。科目のmatplotlibのスクリプトは、このパッケージのみを使える。ほかのパッケージが必要な場合は、フレームワークの`requirements.txt`に追加する（利用者がDockerfileを変更せずに済むようにするため）
- `tex-packages.txt`は、Debianのaptのパッケージ名を1行に1つ挙げる。`mupdf-tools`は`dvisvgm --pdf`が使う（Debian trixieのGhostscript 10.05には`dvisvgm`が対応していないため）
- `peerDependencies`と`engines`は、[対応するバージョン](#対応するバージョン)の表のとおりとする

- npmのgit依存はリポジトリのルートのパッケージのみを取り込むため、フレームワークのパッケージはルートに置く。`files`には`src`、`requirements.txt`、`tex-packages.txt`を挙げる
- `.astro`、`.ts`、`.tsx`のソースをそのまま配布し、パッケージのビルド手順と`prepare`スクリプトは設けない。Astroは、`astro`を`peerDependencies`に持つパッケージを、Viteで変換する対象に含めるためである（`node_modules`にコピーしたパッケージで、`.ts`のintegrationのエントリーポイントと`.tsx`のコンポーネントのビルドを確認した）
- `examples/curriculum`と`examples/cloudflare`は、フレームワークを`file:../..`、`examples/subject`を`file:../subject`で参照する。`examples/subject`は、`devDependencies`のフレームワークを`file:../..`で参照する。利用者が雛形としてコピーする場合は、gitのタグの参照に書き換える
- `npm create`による雛形の作成は、名称（仮称）の確定後に検討する

## Dockerfile

カリキュラムのプロジェクトに置き、ビルドコンテキストはプロジェクトのルートとする。`examples/curriculum/Dockerfile`を雛形とする。

- ビルド用のステージに、Node.js、git（ベースのイメージに含まれる）、Python、TeX Live、Chromiumを導入し、`npm ci`と`astro build`を実行する。実行用のステージは、Node.js、`dist`、本番用の`node_modules`のみとする
- PythonとTeX Liveのパッケージは、`node_modules/oslaf/requirements.txt`と`node_modules/oslaf/tex-packages.txt`から導入する。Chromiumは、フレームワークの依存に含まれるPlaywrightのバージョンで導入する。フレームワークの更新で必要なパッケージが変わっても、利用者がDockerfileを変更する必要はない
- フレームワークの`dependencies`は、ビルドにのみ使うもの（Playwrightなど）も本番用の`node_modules`に含まれるため、[ライセンス](tech-stack.md#決定)の確認の対象とする
- 科目のmatplotlibのスクリプトは、フレームワークの`requirements.txt`のパッケージのみを使える（[フレームワークのリポジトリ](#フレームワークのリポジトリ)）。Pythonの`venv`の作成に使う`python3-venv`は、フレームワークの更新で変わらないため、Dockerfileに直接書く

| ステージ | ベース | 内容 |
| --- | --- | --- |
| ビルド | `node:22-trixie` | `npm ci`、`python3-venv`と`tex-packages.txt`のaptのパッケージ、`/opt/venv`に`requirements.txt`、`npx playwright install --with-deps chromium`、`astro build`、`npm prune --omit=dev`、図の変換のキャッシュ（`node_modules/.cache`）の削除 |
| 実行 | `node:22-trixie-slim` | `dist`、`node_modules`、`package.json`。作業ディレクトリは`/app`、`NODE_ENV=production`、`HOST=0.0.0.0`、`PORT=4321`。`/app/data`をボリュームとし、`node`ユーザーに書き込みを許可する。`node`ユーザーで`node dist/server/entry.mjs`を起動 |

DBのファイルは`/app/data/oslaf.db`となる（[進捗と表示状態の保存](progress.md#dbの実装)）。認証の環境変数（[認証の設定](#認証の設定)）は、`docker run -e`などで実行時に与える。Dockerfileには書かない。

## Cloudflare

アダプターに`@astrojs/cloudflare`を指定し、Cloudflare Workersで動かす構成。[Issue #36](https://github.com/Hue-215/OSLAF/issues/36)で、試運転のために追加した。`examples/cloudflare`を雛形とする。

```
package.json
astro.config.mjs
wrangler.jsonc
curriculum.yaml
src/content.config.ts
src/actions/index.ts
.gitignore
```

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import oslaf from 'oslaf';

export default defineConfig({
  adapter: cloudflare({ imageService: 'compile' }),
  session: false,
  integrations: [oslaf()],
});
```

```jsonc
// wrangler.jsonc
{
  "name": "oslaf-example",
  "compatibility_date": "2026-11-01",
  "d1_databases": [
    { "binding": "OSLAF_DB", "database_name": "oslaf", "database_id": "<npx wrangler d1 create の出力のID>" }
  ]
}
```

- `package.json`の`dependencies`は、フレームワーク、科目、Astro、`@astrojs/cloudflare`、`wrangler`とする
- `imageService: 'compile'`は、教材の画像を静的生成のページでのみ使い、実行時の画像変換（Cloudflare Images）が不要なためである。`session: false`は、セッションを使わないため、KVのバインディングを作らないためである
- D1のバインディングの名前は`OSLAF_DB`とする（[DBの実装](progress.md#dbの実装)）。ローカル（`astro dev`、`astro preview`）では、`database_id`は任意の値でよい。`nodejs_compat`の互換性フラグは不要
- npm 11.20以降では`workerd`のインストールスクリプトが既定で実行されないが、承認（`allowScripts`）は不要。実行しなくても、ビルドと`astro preview`が動作することを`examples/cloudflare`のE2Eで確認している（`astro dev`は、`@astrojs/cloudflare` 14.4.9で手動で確認した）
- ローカルでは、`astro dev`と`astro preview`が、`.wrangler/state`のローカルのD1を使う。`.gitignore`に`.wrangler/`を加える

公開の手順は次のとおり。ビルドには図の変換のツール（TeX Live、Python、Chromium）と、図の変換の隔離（[変換の隔離](content-schema.md#変換の隔離)。Landlockが有効なLinux 6.2以降）が必要なため、Cloudflareのビルド環境（Workers Builds）ではなく、ツールを導入したLinuxのコンテナでビルドしてから公開する。コンテナには、[Dockerfile](#dockerfile)のビルド用のステージと同じパッケージのイメージ（フレームワークの`docker/dev.Dockerfile`など）を使う。

1. `npx wrangler d1 create oslaf`でD1を作成し、出力のIDを`wrangler.jsonc`の`database_id`に書く
2. コンテナの中で`astro build`を実行する。Cloudflareのトークンは、コンテナに渡さない。科目の図のスクリプトがビルドの環境で実行されるため
3. コンテナの外で`npx wrangler deploy`を実行する

macOSなどでネイティブにビルドする場合は、図の変換を隔離できないため、ビルドが失敗する。すべての科目を信頼できる場合のみ、`OSLAF_UNSAFE_FIGURES=1`で隔離せずにビルドできる（公開のビルドでは使わない）。

認証の環境変数（[認証の設定](#認証の設定)）の保管場所は、[設定値の保管場所](#設定値の保管場所)に従う。ローカルでは、シークレットを`.dev.vars`に書く。`.dev.vars`はシークレットを含むため、`.gitignore`に加える。

| コマンド | 使う設定 | `.dev.vars`の場所 |
| --- | --- | --- |
| `astro dev` | プロジェクトのルートの`wrangler.jsonc` | プロジェクトのルート |
| `astro preview` | ビルドが生成した`dist/server/wrangler.json` | `dist/server/`（ビルドの後に、ルートの`.dev.vars`をコピーする） |

wranglerは、使う設定ファイルの隣の`.dev.vars`を読む。`astro preview`はビルドが生成した設定を使うため、ルートの`.dev.vars`を読まない（`@astrojs/cloudflare` 14.4.9で確認した）。`dist/`はビルドのたびに作り直される。

認証を設定しない場合、進捗は固定のユーザー`local`に保存する（[動作のモード](auth.md#動作のモード)）。公開したURLを共有すると、開いた全員の進捗が1つにまとまる。

### 設定値の保管場所

この項と[テーブルの移行](#テーブルの移行)、[環境の分け方](#環境の分け方)は、[Issue #58](https://github.com/Hue-215/OSLAF/issues/58)で決定した。

| 値 | 保管場所 |
| --- | --- |
| `OSLAF_AUTH_URL`、クライアントID | `wrangler.jsonc`の`vars`（コミットする） |
| D1の`database_id` | `wrangler.jsonc`の`d1_databases`（コミットする。アカウントの認証なしに使えないため、秘密情報ではない） |
| `OSLAF_AUTH_SECRET`、クライアントのシークレット | Workersのシークレット（`npx wrangler secret put`） |
| CloudflareのAPIトークン | デプロイを実行する環境のみ（GitHub Actionsでは、リポジトリのシークレット） |

- 認証のシークレットは、Workersのみに保管し、GitHubなどのデプロイの環境に置かない。デプロイの環境から漏えいしても、認証のシークレットが流出しないようにするためである。Workersのシークレットは`wrangler deploy`の後も残るため、Workerを削除して再作成した場合のみ再設定する
- APIトークンは、対象のアカウントに限り、デプロイに必要な権限のみとする。必要な権限と、GitHub Actionsでの設定は[Issue #59](https://github.com/Hue-215/OSLAF/issues/59)で決める
- `OSLAF_AUTH_SECRET`を変更すると、すべてのセッションが無効になる。漏えいした場合に変更する

### テーブルの移行

D1のテーブルの作成と移行は、Workerが実行時に行う（[DBの実装](progress.md#dbの実装)、[マイグレーション](auth.md#マイグレーション)）。

テーブルの作成か移行に失敗すると、DBを使う処理（ユニット一覧、マップ、ログイン画面、アカウント画面、Action、`/api/auth/*`）はエラーとなり、ページは500となる。原因は、`Cannot create the tables in D1 binding "OSLAF_DB"`か`Cannot add column`を含むメッセージでサーバーのログに残る。次の要求で再試行するため、一時的な失敗は自動的に回復する。デプロイの直後から失敗が続く場合は、次のとおり対処する。

1. `npx wrangler tail`で原因を確認する
2. `npx wrangler rollback`で直前のバージョンに戻す。直前のバージョンも、テーブルと列を追加した後のDBで動作する（[マイグレーション](auth.md#マイグレーション)）。Workersのバージョンは作成時点のシークレットを含むため、漏えいにより`OSLAF_AUTH_SECRET`を変更した後は、変更前のバージョンに戻さない（wranglerは、シークレットが変更されている場合に確認を求める）
3. 原因を修正して、デプロイする

データが失われた場合は、[バックアップと復元](#バックアップと復元)に従う。

### 環境の分け方

本番の環境のみを標準とし、雛形の`wrangler.jsonc`も本番の1組のみとする。移行は追加のみのため（[マイグレーション](auth.md#マイグレーション)）、デプロイの前に検証する必要性が低い。ステージングの環境を作る場合は、次のとおりとする。

- `wrangler.jsonc`の`env.staging`に、本番と別のWorkerの名前、D1、`vars`、ドメインを書く
- OAuthのクライアントは、リダイレクトURIが異なるため、本番と別に作成する
- 環境は、ビルド時の環境変数`CLOUDFLARE_ENV=staging`で選択する。`@astrojs/cloudflare`は、選択した環境の設定を`dist/server/wrangler.json`に書き出し、`wrangler deploy`はその設定で公開する。`wrangler deploy`の`--env`は無視され、最後にビルドした環境に公開されるため、付けない
- `wrangler secret put`・`wrangler tail`・`wrangler rollback`・`wrangler d1`は、ルートの`wrangler.jsonc`を読むため、`--env staging`を付ける

### バックアップと復元

[Issue #60](https://github.com/Hue-215/OSLAF/issues/60)で決定した。

D1のバックアップは、Time Travelのみとする。Time Travelは設定なしで常に有効である。過去7日（Workers Free）または30日（Workers Paid）以内の任意の時刻（分単位）に復元できる。

- 定期的なエクスポートは、標準としない。DBに保存する値は、進捗と、プロバイダーから再取得できるユーザーの情報のみで、失った場合の影響が学習の記録に限られ、エクスポートには保管場所・保管期間と個人情報の複製の管理が必要となるためである
- 保持期間を過ぎてから発見した破損は復元できない。DBを削除した場合も、削除後の履歴の有無がCloudflareの文書に記載されていないため、復元できないものとして扱う
- 長期の保管が必要な場合は、利用者が`npx wrangler d1 export OSLAF_DB --remote --output=<ファイル>`でSQLのファイルに書き出す。実行中は、DBへの他の要求が待機する。ファイルには、個人情報とセッションのトークン（[保存する個人情報](auth.md#保存する個人情報)）が含まれるため、リポジトリやGitHub Actionsのartifactに置かない

`wrangler d1`のコマンドは、プロジェクトのルートで、バインディングの名前`OSLAF_DB`を指定して実行する。DBの名前を指定すると、設定にない名前はアカウントから検索されるため、`--env staging`を付けても本番のDBを操作するおそれがある。

復元は、DBを直接上書きし、実行中のクエリを中断する。手順は次のとおりとする。

1. `npx wrangler d1 time-travel restore OSLAF_DB --timestamp=<時刻>`で復元する。時刻は、Unix時間（秒）かRFC 3339の形式とする。出力された復元前のブックマークを記録する
2. 戻した時刻より後に、テーブルか列を追加したバージョンをデプロイしていた場合は、`npx wrangler deploy`で再デプロイする。既存のisolateは、テーブルの作成と移行に成功済みのため、再実行しない（[DBの実装](progress.md#dbの実装)）
3. 誤った時刻に復元した場合は、`npx wrangler d1 time-travel restore OSLAF_DB --bookmark=<記録したブックマーク>`で元に戻す

戻した時刻より後の進捗とセッションは失われ、その間にログインしたユーザーは再ログインが必要となる。その間にログアウトしたセッションは、期限まで再び有効になる。

## 認証の設定

ユーザーごとに進捗を保存するには、GoogleかGitHub（または両方）のOAuthのクライアントを作成し、環境変数を設定する。環境変数の一覧と誤りの扱いは[認証](auth.md#設定)に従う。

1. GoogleはGoogle Cloudのコンソールで「OAuthクライアントID」（ウェブアプリケーション）を、GitHubは「OAuth App」を作成する。リダイレクトURIは`<OSLAF_AUTH_URL>/api/auth/callback/google`、`<OSLAF_AUTH_URL>/api/auth/callback/github`とする
2. `OSLAF_AUTH_SECRET`に、32文字以上のランダムな文字列（`openssl rand -base64 32`の出力など）を設定する
3. `OSLAF_AUTH_URL`と、作成したクライアントのIDとシークレットを設定する

フレームワークは、ログインへの大量の要求を制限しない（[大量の要求への対策](auth.md#大量の要求への対策)）。公開する場合は、利用者の環境で制限する。

| 構成 | 方法 |
| --- | --- |
| Cloudflare Workers | CloudflareのWAFのレート制限のルールで、`/api/auth/`で始まるパスへの要求を制限する |
| Docker | 前段のリバースプロキシ（nginxの`limit_req`など）で、`/api/auth/`で始まるパスへの要求を制限する |

## 確認項目

次の確認項目は、[Issue #6](https://github.com/Hue-215/OSLAF/issues/6)（Astroの雛形作成と問題タイプ1種の実装）で自動テストとして実装する。アダプターとCloudflareの確認項目は[Issue #36](https://github.com/Hue-215/OSLAF/issues/36)で実装する。テストの基盤は[テスト](testing.md)に従う。

Cloudflareへの公開（[公開の手順](#cloudflare)）と本番のD1での動作は、Cloudflareのアカウントが必要なため自動テストの対象外とし、手動で確認する。

`examples/`のプロジェクトは、`npm install --install-links`でインストールしてテストする。`file:`の依存を`npm pack`と同じ内容で取り込み、gitのタグで取得した場合と揃えるためである。

Dockerfileの確認項目は、Dockerを必要とするため、通常のテストと分けてCIで実行する。フレームワークと`examples/subject`を`npm pack`し、`examples/curriculum`を一時ディレクトリにコピーして、依存をtarballの参照に書き換えてからビルドする。gitのタグで依存を取得する経路は、自動テストの対象外とする。

| 仕様 | 確認項目 |
| --- | --- |
| 構成 | `examples/curriculum`が、ビルドでき、起動したサーバーでユニット一覧とレッスンのページを表示する |
| 科目の取得元 | `sources`でパッケージを指定した科目、パスの科目、`sources`を省略した科目（`./<科目ID>`）が、すべてユニット一覧に表示される |
| 科目の取得元 | パッケージの科目のレッスンで、数式がKaTeXで変換され、問題数が数えられる |
| 科目のディレクトリ | ルートの直下の`subject.yaml`を含まないディレクトリ（`scripts`）と、取得元に指定した`./subjects/phys`の親の`subjects`が、未列挙の科目として誤りにならない |
| 再エクスポート | 再エクスポートの2ファイルのみで、レッスンの完了の記録（`completeLesson`）が動作する |
| integrationの設定 | `subject`と`curriculum.yaml`の4通りの組み合わせが、表のとおりに動作する |
| 科目単体のプレビュー | `examples/subject`が、`curriculum.yaml`なしでビルドでき、その科目のユニット一覧を表示し、レッスンで数式の変換と問題数の数え上げが行われる |
| 科目のリポジトリ | `examples/subject`の`npm pack`の結果に、`astro.config.mjs`、`src`、`node_modules`が含まれない |
| 予約名 | プロジェクトのルートの`node_modules`、`src`、`.`で始まるディレクトリにMDXや`subject.yaml`があっても、教材の検証の対象にならない |
| 予約名 | 科目IDに`src`、ユニットIDに`dist`を使うと、予約名であることを理由としてビルドが失敗する |
| 予約名 | `curriculum.yaml`の科目IDと、integrationの設定の`subject`に`map`を使うと、予約名であることを理由としてビルドが失敗する。ユニットIDの`map`ではビルドが成功する（[Issue #16](https://github.com/Hue-215/OSLAF/issues/16)で実装） |
| ビルド時の検証 | 本書の検証の表の各条件について、該当する誤りを1つだけ含むサンプルで、ファイルと理由を表示してビルドが失敗する。取得元は、少なくとも`subjects/phys`（`./`で始まらないため、パッケージ名として扱い、`dependencies`にない誤りになる）、`../x`（ルートの外）、`./`（ルート自体）で確認する |
| 公開API | フレームワークの`package.json`の`exports`が、`.`、`./content`、`./actions`、`./internal/*`のみである |
| フレームワークのリポジトリ | フレームワークの`npm pack`の結果に、`examples`と`docs`が含まれない |
| アダプター | 対応しないアダプター（名前が`@astrojs/vercel`の最小のアダプター）を指定すると、`Unsupported adapter`とアダプター名を表示してビルドが失敗する。アダプターを指定しないと、`No adapter is set`を表示してビルドが失敗する |
| アダプター | 対応しないアダプターと教材の誤り（`curriculum.yaml`がない）を同時に含むと、`Unsupported adapter`を表示し、教材の誤りの行を表示しない |
| アダプター | フレームワークの`package.json`の`peerDependencies`に`@astrojs/node`と`@astrojs/cloudflare`があり、`peerDependenciesMeta`で両方が省略可能である |
| Cloudflare | ローカルのD1の状態を消して、認証なしの`examples/cloudflare`を`astro preview`で起動し、レッスンを完了画面まで進めると、D1に`user_id`が`local`、`lesson_id`がそのレッスンの行が追加され、ユニット一覧で完了と表示される。workerdで静的生成したレッスンのページで、数式がKaTeXで変換され、出題画面が操作できる |
| Dockerfile | `examples/curriculum`の`docker build`が成功し、起動したコンテナでユニット一覧を表示する。レッスンを完了画面まで進めると、ユニット一覧で完了と表示される（実行用のステージでDBが動作する） |
