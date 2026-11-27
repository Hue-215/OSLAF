# 配布とリポジトリの構成

フレームワークの配布方法と、フレームワーク・カリキュラム・科目のリポジトリの構成。[Issue #5](https://github.com/Hue-215/OSLAF/issues/5)で決定した。用語は[ユニット一覧とマップ](unit-list.md#用語)、ファイル構成とIDは[教材の構成](content-schema.md)に従う。

## 構成

フレームワークは、Astroのintegrationとして配布する。公開するカリキュラムのリポジトリ（以下、カリキュラムのプロジェクト）が、フレームワークと科目を依存として取り込み、ビルドする。

| リポジトリ | 内容 | 依存 |
| --- | --- | --- |
| フレームワーク | integration、ページ、出題画面、DB、Actions | Astro（peerDependencies） |
| カリキュラムのプロジェクト | `curriculum.yaml`、自作の科目、Astroの設定、Dockerfile | フレームワーク、Astro、Astroのアダプター、他のリポジトリの科目 |
| 科目 | `subject.yaml`とレッスンのMDX、図のソース | フレームワーク（peerDependencies） |

フレームワークと科目は、カリキュラムのプロジェクトの`npm install`で`node_modules`に取得し、`package-lock.json`で版を固定する。ビルド時には取得しない。

フレームワークと科目は、gitのタグ（`github:<所有者>/<リポジトリ>#<タグ>`）で配布し、npmのレジストリへの公開は必須としない。取得元は公開リポジトリを想定し、非公開リポジトリの認証は扱わない。

## 公開API

フレームワークの公開APIは、次の2つの取り決めとする。破壊的な変更はメジャーバージョンを上げる（1.0.0の前はマイナーバージョン）。

| 取り決め | 内容 | 仕様 |
| --- | --- | --- |
| カリキュラムのプロジェクトとフレームワーク | integrationの設定、`curriculum.yaml`の`sources`、再エクスポートの入口、対応するAstroとNode.jsのバージョン | 本書の[カリキュラムのプロジェクト](#カリキュラムのプロジェクト) |
| 科目とフレームワーク | 教材の形式、科目のパッケージの形式 | [教材の構成](content-schema.md)、本書の[科目のリポジトリ](#科目のリポジトリ) |

`package.json`の`exports`には、公開APIの入口（`.`、`./content`、`./actions`）と、integrationが内部で参照する`./internal/*`のみを挙げる。`./internal/*`、ページ、コンポーネント、DBのスキーマ、ブラウザとサーバーの間の通信は、公開APIに含めない。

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

### package.json

```json
{
  "type": "module",
  "dependencies": {
    "oslaf": "github:Hue-215/OSLAF#v0.1.0",
    "@x/math": "github:x/math#v1.2.0",
    "astro": "^7.4.13",
    "@astrojs/node": "^11.1.14"
  }
}
```

- 利用者が入れるのは、フレームワーク、科目、Astro、Astroのアダプターとする
- MDX、React、Markdownの処理系とそのプラグイン、Playwright（rehype-mermaidが使用）は、フレームワークの`dependencies`とし、利用者は入れない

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

アダプターは利用者が指定する。MDX、React、Markdownの処理系は、integrationが追加・設定する。

| 設定 | 型 | 内容 |
| --- | --- | --- |
| `subject` | 文字列 | 科目単体のプロジェクトとして扱い、プロジェクトのルートを、この値を科目IDとする科目とする（[科目単体のプレビュー](#科目単体のプレビュー)）。省略時は、カリキュラムのプロジェクトとして扱う |

| `subject` | ルートの`curriculum.yaml` | 動作 |
| --- | --- | --- |
| 省略 | あり | カリキュラムのプロジェクトとして読む |
| 省略 | なし | ビルドを失敗させる |
| 指定 | なし | 科目単体のプロジェクトとして読む |
| 指定 | あり | ビルドを失敗させる |

### 再エクスポート

Astroのintegrationには、Content CollectionsとActionsを追加する手段がない。このため、次の2ファイルを置き、フレームワークの定義を再エクスポートする。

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

`curriculum.yaml`に`sources`を追加する。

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
| `sources` | 科目IDから、取得元への対応 | 科目の取得元。`./`で始まる値はプロジェクトのルートからの相対パス、それ以外はパッケージ名とする。省略した科目は`./<科目ID>`とする |

- 相対パスは、プロジェクトのルートの中を指すものとする（Dockerのビルドコンテキストに含めるため）
- パッケージは、カリキュラムのプロジェクトの`package.json`の`dependencies`に挙げたものとし、プロジェクトのルートを起点に、Node.jsの解決方法で探す
- 科目IDは`curriculum.yaml`を書く側が決める。別々に作成した科目のIDが重複した場合は、`subjects`と`sources`のキーの変更で解消する

### 科目のディレクトリ

カリキュラムのプロジェクトのルートの直下で、`subject.yaml`を含むディレクトリを、科目のディレクトリとする。[教材の構成](content-schema.md#ビルド時の検証)の「存在する科目のファイルが列挙されていない」は、科目のディレクトリのうち、どの科目の取得元にもならないものを指す。

- ルートの直下より深い位置にある`subject.yaml`は、取得元に指定した場合のみ読む
- `subject.yaml`を含まないディレクトリ（`scripts`など）は、教材の検証の対象にしない

### 対応するバージョン

| 対象 | 範囲 | 指定する場所 |
| --- | --- | --- |
| Astro | 7.4.13以上、8未満（試作で動作を確認した版を下限とする） | フレームワークの`peerDependencies` |
| Node.js | 22.23.4以上（Astro 7.4.13の要件） | フレームワークの`engines` |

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
  "files": ["subject.yaml", "*/*.mdx"],
  "peerDependencies": { "oslaf": "^0.1.0" },
  "devDependencies": {
    "oslaf": "github:Hue-215/OSLAF#v0.1.0",
    "astro": "^7.4.13",
    "@astrojs/node": "^11.1.14"
  }
}
```

- `peerDependencies`の`oslaf`に、対応する教材の形式を、フレームワークのバージョンの範囲で指定する
- プレビュー用のファイルと`devDependencies`は、`files`に含めないため、カリキュラムのプロジェクトには取り込まれない
- 図のソースを含める場合の`files`は、図のソースの配置とあわせて[Issue #6](https://github.com/Hue-215/OSLAF/issues/6)で決定する

### 科目単体のプレビュー

`astro.config.mjs`で`oslaf({ subject: '<科目ID>' })`を設定する。`npm run dev`で、その科目だけを表示する。`curriculum.yaml`は置かない。ここで指定する科目IDはプレビュー用で、カリキュラムで使う科目IDとは無関係とする。

### 科目のバージョン

科目のIDは、カリキュラムの前提と進捗から参照される。科目の作者は、次の変更でメジャーバージョンを上げる。

- ユニットIDまたはレッスンIDの変更・削除（カリキュラムの前提と、変更前の進捗が無効になる）
- 対応する教材の形式の変更（`peerDependencies`の`oslaf`の範囲の変更）

## 予約名

プロジェクトのルートには、Astroのファイルが並ぶ。次のディレクトリは、科目のディレクトリ（カリキュラムのプロジェクト）とユニットのディレクトリ（科目単体のプロジェクト）として扱わず、教材の検証の対象から外す。

- `node_modules`、`src`、`public`、`dist`
- `.`で始まる名前

科目IDとユニットIDに`node_modules`、`src`、`public`、`dist`を使った場合は、予約名であることを理由として表示し、ビルドを失敗させる（`.`で始まる名前は、[ID](content-schema.md#id)の規則により使えない）。

## ビルド時の検証

[教材の構成](content-schema.md#ビルド時の検証)の検証に、次の条件を加える。いずれも、ファイルと理由を表示してビルドを失敗させる。

| 対象 | 条件 |
| --- | --- |
| integrationの設定 | [astro.config.mjs](#astroconfigmjs)の表で、ビルドを失敗させる組み合わせに該当する |
| 取得元 | `sources`のキーが`subjects`にない |
| 取得元 | 相対パスがプロジェクトのルートの外を指す、または`./`以外の形式で始まる相対パスである |
| 取得元 | パッケージが`dependencies`にない、または解決できない |
| 取得元 | 取得元に`subject.yaml`がない |
| 取得元 | 同じ取得元を、複数の科目IDに対応させている |
| ID | 科目IDまたはユニットIDが[予約名](#予約名)である |

## フレームワークのリポジトリ

```
package.json           name: oslaf
src/                   integrationと、公開APIの入口
src/internal/          integrationが内部で参照する入口
requirements.txt       ビルドに使うPythonのパッケージ
tex-packages.txt       ビルドに使うTeX Liveのパッケージ
examples/curriculum/   カリキュラムのプロジェクトの雛形
examples/subject/      科目のリポジトリの雛形
docs/                  仕様書
```

- npmのgit依存はリポジトリのルートのパッケージのみを取り込むため、フレームワークのパッケージはルートに置く。`files`に`src`、`requirements.txt`、`tex-packages.txt`を挙げ、`examples`と`docs`は取り込ませない
- `.astro`、`.ts`、`.tsx`のソースをそのまま配布し、パッケージのビルド手順は設けない
- `examples/curriculum`は、フレームワークを`file:../..`、`examples/subject`を`file:../subject`で参照する。利用者が雛形としてコピーする場合は、gitのタグの参照に書き換える
- npmのレジストリへの公開と、`npm create`による雛形の作成は、名称（仮称）の確定後に再検討する

## Dockerfile

カリキュラムのプロジェクトに置く。`examples/curriculum/Dockerfile`を雛形とする。

- ビルド用のステージに、Node.js、git、Python、TeX Live、Chromiumを導入し、`npm ci`と`astro build`を実行する。実行用のステージは、Node.js、`dist`、本番用の`node_modules`のみとする
- PythonとTeX Liveのパッケージは、`node_modules/oslaf/requirements.txt`と`node_modules/oslaf/tex-packages.txt`から導入する。Chromiumは、フレームワークの依存に含まれるPlaywrightの版で導入する。フレームワークの更新で必要なパッケージが変わっても、利用者のDockerfileは変更しない

## 確認項目

[Issue #6](https://github.com/Hue-215/OSLAF/issues/6)（Astroの雛形作成と問題タイプ1種の実装）で、自動テストとして実装する。

`examples/`のプロジェクトは、`npm install --install-links`でインストールしてテストする。`file:`の依存をシンボリックリンクではなく`npm pack`と同じ内容のコピーとして取り込み、gitのタグで取得した場合と同じく、`files`で絞った内容が`node_modules`に入るためである。ネットワーク上のリポジトリは参照しない。

Dockerfileの確認項目は、Dockerを必要とするため、通常のテストと分けてCIで実行する。

| 仕様 | 確認項目 |
| --- | --- |
| 構成 | `examples/curriculum`が、ビルドでき、起動したサーバーでユニット一覧とレッスンのページを表示する |
| 科目の取得元 | `sources`でパッケージを指定した科目、相対パスの科目、`sources`を省略した科目（`./<科目ID>`）が、すべてユニット一覧に表示される |
| 科目の取得元 | パッケージの科目のレッスンで、数式がKaTeXで変換され、問題数が数えられる |
| 科目のディレクトリ | ルートの直下の`subject.yaml`を含まないディレクトリ（`scripts`）と、取得元に指定した`./subjects/phys`の親の`subjects`が、未列挙の科目として誤りにならない |
| 再エクスポート | 再エクスポートの2ファイルのみで、レッスンの完了の記録（`completeLesson`）が動作する |
| integrationの設定 | `subject`と`curriculum.yaml`の4通りの組み合わせが、表のとおりに動作する |
| 科目単体のプレビュー | `examples/subject`が、`curriculum.yaml`なしでビルドでき、その科目のユニット一覧を表示し、レッスンで数式の変換と問題数の数え上げが行われる |
| 科目のリポジトリ | `examples/subject`の`npm pack`の結果に、`astro.config.mjs`、`src`、`node_modules`が含まれない |
| 予約名 | プロジェクトのルートの`node_modules`、`src`、`.`で始まるディレクトリにMDXや`subject.yaml`があっても、教材の検証の対象にならない |
| 予約名 | 科目IDに`src`、ユニットIDに`dist`を使うと、予約名であることを理由としてビルドが失敗する |
| ビルド時の検証 | 本書の検証の表の各条件について、該当する誤りを1つだけ含むサンプルで、ファイルと理由を表示してビルドが失敗する |
| 公開API | フレームワークの`package.json`の`exports`が、`.`、`./content`、`./actions`、`./internal/*`のみである |
| フレームワークのリポジトリ | フレームワークの`npm pack`の結果に、`examples`と`docs`が含まれない |
| Dockerfile | `examples/curriculum`の`docker build`が成功し、起動したコンテナでユニット一覧を表示する |

