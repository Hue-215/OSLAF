# 配布とリポジトリの構成

フレームワークの配布方法と、フレームワーク・カリキュラム・科目のリポジトリの構成。[Issue #5](https://github.com/Hue-215/OSLAF/issues/5)で決定した。用語は[ユニット一覧とマップ](unit-list.md#用語)、ファイル構成とIDは[教材の構成](content-schema.md)に従う。

## 構成

フレームワークは、Astroのintegrationとして配布する。公開するカリキュラムのリポジトリ（以下、カリキュラムのプロジェクト）が、フレームワークと科目を依存として取り込み、ビルドする。

| リポジトリ | 内容 | 依存 |
| --- | --- | --- |
| フレームワーク | integration、ページ、出題画面、DB、Actions、認証 | Astro（peerDependencies） |
| カリキュラムのプロジェクト | `curriculum.yaml`、自作の科目、Astroの設定 | フレームワーク、Astro、他のリポジトリの科目。サーバー保存の構成では、加えてアダプター（`@astrojs/node`か`@astrojs/cloudflare`） |
| 科目 | `subject.yaml`とレッスンのMDX、図のソース | フレームワーク（peerDependencies） |

フレームワークと科目は、カリキュラムのプロジェクトの`npm install`で`node_modules`に取得し、`package-lock.json`でバージョンを固定する。

配布には、gitのタグ（`github:<所有者>/<リポジトリ>#<タグ>`）を使う。タグは`package.json`の`version`に`v`を付けた値とする。版の決め方とリリースの手順は[リリース](release.md)に従う。取得元は公開リポジトリを想定する。npmのレジストリへの公開と、非公開リポジトリの認証は、必要になった時点で検討する。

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
src/actions/index.ts             サーバー保存の構成のみ
<ディレクトリ>/subject.yaml ...   自作の科目（任意）
```

進捗の保存先により、ブラウザ保存の構成（標準）とサーバー保存の構成（試験的な機能で、利用を推奨しない）がある（[進捗と表示状態の保存](progress.md#構成)）。本節の例はブラウザ保存の構成とし、サーバー保存の構成の違いは各項に示す。

本節と次節の例のうち、フレームワークのタグと、科目の`peerDependencies`の`oslaf`の範囲は、リリースのたびに最新の版に合わせる（[リリース](release.md#1-版の更新)）。その他のバージョンは本書の作成時の値とし、最新の値は`examples/`の各ファイルを参照する。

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

利用者が依存に追加するのは、フレームワーク、科目、Astro、[アダプター](#アダプター)とする。MDX、React、`@astrojs/markdown-remark`とremark・rehypeのプラグイン、Typstのコンパイラー（typst.ts）は、フレームワークの`dependencies`に含める。

### astro.config.mjs

```js
// ブラウザ保存の構成
import { defineConfig } from 'astro/config';
import oslaf from 'oslaf';

export default defineConfig({
  integrations: [oslaf({ progress: 'browser' })],
});
```

```js
// サーバー保存の構成（試験的な機能）
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import oslaf from 'oslaf';

export default defineConfig({
  adapter: node({ mode: 'standalone' }),
  integrations: [oslaf({ progress: 'server' })],
});
```

サーバー保存の構成では、アダプターを利用者が指定する（[アダプター](#アダプター)）。MDX、React、Markdownの処理系は、integrationが追加・設定する。`srcDir`、`publicDir`、`outDir`は既定値とする。

| 設定 | 型 | 内容 |
| --- | --- | --- |
| `progress` | `'browser'`か`'server'`（必須） | 進捗の保存先（[進捗と表示状態の保存](progress.md#構成)）。`'browser'`はブラウザ保存の構成、`'server'`はサーバー保存の構成（試験的な機能）とする |
| `subject` | 文字列 | 指定すると科目単体のプロジェクトとなり、プロジェクトのルートを、この値を科目IDとする科目として読む（[科目単体のプレビュー](#科目単体のプレビュー)）。省略時は、カリキュラムのプロジェクトとして読む |

| `subject` | ルートの`curriculum.yaml` | 動作 |
| --- | --- | --- |
| 省略 | あり | カリキュラムのプロジェクトとして読む |
| 省略 | なし | ビルドを失敗させる |
| 指定 | なし | 科目単体のプロジェクトとして読む |
| 指定 | あり | ビルドを失敗させる |

`progress`は省略できない。ブラウザ保存の構成を標準とし、サーバー保存の構成を試験的な機能とするため、どちらの構成かを暗黙に決めず、常に明示させる（[Issue #37](https://github.com/Hue-215/OSLAF/issues/37)で追加した。v0.1.0の公開前のため、版は変えない）。`subject`とは組み合わせてよい。

| 条件 | エラー |
| --- | --- |
| `progress`を省略した | `The progress option is required. Set progress to "browser" or "server" in oslaf()` |
| `progress`が`'browser'`・`'server'`以外 | `Unsupported progress storage "<値>". Use "browser" or "server"` |
| `progress: 'browser'`で、アダプターを指定した | `An adapter cannot be used when progress is "browser". Remove the adapter` |

- ブラウザ保存の構成では、要求ごとに描画するページがなく、アダプターは使われない。組み合わせを1つに限り、確認する構成を増やさないため、アダプターの指定を誤りとする
- ブラウザ保存の構成では、`src/actions/index.ts`を置かない。置いた場合は、Astro自身の誤り（`ActionsWithoutServerOutputError`。アダプターがなく、要求ごとに描画するページもない構成でActionsを定義した場合の誤り）でビルドが失敗する
- これらの判定は、アダプターの判定と同じく、教材の検証より前に行う

### アダプター

サーバー保存の構成のアダプターは、`@astrojs/node`（standalone）か`@astrojs/cloudflare`とする。integrationが`config.adapter`の名前を見て、進捗のDBを切り替える（[DBの実装](progress.md#dbの実装)）。

| アダプター | 実行環境 | DB |
| --- | --- | --- |
| `@astrojs/node`（standalone） | Node.js（[Node.jsのサーバー](#nodejsのサーバー)） | SQLite |
| `@astrojs/cloudflare` | Cloudflare Workers（[Cloudflare](#cloudflare)） | D1 |

サーバー保存の構成で、上記以外のアダプターを指定した場合と、アダプターを指定しない場合は、`astro build`、`astro dev`などのコマンドを失敗させる。設定の誤りのため、[ビルド時の検証](#ビルド時の検証)の誤りとは別に、教材の検証より前に表示する。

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
// src/actions/index.ts（サーバー保存の構成のみ）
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

- パスは、`./`で始まり、プロジェクトのルートの中のディレクトリ（ルート自体を除く）を指すものとする（プロジェクトのディレクトリのみでビルドできるようにするため）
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

`astro.config.mjs`で`oslaf({ subject: '<科目ID>', progress: 'browser' })`を設定し、`npm run dev`でその科目だけを表示する。`progress`はどちらの構成でもよい（`examples/subject`は、出題画面と完了の記録のE2Eに使うため、サーバー保存の構成とする）。ここで指定する科目IDはプレビュー用で、カリキュラムで使う科目IDとは無関係とする。

### 科目のバージョン

科目の作成者は、次の変更でメジャーバージョンを上げる（1.0.0の前はマイナーバージョン）。

- ユニットIDまたはレッスンIDの変更・削除（カリキュラムの前提と、変更前の進捗が無効になる）
- `peerDependencies`の`oslaf`の範囲から、既存のバージョンを外す変更

## 予約名

次のディレクトリは、カリキュラムのプロジェクトでは科目のディレクトリ、科目単体のプロジェクトではユニットのディレクトリとして扱わず、教材の検証の対象から外す。

- `node_modules`、`src`、`public`、`dist`、`data`（DBの既定の保存先。[進捗と表示状態の保存](progress.md#dbの実装)）
- `.`で始まる名前

科目IDとユニットIDに`src`、`public`、`dist`、`data`を使うと、予約名であることを理由としてビルドを失敗させる（`node_modules`と`.`で始まる名前は、[ID](content-schema.md#id)の規則により使えない）。

科目IDには、さらに`map`、`login`、`account`、`api`を使えない。マップのURL（`/map/`。[ユニット一覧とマップ](unit-list.md#url)）、ログイン画面とアカウント画面のURL（`/login/`、`/account/`）、Better AuthのエンドポイントのURL（`/api/auth/*`。[認証](auth.md#サーバーの構成)）が、ユニット一覧のURL（`/<科目ID>/`）や出題画面のURLと重なるためである。`curriculum.yaml`の科目IDと、科目単体のプロジェクトのintegrationの設定の`subject`のどちらでも、予約名であることを理由としてビルドを失敗させる。ユニットIDはURLの1階層目に現れないため、これらの名前を使える。`login`・`account`・`api`は、それらのURLがないブラウザ保存の構成でも予約名とする。構成を変えても、科目IDが使えなくならないようにするため。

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
examples/static/       ブラウザ保存の構成のカリキュラムのプロジェクトの雛形
examples/curriculum/   サーバー保存の構成（Node.js）のカリキュラムのプロジェクトの雛形
examples/cloudflare/   サーバー保存の構成（Cloudflare Workers）のカリキュラムのプロジェクトの雛形
examples/subject/      科目のリポジトリの雛形
tests/                 テストとテスト用の教材
docs/                  仕様書
```

| エントリーポイント | ファイル |
| --- | --- |
| `.` | `src/index.ts`（integration） |
| `./content` | `src/content.ts`（コレクション） |
| `./actions` | `src/actions.ts`（Actions） |
| `./internal/*` | `src/internal/*`（ページ、コンポーネント、ページのスクリプト、loader、remarkプラグイン、DB、認証、数式と図の変換、同梱のTypstのパッケージとフォント） |

- `peerDependencies`と`engines`は、[対応するバージョン](#対応するバージョン)の表のとおりとする

- npmのgit依存はリポジトリのルートのパッケージのみを取り込むため、フレームワークのパッケージはルートに置く。`files`には`src`を挙げる。同梱のTypstのパッケージとフォントは`src/internal/typst/`に置き、`src`に含める
- `.astro`、`.ts`、`.tsx`のソースをそのまま配布し、パッケージのビルド手順と`prepare`スクリプトは設けない。Astroは、`astro`を`peerDependencies`に持つパッケージを、Viteで変換する対象に含めるためである（`node_modules`にコピーしたパッケージで、`.ts`のintegrationのエントリーポイントと`.tsx`のコンポーネントのビルドを確認した）
- `examples/static`、`examples/curriculum`、`examples/cloudflare`は、フレームワークを`file:../..`、`examples/subject`を`file:../subject`で参照する。`examples/subject`は、`devDependencies`のフレームワークを`file:../..`で参照する。利用者が雛形としてコピーする場合は、gitのタグの参照に書き換える
- `npm create`による雛形の作成は、必要になった時点で検討する

### ページのスクリプト

ページのブラウザで動くスクリプト（ブラウザ保存の構成の反映、ユニット一覧、マップ、ヘッダー、ログイン画面、アカウント画面）は、`src/internal/browser/`のTypeScriptで書き、integrationがrolldownでまとめてページにインラインで埋め込む（[Issue #84](https://github.com/Hue-215/OSLAF/issues/84)で決定）。ユニットの状態の計算と表示状態の定数（Cookieの名前と属性など）をサーバー側と`import`して共有し、保存先の読み書きの失敗の扱い、Cookieの読み書き、ページキャッシュからの復元の処理をページのスクリプトの間で共有するため。また、型チェックとリンターの対象とするため。

| 名前 | 入口 | 構成 |
| --- | --- | --- |
| `reflect` | `browser/reflect.ts`（[ユニット一覧とマップへの反映](progress.md#ユニット一覧とマップへの反映)、`/`から前回の科目への移動（[表示状態の読み書き](progress.md#表示状態の読み書き)）） | ブラウザ保存 |
| `unitList` | `browser/unit-list.ts`（スクロール位置の保存と復元、マップから選んだユニットへのスクロール） | 両方 |
| `map` | `browser/map.ts`（強調、ユニットの選択、遷移元の科目の列へのスクロール） | 両方 |
| `authHeader` | `browser/auth-header.ts`（[ヘッダー](auth.md#ヘッダー)の画像の切り替え） | サーバー保存 |
| `login` | `browser/login.ts`（[ログイン画面](auth.md#ログイン画面)） | サーバー保存 |
| `account` | `browser/account.ts`（[アカウント画面](auth.md#アカウント画面)） | サーバー保存 |

- integrationが、`astro:config:setup`で、構成（`progress`）が使う名前のスクリプトのみを、入口ごとにrolldownで1つのスクリプト（IIFE、圧縮）にまとめる。IIFEは複数の入口を1回のバンドルで出力できないため、入口ごとに別のバンドルとし、並行して実行する。開発サーバーとビルドで同じ処理とする
- 1件でもまとめるのに失敗すれば、スクリプトの名前と入口を表示して、ビルドと開発サーバーの起動を失敗させる。rolldownの警告も失敗とする。解決できない`import`（サーバー側のみのモジュールなど）は、警告のみで存在しないグローバル変数の参照として出力され、ブラウザでの実行時に初めて失敗するため
- 利用者のプロジェクトの`tsconfig.json`は使わない（`tsconfig: false`）。パッケージは`tsconfig.json`を含まず、rolldownが上位のディレクトリから見つけた設定に左右されるため
- まとめた結果は、インラインのスクリプトの要素を閉じる文字列（`</script`。大文字と小文字を区別しない）と、閉じる位置の判定を変える`<!--`の`<`を`\x3C`にする。`\x3C`は、文字列・テンプレート・正規表現（u・vフラグを含む）のいずれでも`<`と同じ意味になる。タグ付きテンプレートの`raw`の値のみが変わるため、ページのスクリプトでは、これらの文字列を`String.raw`などで使わない
- まとめたファイルは`addWatchFile`で監視し、変更すると開発サーバーが再起動して作り直す（自動テストの対象外）
- 仮想モジュール`virtual:oslaf/browser-scripts`が、名前からコードへの対応を渡す。ページは`InlineScript.astro`（`name`と`data-*`属性を受け取る）で、インラインのスクリプトとして埋め込む。構成でまとめていない名前を指定すると、描画時に例外とする
- インラインとし、パッケージの`.astro`のバンドルするスクリプト（`<script>`）を使わない。`node_modules`がシンボリックリンクの場合に開発サーバーで読み込めないため。また、モジュールのスクリプトは文書の解析の後に実行され、反映のスクリプトを他のスクリプトより前に同期的に実行できないため
- フレームワークの`.astro`（`src/`）に直接スクリプトを書かない。`<script>`は、JSONのデータと`InlineScript.astro`のもののみとする

## 静的ホスティング

ブラウザ保存の構成（[進捗と表示状態の保存](progress.md#ブラウザ保存の構成)）を、静的なファイルを配信するホスティングで動かす。[Issue #37](https://github.com/Hue-215/OSLAF/issues/37)で追加した。`examples/static`を雛形とする。

```
package.json
astro.config.mjs
curriculum.yaml
src/content.config.ts
```

- `package.json`の`dependencies`は、フレームワーク、科目、Astroとする。アダプターと`src/actions/index.ts`は置かない
- ビルドはNode.jsのみで行う（`npm ci`と`astro build`）。OSはLinuxかmacOSとする（Windowsでは数式と図を変換できない。[変換の制限](content-schema.md#変換の制限)）
- `dist/`の内容を、ホスティングのルートに置く。リンクはルートからのパス（`/map/`など）のため、`base`を設定した配置（GitHub Pagesのプロジェクトのサイト`https://<所有者>.github.io/<リポジトリ>/`など）では動作しない。Cloudflare Workersの静的なファイルの配信、GitHub Pagesのユーザー・組織のサイトか独自ドメインなどを使う
- 認証はなく、進捗は端末のブラウザごとに保存する。公開したURLを共有しても、進捗は端末ごとに分かれる
- 自動デプロイは設けない。CloudflareのAPIトークンをGitHubに置かずにWorkersへ公開する方法を[Issue #76](https://github.com/Hue-215/OSLAF/issues/76)で調べ、2026年12月時点のCloudflareの仕様では難しいため見送った（Workers Buildsの扱いは[Cloudflare](#cloudflare)に示す）

## Node.jsのサーバー

サーバー保存の構成（試験的な機能）で、`@astrojs/node`を使う場合の動かし方。`examples/curriculum`を雛形とする。

- `npm ci`と`astro build`でビルドし、`node dist/server/entry.mjs`で起動する。実行には`dist`、`node_modules`、`package.json`を使う。ビルドの後に`npm prune --omit=dev`で開発用の依存を除いてよい。変換のキャッシュ（`node_modules/.cache`）は実行に使わない
- 待ち受けのアドレスとポートは、`@astrojs/node`の環境変数`HOST`・`PORT`で指定する
- DBのファイルは、環境変数`OSLAF_DB_PATH`、省略時は作業ディレクトリの`data/oslaf.db`となる（[DBの実装](progress.md#dbの実装)）。コンテナで動かす場合は、このディレクトリを永続化する
- 認証の環境変数（[認証の設定](#認証の設定)）は、実行時に与える
- Dockerfileの雛形は設けない。ビルドに専用のツールが不要になり（[Issue #77](https://github.com/Hue-215/OSLAF/issues/77)）、Node.jsの一般的なDockerfileで足りるため

## Cloudflare

サーバー保存の構成（試験的な機能）で、アダプターに`@astrojs/cloudflare`を指定し、Cloudflare Workersで動かす構成。[Issue #36](https://github.com/Hue-215/OSLAF/issues/36)で、試運転のために追加した。`examples/cloudflare`を雛形とする。

```
package.json
astro.config.mjs
wrangler.jsonc
curriculum.yaml
src/content.config.ts
src/actions/index.ts
.gitignore
.github/workflows/deploy.yml
.github/scripts/check-artifact.mjs
```

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import oslaf from 'oslaf';

export default defineConfig({
  adapter: cloudflare({ imageService: 'compile' }),
  session: false,
  integrations: [oslaf({ progress: 'server' })],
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

ビルドはNode.jsのみで行える。Cloudflareのビルド環境（Workers Builds）でもビルドできる（[Issue #77](https://github.com/Hue-215/OSLAF/issues/77)で確認した）が、推奨しない。Workers Buildsはビルドと公開を同じ環境で行うため、手順2のようにトークンをビルドのプロセスから分けられない。また、2026年12月時点のCloudflareの仕様では、トークンの範囲をWorkerに限れず、アカウント内のすべてのWorker・KV・R2に及ぶ。使う場合は、カリキュラム専用のアカウントに限る（[Issue #76](https://github.com/Hue-215/OSLAF/issues/76)）。

公開の手順は次のとおり。

1. `npx wrangler d1 create oslaf`でD1を作成し、出力のIDを`wrangler.jsonc`の`database_id`に書く
2. `astro build`を実行する。Cloudflareのトークンは、ビルドのプロセスの環境変数に置かない。ビルドでは依存のコード（インストールスクリプトを含む）が実行されるため
3. `npx wrangler deploy`を実行する

認証の環境変数（[認証の設定](#認証の設定)）の保管場所は、[設定値の保管場所](#設定値の保管場所)に従う。ローカルでは、シークレットを`.dev.vars`に書く。`.dev.vars`はシークレットを含むため、`.gitignore`に加える。

| コマンド | 使う設定 | `.dev.vars`の場所 |
| --- | --- | --- |
| `astro dev` | プロジェクトのルートの`wrangler.jsonc` | プロジェクトのルート |
| `astro preview` | ビルドが生成した`dist/server/wrangler.json` | `dist/server/`（ビルドの後に、ルートの`.dev.vars`をコピーする） |

wranglerは、使う設定ファイルの隣の`.dev.vars`を読む。`astro preview`はビルドが生成した設定を使うため、ルートの`.dev.vars`を読まない（`@astrojs/cloudflare` 14.4.9で確認した）。`dist/`はビルドのたびに作り直される。

認証を設定しない場合、進捗は固定のユーザー`local`に保存する（[動作のモード](auth.md#動作のモード)）。公開したURLを共有すると、開いた全員の進捗が1つにまとまる。

### 自動デプロイ

[Issue #59](https://github.com/Hue-215/OSLAF/issues/59)で決定した。APIトークンの範囲は、[Issue #72](https://github.com/Hue-215/OSLAF/issues/72)で決定した。

`examples/cloudflare/.github/workflows/deploy.yml`を雛形とし、GitHub Actionsで`main`へのpushのたびに公開する。Actionsの画面から手動でも実行できる（`workflow_dispatch`）。手動の実行は、`main`を選んだ場合のみ公開し、ほかのブランチでは何もしない。公開の手順（ビルドの環境にトークンを渡さない）に合わせ、ビルドと公開を別のジョブに分ける。

| ジョブ | 環境 | 内容 | シークレット |
| --- | --- | --- | --- |
| `build` | `ubuntu-latest` | Node.jsの導入（`actions/setup-node`）、`npm ci`、`astro build`。`dist`をartifactとして保存する | なし |
| `deploy` | `ubuntu-latest` | 設定の確認、`npm ci --ignore-scripts`、artifactの取得と確認、`node node_modules/wrangler/bin/wrangler.js deploy --config dist/server/wrangler.json` | `CLOUDFLARE_API_TOKEN`（設定の確認と`wrangler deploy`のステップのみ） |

- ジョブは別の仮想マシンで実行されるため、`build`で動く依存のコードは、トークンに直接は到達できない。`build`のジョブは、シークレットを参照しない
- `build`は、ランナーに直接Node.jsを導入する。ビルドにNode.js以外のツールを要しないため、コンテナを使わない
- artifactは`dist`のみとする。`actions/upload-artifact`は既定で`.`で始まるファイルを除くため、`include-hidden-files: true`を指定する（`dist/client/.assetsignore`を含めるため）。ファイルがなければ失敗させ（`if-no-files-found: error`）、保持期間は1日とする（公開にのみ使い、`dist`は再ビルドで作れるため）
- `deploy`は、トークンを渡すステップでパッケージを取得しないよう、`package-lock.json`で固定した依存を別のステップで導入する。インストールスクリプトは、後に実行するwranglerを改ざんできるため実行しない（`npm ci --ignore-scripts`）。インストールスクリプトを実行せずに導入したwranglerで公開できることは、`wrangler deploy --dry-run`で手動で確認した（自動テストの対象外）。wranglerは、`npx`と`node_modules/.bin/wrangler`でなく、`node node_modules/wrangler/bin/wrangler.js`で実行する。`npx`は、ない場合に取得するためである。`node_modules/.bin`のリンクは、`--ignore-scripts`でも作られ、同じ名前のbinを宣言したほかの依存が先に作るとそちらを指すためである
- `deploy`は、同じ名前のartifactを`dist`にのみ取得する。ワークスペースの直下に展開すると、artifactに含めたファイルが`node_modules`などを上書きできるためである
- `build`のジョブで動く依存のコードは、`dist/server/wrangler.json`を書き換えられる。`wrangler deploy`は、設定に従ってコマンドを実行し（`build.command`、`containers`のDockerfileのビルド）、ファイルを読んでWorkerに同梱する（`text_blobs`、`wasm_modules`など）。また、`name`とバインディングで、同じアカウントのほかのWorkerとリソースを指せる。そのため、改ざんした設定から、トークンを持つステップでトークンを持ち出し、トークンの権限が及ぶほかのWorkerを上書きしたり、同じアカウントのほかのリソースをバインディングで読み書きしたりできる。`deploy`は、トークンを渡さないステップで、`.github/scripts/check-artifact.mjs`により次を確認し、違反すれば失敗させる
  - `dist/server/wrangler.json`と`dist/client/.assetsignore`がある
  - `@astrojs/cloudflare`が加える項目（`main`、`assets`、`rules`、`no_bundle`など）が、ビルドが生成する値と一致する
  - それ以外のすべての項目（`name`、`account_id`、`routes`、バインディングなど）が、コミットした`wrangler.jsonc`をwranglerが正規化した値（`unstable_readConfig`）と一致する。環境は、ビルドと同じ`CLOUDFLARE_ENV`で選ぶ
  - `dist/server`のすべてのファイルの`sourceMappingURL`が、同じディレクトリの`.map`のファイルを指す。wranglerは、`rules`と既定の規則（`.txt`、`.html`、`.sql`、`.bin`、`.wasm`）に一致するファイルをモジュールとし、種類を問わずこのファイルを読んで送るため、拡張子を問わずに確認する。行の分け方はwranglerに合わせ、`\n`で分けて前後の空白（`\r`やU+2028を含む）を除く
  - `dist`の下に、通常のファイルとディレクトリ以外（シンボリックリンク、FIFOなど）がない。wranglerは、リンク先のファイルをモジュールや静的なファイルとして読んで送るため。actions/download-artifactが展開時にリンクを作るかは未確認である。違反があれば、リンク先の設定を読んだりFIFOの読み取りで止まったりしないよう、ほかの確認を行わずに失敗させる
- 確認した設定を`--config dist/server/wrangler.json`で直接指定して公開する。ビルドが書き出す`.wrangler/deploy/config.json`は、artifactに含めない
- アダプターが加える項目と、wranglerがモジュールとソースマップを読む方法は、`@astrojs/cloudflare` 14.4.9とwrangler 4.169.1で確認した。どちらかの更新で項目が増えると公開が失敗するため、増えた項目がコマンドの実行やファイルの読み取りに使われないことを確認してから、スクリプトの`ADAPTER_KEYS`に加える。`unstable_readConfig`はwranglerの安定版でないAPIのため、wranglerの更新で動作しなくなった場合も公開が失敗する
- 確認は、既知の経路を塞ぐものである。確認の後も、wranglerはトークンを持って`dist`を処理するため、wranglerの未知の挙動からトークンに到達される可能性は残る。トークンの範囲は公開するWorkerのみとし（下記）、トークンが漏れても、ほかのWorkerを上書きできないようにする
- バインディングを持つWorkerの公開には、バインディング先のリソースの権限が不要である（[Workers roles and permissions](https://developers.cloudflare.com/workers/authorization/workers/#bindings)）。そのため、漏れたトークンで、同じアカウントのほかのリソース（D1、KV、R2など）をバインディングに指定して公開し、Workerを経由して読み書きできる。同じアカウントにほかの重要なデータを置く場合は、公開用の専用のアカウント（このカリキュラムのWorkerとD1のみを置く）を使う。専用のアカウントでは、トークンが漏れた場合の被害が、このWorkerとそのD1に限られる
- `build`のジョブで悪意のあるコードが動くと、トークンがなくても公開するWorkerを改ざんできる。これは確認でもトークンの範囲でも専用のアカウントでも防げないため、依存と科目は信頼できるものに限る
- 同じブランチの実行を、同時に1つのみ実行する（`concurrency`の`group`を`deploy-${{ github.ref }}`とし、`cancel-in-progress: false`）。ブランチごとに分けるのは、`main`以外を選んだ手動の実行（何もしない）が、待機中の`main`の実行を取り消さないためである。実行中の公開は中断しない。待機できる実行は1つのみで、さらに後のpushがあると、待機中の古い実行は取り消される。古い内容が新しい内容の後に公開されることはなく、最後のpushの内容が公開される
- 過去の実行を再実行すると、その実行のコミットの内容が公開され、新しい内容が古い内容に戻る。公開に失敗した場合の再実行は、最新の実行に対してのみ行う
- ワークフローの`GITHUB_TOKEN`の権限は、`contents: read`のみとする。checkoutは、認証情報を残さない（`persist-credentials: false`）
- `deploy`は、`CLOUDFLARE_API_TOKEN`か`CLOUDFLARE_ACCOUNT_ID`が空の場合、最初のステップで名前を表示して失敗する
- `wrangler deploy`に`--env`を付けない（[環境の分け方](#環境の分け方)）。ステージングに公開するワークフローを作る場合は、`build`のジョブに`CLOUDFLARE_ENV=staging`を与える
- アクションの版と固定は、[アクションの固定](repository.md#アクションの固定)に従う。雛形でもコミットのSHAで固定し、利用者が雛形を複製したときに固定も引き継がれるようにする。`cloudflare/wrangler-action`は使わない。wranglerのバージョンを`package-lock.json`で固定し、サードパーティのアクションを増やさないためである
- ビルドのキャッシュ（npmのパッケージ、数式と図の変換のキャッシュ）は設けない。必要になった時点で検討する
- 公開に失敗した場合と、公開後にテーブルの移行が失敗した場合は、[テーブルの移行](#テーブルの移行)に従う。`npx wrangler rollback`は、手元で実行する

GitHubのリポジトリには、次の値を設定する。認証のシークレットは、[設定値の保管場所](#設定値の保管場所)のとおりWorkersのみに置き、GitHubに置かない。

| 名前 | 種類 | 値 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | リポジトリのシークレット | CloudflareのAPIトークン |
| `CLOUDFLARE_ACCOUNT_ID` | リポジトリの変数（Variables） | CloudflareのアカウントID。秘密情報ではない。指定すると、wranglerがアカウントの一覧（`/accounts`と`/memberships`）を取得しないため、トークンにその取得の権限が不要となる |

APIトークンは、Cloudflareのダッシュボードの「Manage Account」→「Account API Tokens」で、アカウント所有のトークンとして作成し、次の権限のみを与える。範囲を個々のWorkerに限る方法は、Cloudflareの文書がアカウント所有のトークンで案内している（[Workers roles and permissions](https://developers.cloudflare.com/workers/authorization/workers/)）。

| 権限 | 範囲 | 用途 |
| --- | --- | --- |
| Workers / Editor | 「Specified Workers」で、`wrangler.jsonc`の`name`のWorkerのみ | Workerと静的なファイルの公開 |

- Editorは、既存のWorkerの更新・公開・名前の変更と、シークレットとバージョンの管理を許し、作成と削除を許さない。そのため、トークンの作成の前にWorkerを作成する（下記の初回の準備）。漏れたトークンで、シークレットの上書きと過去のバージョンへの切り替えもできる
- Workerを削除して再作成した場合は、トークンの範囲に再作成したWorkerが含まれることを確認し、含まれない場合は範囲を設定し直す
- D1の権限は与えない。テーブルの作成と移行はWorkerが実行時に行い（[テーブルの移行](#テーブルの移行)）、`wrangler deploy`はD1を操作しないためである
- 上記の権限で、D1のバインディングと静的なファイルを含むWorkerを`workers.dev`のサブドメインに公開できることを、Cloudflareのアカウントを使って手動で確認する。`wrangler deploy`がアカウント単位のAPI（`workers.dev`のサブドメインの取得など）を呼ぶ場合に、Worker単位のEditorで足りるかを文書から判断できないためである。画面の項目名（「Specified Workers」など）も、同時に確認する
- ルートを使う場合は、Zone / Workers Routes / Write を対象のゾーンに限って追加する。カスタムドメインは、Worker単位のロールに未対応である（2026年12月時点の[Cloudflareの文書](https://developers.cloudflare.com/workers/authorization/workers/#limitations)）。`wrangler.jsonc`でカスタムドメインを管理するとトークンの範囲を広げることになり、ほかのWorkerの上書きを防げなくなる。そのため、カスタムドメインはダッシュボードで設定する。設定したカスタムドメインが、`wrangler.jsonc`に記載のない状態の公開で外れないことを、手動で確認する

初回の準備は、次の順に行う。

1. `examples/cloudflare`を、`.github`（`.`で始まるため、コピーで漏れやすい）を含めてコピーし、依存の`file:`の参照をgitのタグに書き換える（[フレームワークのリポジトリ](#フレームワークのリポジトリ)）
2. `npm install`で`package-lock.json`を生成し、コミットする（ワークフローの`npm ci`が使う。フレームワークのリポジトリは、`examples`のロックファイルを管理しない）
3. 公開に使うCloudflareのアカウントを決める（専用のアカウントの要否は[自動デプロイ](#自動デプロイ)に従う）。`npx wrangler d1 create oslaf`でD1を作成し、`database_id`を`wrangler.jsonc`に書く。認証を使う場合は、`vars`に`OSLAF_AUTH_URL`とクライアントIDを書く
4. 認証を使う場合は、`npx wrangler secret put`でシークレットを設定する。Workerがまだない場合は、wranglerがシークレットのみのWorkerを作成する
5. Workerがまだない場合（認証を使わない場合）は、Cloudflareのダッシュボードの「Workers & Pages」で、`wrangler.jsonc`の`name`と同じ名前のWorkerを「Hello World」のテンプレートで作成する。内容は最初の公開で置き換わる
6. APIトークンを作成し、GitHubのリポジトリに`CLOUDFLARE_API_TOKEN`と`CLOUDFLARE_ACCOUNT_ID`を設定する
7. `main`にpushする

### 設定値の保管場所

この項と[テーブルの移行](#テーブルの移行)、[環境の分け方](#環境の分け方)は、[Issue #58](https://github.com/Hue-215/OSLAF/issues/58)で決定した。

| 値 | 保管場所 |
| --- | --- |
| `OSLAF_AUTH_URL`、クライアントID | `wrangler.jsonc`の`vars`（コミットする） |
| D1の`database_id` | `wrangler.jsonc`の`d1_databases`（コミットする。アカウントの認証なしに使えないため、秘密情報ではない） |
| `OSLAF_AUTH_SECRET`、クライアントのシークレット | Workersのシークレット（`npx wrangler secret put`） |
| CloudflareのAPIトークン | デプロイを実行する環境のみ（GitHub Actionsでは、リポジトリのシークレット） |

- 認証のシークレットは、Workersのみに保管し、GitHubなどのデプロイの環境に置かない。デプロイの環境から、認証のシークレットの値を直接読み取れないようにするためである。ただし、公開の権限があれば、シークレットを読んで外部に送るコードを公開できる。そのため、APIトークンが漏えいした場合は、`OSLAF_AUTH_SECRET`とクライアントのシークレットも変更する。Workersのシークレットは`wrangler deploy`の後も残るため、Workerを削除して再作成した場合のみ再設定する
- APIトークンは、公開するWorkerに限り、デプロイに必要な権限のみとする。必要な権限と、GitHub Actionsでの設定は[自動デプロイ](#自動デプロイ)に従う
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
- ステージングのWorkerも事前に作成し、ステージング用のAPIトークンをそのWorkerに限って作成する（[自動デプロイ](#自動デプロイ)）。本番と同じアカウントに置くと、ステージングのトークンが漏れた場合に、バインディングで本番のD1を読み書きできる。避ける場合は、ステージングを別のアカウントに置く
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

サーバー保存の構成（試験的な機能）で、ユーザーごとに進捗を保存するには、GoogleかGitHub（または両方）のOAuthのクライアントを作成し、環境変数を設定する。環境変数の一覧と誤りの扱いは[認証](auth.md#設定)に従う。

1. GoogleはGoogle Cloudのコンソールで「OAuthクライアントID」（ウェブアプリケーション）を、GitHubは「OAuth App」を作成する。リダイレクトURIは`<OSLAF_AUTH_URL>/api/auth/callback/google`、`<OSLAF_AUTH_URL>/api/auth/callback/github`とする
2. `OSLAF_AUTH_SECRET`に、32文字以上のランダムな文字列（`openssl rand -base64 32`の出力など）を設定する
3. `OSLAF_AUTH_URL`と、作成したクライアントのIDとシークレットを設定する

フレームワークは、ログインへの大量の要求を制限しない（[大量の要求への対策](auth.md#大量の要求への対策)）。公開する場合は、利用者の環境で制限する。

| 構成 | 方法 |
| --- | --- |
| Cloudflare Workers | CloudflareのWAFのレート制限のルールで、`/api/auth/`で始まるパスへの要求を制限する |
| Node.js | 前段のリバースプロキシ（nginxの`limit_req`など）で、`/api/auth/`で始まるパスへの要求を制限する |

## 確認項目

次の確認項目は、[Issue #6](https://github.com/Hue-215/OSLAF/issues/6)（Astroの雛形作成と問題タイプ1種の実装）で自動テストとして実装する。アダプターとCloudflareの確認項目は[Issue #36](https://github.com/Hue-215/OSLAF/issues/36)、自動デプロイの確認項目は[Issue #59](https://github.com/Hue-215/OSLAF/issues/59)で実装する。テストの基盤は[テスト](testing.md)に従う。

Cloudflareへの公開（[公開の手順](#cloudflare)）、[自動デプロイ](#自動デプロイ)のワークフローのGitHub Actions上での実行とAPIトークンの権限、本番のD1での動作は、Cloudflareのアカウントが必要なため自動テストの対象外とし、手動で確認する。

`examples/`のプロジェクトは、`npm install --install-links`でインストールしてテストする。`file:`の依存を`npm pack`と同じ内容で取り込み、gitのタグで取得した場合と揃えるためである。

gitのタグで依存を取得する経路は、自動テストの対象外とする。

| 仕様 | 確認項目 |
| --- | --- |
| 構成 | `examples/curriculum`が、ビルドでき、起動したサーバーでユニット一覧とレッスンのページを表示する |
| integrationの設定 | `progress`を省略すると、必須であることを表示してビルドが失敗し、教材の誤りを表示しない。不正な値では、値を表示してビルドが失敗する（[Issue #37](https://github.com/Hue-215/OSLAF/issues/37)で実装。以下、`progress`と静的ホスティングの項目も同じ） |
| integrationの設定 | `progress: 'browser'`とアダプターを指定すると、`An adapter cannot be used when progress is "browser"`を表示してビルドが失敗する |
| integrationの設定 | `progress: 'browser'`と`subject`を指定した科目単体のプロジェクトをビルドできる |
| 静的ホスティング | `progress: 'browser'`でアダプターなしでビルドでき、`dist/`に`index.html`、`map/index.html`、科目ごとの`index.html`、レッスンの`index.html`があり、`login/`・`account/`・`dist/server/`がない |
| 静的ホスティング | `progress: 'browser'`で認証の環境変数を設定してビルドしても失敗せず、`Authentication is disabled`の警告を出さない |
| 静的ホスティング | `examples/static`をビルドして静的なファイルとして配信し、レッスンを完了するとユニット一覧で完了と表示される |
| 科目の取得元 | `sources`でパッケージを指定した科目、パスの科目、`sources`を省略した科目（`./<科目ID>`）が、すべてユニット一覧に表示される |
| 科目の取得元 | パッケージの科目のレッスンで、数式がMathMLに変換され、図がSVGに変換され、問題数が数えられる |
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
| ページのスクリプト | すべての名前の入口が、`import`・`export`を含まない1つのスクリプトとして構文解析でき、`</script`と`<!--`を含まない。指定した名前のみをまとめる（単体。以下、ページのスクリプトの項目は[Issue #84](https://github.com/Hue-215/OSLAF/issues/84)で実装） |
| ページのスクリプト | 構成ごとにまとめる名前が、[ページのスクリプト](#ページのスクリプト)の表の「構成」の列のとおりである（単体） |
| ページのスクリプト | マップは`unit-status.ts`・`view-state.ts`・`map-layout.ts`（定数のみを使う）・`browser/cookie.ts`・`browser/page-cache.ts`、ユニット一覧は`view-state.ts`・`browser/page-cache.ts`、反映は`unit-status.ts`・`view-state.ts`・`browser/cookie.ts`をまとめる。まとめたファイルは、すべて存在する絶対パスである（単体） |
| ページのスクリプト | `</script`（大文字を含む）と`<!--`を符号化し、他の文字列を変えない。文字列・テンプレート・正規表現（u・vフラグを含む）の値が、符号化の前後で同じである（単体） |
| ページのスクリプト | 解決できない`import`（Node.jsの標準モジュール、存在しないパッケージ）を含む入口は、まとめるのに失敗する（単体） |
| ページのスクリプト | `src/`の`.astro`の`<script>`が、JSONのものと`InlineScript.astro`の1件のみである。`InlineScript`に渡す名前の集合が、すべての名前と一致する（単体） |
| ページのスクリプト | シンボリックリンクの`node_modules`の開発サーバーで、ユニット一覧のスクリプトが実行され、ページの例外が発生しない（E2E。`watch.spec.ts`） |
| ページのスクリプト | サーバー保存の構成で、ページが`reflect`を参照すると、`Browser script "reflect" is not bundled for this configuration`を表示してビルドが失敗する |
| アダプター | 対応しないアダプター（名前が`@astrojs/vercel`の最小のアダプター）を指定すると、`Unsupported adapter`とアダプター名を表示してビルドが失敗する。アダプターを指定しないと、`No adapter is set`を表示してビルドが失敗する |
| アダプター | 対応しないアダプターと教材の誤り（`curriculum.yaml`がない）を同時に含むと、`Unsupported adapter`を表示し、教材の誤りの行を表示しない |
| アダプター | フレームワークの`package.json`の`peerDependencies`に`@astrojs/node`と`@astrojs/cloudflare`があり、`peerDependenciesMeta`で両方が省略可能である |
| Cloudflare | ローカルのD1の状態を消して、認証なしの`examples/cloudflare`を`astro preview`で起動し、レッスンを完了画面まで進めると、D1に`user_id`が`local`、`lesson_id`がそのレッスンの行が追加され、ユニット一覧で完了と表示される。workerdで静的生成したレッスンのページで、数式がMathMLに変換され、出題画面が操作できる |
| 自動デプロイ | 雛形のワークフローが、`main`へのpushと`workflow_dispatch`でのみ実行され、両方のジョブが`main`以外のブランチでは実行されない（`if`） |
| 自動デプロイ | 雛形のワークフローの`permissions`が`contents: read`のみで（ジョブごとの`permissions`を指定しない）、`concurrency`の`group`が`github.ref`を含み、`cancel-in-progress: false`である |
| 自動デプロイ | すべての`actions/checkout`が`persist-credentials: false`である |
| 自動デプロイ | 雛形のワークフローが参照するシークレットは`CLOUDFLARE_API_TOKEN`のみで、`deploy`のジョブの設定の確認と`wrangler deploy`のステップのみが参照する。`build`のジョブはシークレットを参照しない |
| 自動デプロイ | `CLOUDFLARE_API_TOKEN`を参照するステップは、`npm`と`npx`を実行せず、`GITHUB_ENV`などで後続のステップに値を渡さない |
| 自動デプロイ | 設定の確認のステップが、トークンとアカウントIDの両方があれば成功し、どちらかが空なら名前を表示して失敗する |
| 自動デプロイ | 依存は、`wrangler deploy`より前の別のステップで、`--ignore-scripts`を付けて`npm ci`で導入する |
| 自動デプロイ | `build`のジョブがコンテナを使わずに`ubuntu-latest`で実行され、artifactに`dist`を保存し、`include-hidden-files: true`、`if-no-files-found: error`、`retention-days: 1`を指定する |
| 自動デプロイ | `deploy`のジョブが、`build`と同じ名前のartifactを`dist`にのみ取得し、`wrangler deploy`の前に、シークレットを参照しないステップで`check-artifact.mjs`により確認する |
| 自動デプロイ | `deploy`のジョブが`build`に依存し、`wrangler deploy`を`node node_modules/wrangler/bin/wrangler.js`で（`node_modules/.bin`を使わない）、`--config dist/server/wrangler.json`で、`--env`なしで実行し、`CLOUDFLARE_ACCOUNT_ID`を変数から与える |
| 自動デプロイ | ワークフローとジョブに`defaults`がなく、両方のジョブとそのすべてのステップが失敗を無視しない |
| 自動デプロイ | `examples/cloudflare`のビルドの`dist`を、リポジトリのファイル（`wrangler.jsonc`、`package.json`、`.github`、依存）を置いた別のディレクトリにコピーすると、`check-artifact.mjs`と`node node_modules/wrangler/bin/wrangler.js deploy --dry-run --config dist/server/wrangler.json`が成功し、出力に`OSLAF_DB`を含む |
| 自動デプロイ | `check-artifact.mjs`が、ビルドの成果物の`dist/server/wrangler.json`に、コマンドを実行させる項目（`build`、`containers`、`env`）、ファイルを読ませる項目（`text_blobs`、`wasm_modules`、`site`、`base_dir`、`find_additional_modules`）を加えた場合、アダプターが加える項目（`main`、`rules`、`no_bundle`、`assets`、`topLevelName`）を書き換えた場合、`wrangler.jsonc`由来の項目（`name`、`account_id`、`routes`、`services`、`kv_namespaces`、`d1_databases`）を書き換えた場合に、項目の名前を表示して失敗する |
| 自動デプロイ | `check-artifact.mjs`が、`dist/server`の拡張子を問わないファイル（`.mjs`、`.txt`、`.html`、`.sql`、`.bin`、`.wasm`、`.map`、拡張子なし）の、同じディレクトリの`.map`でない`sourceMappingURL`（値の途中に`\r`、U+2028、U+2029を含む場合を含む）、`dist`の下のシンボリックリンク（ファイル、ディレクトリ、リンク先のないもの）とFIFO、`dist/server/wrangler.json`か`dist/client/.assetsignore`の欠落で、理由を表示して失敗する。行頭の空白と行末の`\r`がある正しい`sourceMappingURL`では失敗しない |
