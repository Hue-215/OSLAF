# テスト

フレームワークの自動テストの基盤。[Issue #6](https://github.com/Hue-215/OSLAF/issues/6)で決定した。各仕様書の「確認項目」は、本書の基盤で自動テストとして実装する。

## 種類

| 種類 | ツール | 対象 | 配置 |
| --- | --- | --- | --- |
| 単体 | Vitest | 構成の解決と検証、問題数、SVGの加工、図の変換、完了の記録の関数、D1のバインディングの確認、回答の状態の関数（並び替え・組み合わせ）、教材の組み替え（remarkプラグイン）、パッケージの内容、リンターの設定、CIのジョブ | `tests/unit/` |
| ビルド | Vitest | 一時ディレクトリに生成したプロジェクトで`astro build`を実行し、終了コードと出力を確認する | `tests/build/` |
| E2E | Playwright Test（Chromium） | ビルドしたプロジェクトのサーバーを起動し、ブラウザで操作する。開発サーバーでの監視のテストのみ、開発サーバーを起動する。Cloudflareの構成（`examples/cloudflare`）は、`astro preview`（ローカルのworkerdとD1）で起動する | `tests/e2e/` |
| Docker | シェルスクリプトとPlaywright Test | [配布とリポジトリの構成](distribution.md#確認項目)の手順で`docker build`し、起動したコンテナに対してE2Eのテストの一部を実行する | `tests/docker/` |

## 実行環境

図の変換にTeX LiveとPythonが必要なため、単体・ビルド・E2Eのテストは、`docker/dev.Dockerfile`のイメージで実行する。このイメージは、[Dockerfile](distribution.md#dockerfile)のビルド用のステージと同じパッケージを含む。

| コマンド | 内容 |
| --- | --- |
| `npm run test:container` | テスト用のイメージを作成し、その中で`npm test`を実行する |
| `npm test` | 単体・ビルド・E2Eのテストを実行する。必要なツールを導入した環境で使う |
| `npm run test:docker` | Dockerのテストを実行する。Dockerが必要 |
| `npm run check:licenses` | 依存のライセンスを確認する（[技術選定](tech-stack.md#決定)） |
| `npm run typecheck` | 型チェック（[静的な検査](#静的な検査)） |
| `npm run lint` | リンター・整形・importの並びの検査（[静的な検査](#静的な検査)） |
| `npm run format` | 整形・importの並び・安全な自動修正を適用する（[静的な検査](#静的な検査)） |

`examples/`のプロジェクトは、テストの前に`npm install --install-links`でインストールする。

## 静的な検査

型チェック（`tsc --noEmit`）と、Biomeによるリンター・整形の検査を行う。どちらもTeX LiveやPythonが不要なため、テスト用のイメージを使わずに実行できる。

| 項目 | 内容 |
| --- | --- |
| 型チェックの対象 | `tsconfig.json`の`include`（`src/`、`tests/`、ルートの`*.config.ts`。`examples/`と`tests/.tmp/`を除く） |
| Biomeの対象 | `src/`・`tests/`の`.ts`・`.tsx`・`.mjs`・`.astro`と、ルートの`*.config.ts`（`tests/.tmp/`を除く）。設定ファイルの`biome.json`は、Biomeが常に整形の対象にする |
| Biomeの規則 | 推奨の規則（`recommended`）から、`style/noNonNullAssertion`を除外したもの。`npm run lint`は警告も失敗にする |
| 整形 | 空白2つのインデント、行の長さ140、シングルクォート（JSXの属性はダブルクォート） |

- 規則を個別に抑制する場合は、`biome-ignore`のコメントに理由を書く。`.astro`のテンプレートでは、出力のHTMLに残らないよう`{/* biome-ignore ... */}`の形で書く
- `.astro`のテンプレートの検査・整形はexperimentalの機能のため、`.astro`に自動修正を適用した場合は、コミット前に差分を目視で確認する

## DBとAction

- DBへの記録は、単体テストでは、一時ディレクトリのDBに対して記録の関数を呼んで確認する
- E2Eでは、テストのファイルごとに一時ディレクトリの`OSLAF_DB_PATH`でサーバーを起動する。テストの前にDBの行を削除し、DBのファイルを直接読んで確認する
- CloudflareのE2Eでは、テストのファイルの`beforeAll`で`examples/cloudflare/.wrangler/state`（ローカルのD1の状態）を削除してから、`astro preview`を起動する。D1の行は`wrangler d1 execute OSLAF_DB --local --json`で読む（ローカルのD1のファイルの配置はwranglerの内部の仕様のため、直接読まない）
- `completeLesson`の応答の遅延と失敗は、Playwrightで通信を置換して再現する
- ブラウザから`/_actions/`を直接呼ぶテストは書かない（Astroの内部の通信で、公開APIでないため）。Actionの入力の扱いは、記録の関数の単体テストで確認する

## E2Eが依存する画面の要素

E2Eは、次の属性・ロール・文言で画面の要素を取得する。実装でこれらを変える場合は、テストを合わせて変更する。

| 画面 | 要素 | 取得方法 |
| --- | --- | --- |
| 共通 | ヘッダー、本文 | `header`、`main`（各1つ） |
| 共通 | アイコン | `.material-symbols-outlined`の合字の文字列（`check`など）。表示されているもののみを数える |
| ユニット一覧 | ユニット | ユニット名をアクセシブルな名前に持つ`region`（見出しは`h2`） |
| ユニット一覧 | ユニットの完了数 | `data-testid="unit-progress"`（`完了数 / 総数`） |
| ユニット一覧 | レッスンの行 | `link`（レッスン名と「問題n問」を含む） |
| 出題画面 | ハイドレーションの完了 | `[data-lesson][data-ready]`。操作の前に待つ |
| 出題画面 | ユニット一覧に戻るボタン | アクセシブルな名前が「ユニット一覧に戻る」の`link` |
| 出題画面 | 進捗バー | `progressbar`（`aria-valuenow`が現在のページ、`aria-valuemax`が全ページ数） |
| 出題画面 | 主ボタン | `footer`の中の唯一の`button` |
| 出題画面 | 選択肢 | 表示されている`[data-option]`。中にラジオボタンかチェックボックスを含む |
| 出題画面 | フィードバック | `data-testid="feedback"`。判定は`data-testid="feedback-result"`（「正解」か「不正解」） |
| 出題画面 | 並び替えの項目 | 表示されている`[data-order-item]`（表示順）。番号は`[data-order-number]` |
| 出題画面 | ドラッグハンドル | 項目の中の`button`（アクセシブルな名前が「n番目 / 全数。↑↓キーで移動」） |
| 出題画面 | 組み合わせの項目 | 表示されている`[data-match-item]`。列は`group`（「左列」「右列」）。選択中は`aria-pressed="true"`、判定後は`aria-disabled="true"` |
| 出題画面 | 組み合わせの記号のバッジ | `[data-match-badge]`（空のバッジは`aria-hidden="true"`で文字列なし） |
| 出題画面 | 正解の位置・相手の注記 | `[data-order-note]`、`[data-match-note]` |
| 完了画面 | 正解数 | `data-testid="score"`（`正解数 / 問題の総数`） |

ビルドの失敗のテストは、行頭の相対パスと、理由のうち条件に固有の語で照合する。誤りを1つだけ含むサンプルでは、誤りの行が1行であることも確認する。

## 外部への通信

E2Eは、外部への通信を遮断して実行する（開発サーバーでの監視のテストを含む）。`examples/cloudflare`のビルド、`astro preview`、`wrangler`は、`WRANGLER_SEND_METRICS=false`で実行し、wranglerのテレメトリを送らない。フォントとKaTeXは自己ホストのため、遮断しても表示は変わらない。

## CI

GitHub Actionsで、pull requestと`develop`・`main`へのpushのたびに次の2ジョブを実行する。

| ジョブ | 内容 |
| --- | --- |
| `test` | ランナーで型チェック、リンター、ライセンスの確認を実行し、テスト用のイメージで単体・ビルド・E2Eのテストを実行する |
| `docker` | Dockerのテスト |
