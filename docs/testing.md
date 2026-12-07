# テスト

フレームワークの自動テストの基盤。[Issue #6](https://github.com/Hue-215/OSLAF/issues/6)で決定した。各仕様書の「確認項目」は、本書の基盤で自動テストとして実装する。

## 種類

| 種類 | ツール | 対象 | 配置 |
| --- | --- | --- | --- |
| 単体 | Vitest | 構成の解決と検証、問題数、SVG・MathMLの加工と検査、数式と図の変換とその制限、完了の記録の関数（DBとブラウザの保存先）、`completeLesson`の処理の関数、SQLiteのDBのファイルの権限と、開発サーバーで配信しないDBのファイルのパターン、D1のバインディングの確認、回答の状態の関数（並び替え・組み合わせ）、ユニットの状態の関数、マップの配置の関数、表示状態のCookieの値の解決、教材の組み替え（remarkプラグイン）、パッケージの内容、依存のライセンスの確認のスクリプト、リンターの設定、ページのスクリプトのバンドル、CIのジョブ、自動デプロイの雛形のワークフロー、リポジトリの設定（Dependabotの設定とアクションの固定）、リリースの版の一致、認証の設定と戻り先の解決、認証のミドルウェア（登録の判定と応答への追加）、テーブルの定義（DrizzleとCREATE_TABLES、認証のテーブルとBetter Authの一致）、ログインの後に保存する内容 | `tests/unit/` |
| ビルド | Vitest | 一時ディレクトリに生成したプロジェクトで`astro build`を実行し、終了コードと出力を確認する | `tests/build/` |
| E2E | Playwright Test（Chromium） | ビルドしたプロジェクトのサーバーを起動し、ブラウザで操作する。開発サーバーでの監視と、DBのファイルを配信しないことのテストのみ、開発サーバーを起動する。Cloudflareの構成（`examples/cloudflare`）は、`astro preview`（ローカルのworkerdとD1）で起動する。ブラウザ保存の構成は、`astro preview`（静的なファイルの配信）で起動する。自動デプロイのartifactの確認のスクリプトと`wrangler deploy --dry-run`は、グローバルのセットアップのビルドの成果物と`examples/cloudflare`のwranglerを使うためE2Eに置き、ブラウザを使わずに実行する | `tests/e2e/` |

## 実行環境

テストは、Node.jsと、E2Eが使うPlaywrightのChromium（`npx playwright install --with-deps chromium`）を導入した環境で実行する。数式と図の変換はNode.jsのみで動作し、専用のイメージを要しない。

システムのフォントを使わないことの確認（[変換の制限](content-schema.md#変換の制限)）は、Linuxでのみ実行する。macOSではシステムのフォントの検索を止められず、Windowsでは変換自体を行わないため、スキップする。CIの`ubuntu-latest`で実行される。

| コマンド | 内容 |
| --- | --- |
| `npm test` | 単体・ビルド・E2Eのテストを実行する |
| `npm run check:licenses` | 依存のライセンスを確認する（[技術選定](tech-stack.md#決定)） |
| `npm run typecheck` | 型チェック（[静的な検査](#静的な検査)） |
| `npm run lint` | リンター・整形・importの並びの検査（[静的な検査](#静的な検査)） |
| `npm run format` | 整形・importの並び・安全な自動修正を適用する（[静的な検査](#静的な検査)） |

`examples/`のプロジェクトは、テストの前に`npm install --install-links --ignore-scripts`でインストールする。ロックファイルで依存を固定しないため、依存のインストールスクリプトを実行しない。依存のうちインストールスクリプトを持つesbuildとworkerdは、スクリプトを実行しなくてもE2Eが成功することを、npm 10（CIのNode.js 22に付属する版）で確認した（2026-12-05）。

テストが起動する`astro dev`・`astro preview`は、`ASTRO_DEV_BACKGROUND=0`・`ASTRO_PREVIEW_BACKGROUND=0`で実行し、フォアグラウンドで動かす。Astroは、AIエージェント（Claude Codeなど）からの実行を検出すると、サーバーを別のプロセスに切り離して起動する。その場合、テストがサーバーの出力を読めず、停止もできないためである。

## E2Eのフィクスチャ

ユニット一覧とマップのE2Eは、[ユニット一覧とマップ](unit-list.md#サンプルデータ)のサンプルデータの3科目・10ユニットを持つカリキュラムのプロジェクトを使う。

- E2Eのグローバルセットアップで`tests/.tmp/projects/sample-map/`に生成してビルドし、テストのファイルの間で共有する（`examples/`と同じく、`OSLAF_E2E_SKIP_SETUP=1`で省略できる）
- 科目IDとユニットIDは[curriculum.yaml](content-schema.md#curriculumyaml)の例に合わせ、レッスンIDは`l1`〜`ln`とする
- 各レッスンは説明1ページと選択の問題からなる。問題数はユニット内で2番目のレッスンのみ10問、それ以外は1問とする（「n問」の桁数が異なる行で、位置の揃いを確認するため）
- サンプルの進捗は、テストの中でDBに行を追加して再現する

## ブラウザ保存の構成

ブラウザ保存の構成（[進捗と表示状態の保存](progress.md#ブラウザ保存の構成)）のE2Eは、サンプルデータのプロジェクトを`progress: 'browser'`でビルドしたもの（`tests/.tmp/projects/sample-map-browser/`）を使う。

- E2Eのグローバルセットアップで、`sample-map`と同じ教材から生成してビルドする（`OSLAF_E2E_SKIP_SETUP=1`で省略できる）
- サンプルの進捗は、テストの中で、ページを開く前に`localStorage`の`oslaf:progress`に値を書いて再現する（`page.addInitScript`か、同じオリジンのページで書いてから移る）
- 保存先が使えない場合と、書き込みの失敗は、`page.addInitScript`で`localStorage`などを差し替えて再現する
- 進捗の確認は、`localStorage`の`oslaf:progress`を`page.evaluate`で読んで行う
- サーバー保存の構成と同じ期待値の確認は、期待値を求める処理（サンプルの進捗からの完了数など）を共有し、構成ごとに同じ確認を行う
- `examples/static`は、ビルドと起動、レッスンの完了の反映を確認する。開発サーバー（`astro dev`）の確認も`examples/static`で行う。`tests/.tmp/projects/`のプロジェクトはフレームワークをシンボリックリンクで参照するため、開発サーバーではislandのファイルがViteの配信の許可の範囲の外になり、出題画面が動かないためである
- 記録の関数の単体テストは、Vitestの実行環境（node）のまま、保存先の代わりのオブジェクト（`getItem`・`setItem`を持つ）を渡して行う

## 静的な検査

型チェック（`tsc --noEmit`）と、Biomeによるリンター・整形の検査を行う。どちらもE2EのChromiumを要しない。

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
- 本節はサーバー保存の構成についてのものである。ブラウザ保存の構成は[ブラウザ保存の構成](#ブラウザ保存の構成)に従う
- E2Eでは、テストのファイルごとに一時ディレクトリの`OSLAF_DB_PATH`でサーバーを起動する。テストの前にDBの行を削除し、DBのファイルを直接読んで確認する
- CloudflareのE2Eでは、テストのファイルの`beforeAll`で`examples/cloudflare/.wrangler/state`（ローカルのD1の状態）を削除してから、`astro preview`を起動する。D1の行は`wrangler d1 execute OSLAF_DB --local --json`で読む（ローカルのD1のファイルの配置はwranglerの内部の仕様のため、直接読まない）
- `completeLesson`の応答の遅延と失敗は、Playwrightで通信を置換して再現する
- ブラウザから`/_actions/`を直接呼ぶテストは書かない（Astroの内部の通信で、公開APIでないため）。Actionの処理は、`astro:`の仮想モジュールに依存しない関数に分離し、その関数と記録の関数の単体テストで確認する

## E2Eが依存する画面の要素

E2Eは、次の属性・ロール・文言で画面の要素を取得する。実装でこれらを変える場合は、テストを合わせて変更する。

| 画面 | 要素 | 取得方法 |
| --- | --- | --- |
| 共通 | ヘッダー、本文 | `header`、`main`（各1つ） |
| 共通 | アイコン | `svg[data-icon]`のアイコン名（`check`など）。表示されているもののみを数える。ウェイトは`data-weight` |
| ユニット一覧 | ユニット | ユニット名をアクセシブルな名前に持つ`region`（見出しは`h2`） |
| ユニット一覧 | ユニットの完了数 | `data-testid="unit-progress"`（`完了数 / 総数`） |
| ユニット一覧 | レッスンの行 | `link`（レッスン名と「n問」を含む） |
| ユニット一覧 | マップに戻るボタン | アクセシブルな名前が「マップに戻る」の`link` |
| ユニット一覧 | マップから選んだユニット | ユニットの`region`の`data-map-unit` |
| ユニット一覧 | 未完了の前提 | ユニットの中の`data-testid="unit-prereqs"` |
| ユニット一覧 | 次のレッスンの行 | レッスンの行の`link`の`data-next`。右端の「n問」は`data-testid="lesson-end"` |
| マップ | ユニット一覧に戻るボタン | アクセシブルな名前が「ユニット一覧に戻る」の`link` |
| マップ | 図の領域 | `data-testid="map-scroll"` |
| マップ | 科目の列の見出し | `data-testid="map-column"`。遷移元の科目は`aria-current="true"` |
| マップ | ユニットの枠 | `button[data-unit]`（ユニットの完全ID）。最後に選んだユニットは`aria-current="true"`、強調中は`data-highlight`（最後に選んだユニットは塗った表示のままとし、付けない） |
| マップ | 矢印 | `path[data-from][data-to]`（ユニットの完全ID）。強調中は`data-highlight` |
| 出題画面 | ハイドレーションの完了 | `[data-lesson][data-ready]`。操作の前に待つ |
| 出題画面 | ユニット一覧に戻るボタン | アクセシブルな名前が「ユニット一覧に戻る」の`link` |
| 出題画面 | 進捗バー | `progressbar`（`aria-valuenow`が現在のページ、`aria-valuemax`が全ページ数） |
| 出題画面 | 主ボタン | `footer`の中の唯一の`button`。文言は中の`span` |
| 出題画面 | ページの切り替えの前半 | `[data-lesson]`の`data-switching`（前半の間のみ） |
| 出題画面 | 選択肢 | 表示されている`[data-option]`。中にラジオボタンかチェックボックスを含む |
| 出題画面 | フィードバック | `data-testid="feedback"`。判定は`data-testid="feedback-result"`（「正解」か「不正解」） |
| 出題画面 | 並び替えの項目 | 表示されている`[data-order-item]`（表示順）。番号は`[data-order-number]` |
| 出題画面 | ドラッグハンドル | 項目の中の`button`（アクセシブルな名前が「n番目 / 全数。↑↓キーで移動」） |
| 出題画面 | 組み合わせの項目 | 表示されている`[data-match-item]`。列は`group`（「左列」「右列」）。選択中は`aria-pressed="true"`、判定後は`aria-disabled="true"` |
| 出題画面 | 組み合わせの記号のバッジ | `[data-match-badge]`（空のバッジは`aria-hidden="true"`で文字列なし） |
| 出題画面 | 正解の位置・相手の注記 | `[data-order-note]`、`[data-match-note]` |
| 出題画面 | 進捗バーの塗り | 進捗バーの中の`.bar-fill`（ユニット一覧の進捗バーも同じ） |
| 出題画面 | 並び替えのリスト | 表示されている`[data-order-list]` |
| 出題画面 | 解説 | 表示されている`[data-explanation]` |
| 完了画面 | 正解数 | `data-testid="score"`（`正解数 / 問題の総数`） |
| 完了画面 | 未ログインの案内 | `data-testid="login-hint"`。その下の「ログイン」の`link` |
| ユニット一覧・マップ | ログイン・アカウントのボタン | `header`の中の、アクセシブルな名前が「ログイン」「アカウント」の`link`。アカウントのボタンの画像は、その`link`の中の`img`（URLがない場合は存在しない）。代わりのアイコンは、その`link`の中の`account_circle` |
| ログイン画面・アカウント画面 | 戻るボタン | アクセシブルな名前が「戻る」の`link` |
| ログイン画面 | プロバイダーのボタン | 「Googleでログイン」「GitHubでログイン」の`button` |
| ログイン画面・アカウント画面 | 失敗の表示 | `alert`（「ログインに失敗しました」「ログアウトに失敗しました」） |
| アカウント画面 | ユーザーの情報 | 名前は`data-testid="account-name"`、メールアドレスは`data-testid="account-email"`、紐付いたプロバイダーは`data-testid="account-providers"`、画像は`data-testid="account-image"`の`img`（ない場合と読み込みの失敗では、代わりに`account_circle`のアイコン） |
| アカウント画面 | ログアウトのボタン | 「ログアウト」の`button` |

ビルドの失敗のテストは、行頭の相対パスと、理由のうち条件に固有の語で照合する。誤りを1つだけ含むサンプルでは、誤りの行が1行であることも確認する。

## アニメーション

既存のE2Eは、`playwright.config.ts`の既定で`prefers-reduced-motion: reduce`にして実行する。アニメーションの途中の位置（並び替えのドラッグの座標など）や、ページの切り替えの前半で、テストが不安定になるのを避けるため。

アニメーション（[出題画面と学習フロー](lesson-screen.md#アニメーション)）のE2Eは`tests/e2e/motion.spec.ts`にまとめ、`no-preference`で実行する。

- 短いアニメーション（125〜400ms）を確認の前に取り逃がさないよう、CDPの`Animation.setPlaybackRate`で再生速度を落としてから操作する（CSSのトランジション・アニメーションと、Web Animations APIのものの両方に効果がある）
- CSSのトランジション（`CSSTransition`）・アニメーション（`CSSAnimation`）の有無は、対象の要素の`getAnimations()`の実行中のもので確認する。Web Animations APIのものは、ページの読み込みの前に`Element.prototype.animate`を包み、呼び出しの対象を記録して確認する（確認の時点によらず、付いたかどうかを判定できるため）
- 完了画面の数え上げは`requestAnimationFrame`で進み、再生速度の影響を受けないため、`MutationObserver`で表示の変化を記録して確認する
- `reduce`の確認は`page.emulateMedia`で切り替える
- スマートフォンのブラウザでのみ起きる表示の問題（ビューポートの拡大など）は、`isMobile`を有効にしたコンテキストで確認する。PlaywrightのChromiumは、`isMobile`の場合のみ、内容が画面の右へはみ出すとビューポートを広げる
- 横スクロールが発生しないことは、ページ全体に加えて出題画面の要素でも確認する。出題画面は横方向のはみ出しを切り取るため、ページ全体の幅では検出できない
- アニメーションがあっても操作の結果が変わらないことは、`no-preference`のままレッスンを最後まで進めて確認する

## ログインの再現

認証（[認証](auth.md)）のE2Eは、テスト用の`OSLAF_AUTH_SECRET`と`OSLAF_AUTH_URL`（サーバーのURL）、ダミーのクライアントIDとシークレットで、認証ありのモードのサーバーを起動する。OAuthのプロバイダーとの通信は使わず、ログインの状態を次の方法で再現する。

- テストの中でDBに`auth_user`・`auth_account`・`auth_session`の行を作る（SQLiteはDBのファイルに直接、D1は`wrangler d1 execute --local`で）
- セッションのトークンを`OSLAF_AUTH_SECRET`で署名したCookieを、ブラウザのコンテキストに設定する。Cookieの名前と形式はBetter Authの内部の仕様（名前は`better-auth.session_token`、httpsでは`__Secure-`が付く。値はトークンと、トークンのHMAC-SHA256の署名のBase64を`.`でつなぎ、URLエンコードしたもの）に依存するが、Better Authのバージョンを固定するため許容する
- プロバイダーの認可画面への移動は、移動先への要求を遮断し、要求のURLを確認する

プロバイダーから戻った後の処理（トークンの交換、ユーザー・アカウント・セッションの作成）は、単体テストで確認する。Better Authを一時ディレクトリのSQLiteのDBで作成し、`fetch`のうちGoogleのトークンのエンドポイントへの要求のみを差し替えて、署名のないIDトークンを返す（GoogleのIDトークンは、プロバイダーから戻った後の処理では署名を検証せずに読まれるため）。

## 外部への通信

E2Eは、外部への通信を遮断して実行する（開発サーバーでの監視のテストを含む）。`examples/cloudflare`のビルド、`astro preview`、`wrangler`は、`WRANGLER_SEND_METRICS=false`で実行し、wranglerのテレメトリを送らない。フォント（本文、数式）は自己ホスト、Typstのパッケージは同梱、アイコンはインラインのSVGのため、遮断しても表示は変わらない。

アカウント画面とヘッダーのプロバイダーの画像は、例外としてブラウザが外部から読み込む（[ヘッダー](auth.md#ヘッダー)、[アカウント画面](auth.md#アカウント画面)）。E2Eでは、画像のURLへの要求をPlaywrightで置換して画像を返すか、失敗させる。

## CI

GitHub Actionsで、pull requestと`develop`・`main`へのpushのたびに次のジョブを実行する。

| ジョブ | `needs` | 内容 |
| --- | --- | --- |
| `check` | なし | 型チェック、リンター、ライセンスの確認と、単体・ビルドのテスト（`npm run test:unit`）を実行する |
| `e2e` | なし | PlaywrightのChromiumを導入し、E2E（`npm run test:e2e`）を実行する。npmのキャッシュを使う（[npmのキャッシュ](#npmのキャッシュ)） |
| `test` | `check`、`e2e` | `check`と`e2e`の結果をまとめる。両方が成功した場合のみ成功し、失敗・取り消し・スキップのいずれかがあれば失敗する |

`check`と`e2e`は`needs`を持たず、並列に実行する。E2Eの前に単体・ビルドのテストを待たないため。`npm test`を構成するコマンド（`npm run test:unit`、`npm run test:e2e`）は、上の表のジョブで実行する。`npm test`に別のテストを加えた場合は、ジョブにも加える。

`test`の`needs`には、ワークフローのほかのすべてのジョブを指定する。`test`は、ほかのジョブが失敗しても実行する（`if: always()`）。`needs`のジョブが失敗すると、依存するジョブはスキップされ、スキップされたジョブは必須のチェックとして成功と扱われるため。結果は、`needs`の各ジョブの結果を空白で区切った環境変数`NEEDS_RESULTS`（`${{ join(needs.*.result, ' ') }}`）で受け取り、シェルで判定する。結果が1件もない場合と、`success`以外の結果が1件でもある場合は失敗する。`shell`は指定せず、GitHub Actionsの既定のbash（`bash -e`）で実行する。

ジョブ名の`test`は、公開後のブランチのRulesetで必須のチェックとして参照する（[ブランチとタグの保護](repository.md#ブランチとタグの保護)）。ジョブ名を変える場合は、Rulesetも変更する。変更しないと、PRを取り込めなくなる。ワークフローのアクションは、コミットのSHAで固定する（[アクションの固定](repository.md#アクションの固定)）。ワークフローの`GITHUB_TOKEN`の権限は`contents: read`のみとし、すべてのジョブのcheckoutは認証情報を残さない（`persist-credentials: false`）。`permissions`は、リポジトリの既定の権限が変わった場合の備えである。`persist-credentials: false`は、後続のステップ（依存のコードを含む）がトークンを読めないようにするためである。

### npmのキャッシュ

`e2e`では、`actions/setup-node`のnpmのキャッシュ（`~/.npm`）を使う。グローバルのセットアップの`examples/`の`npm install`も同じキャッシュを使うため、キャッシュにあるパッケージはレジストリから取得し直さない。パッケージのメタデータは、npmの既定のとおりレジストリに再確認する。

キャッシュのキーは、リポジトリの`package-lock.json`から求められる。キャッシュは、キーが一致するものがなく、ジョブが成功した場合のみ、ジョブの終了時に保存される。`examples/`はロックファイルで依存を固定しないため、保存の後に公開された版のパッケージはキャッシュになく、`package-lock.json`が変わるまでレジストリから取得する。`package-lock.json`は通常Dependabotの更新で変わるため、キャッシュが古いままの期間は限られる。

`check`ではキャッシュを使わない。`check`でも使うと、`check`が先に終わった場合に`examples/`の依存を含まないキャッシュが保存され、同じキーの`e2e`のキャッシュが保存されなくなるため。`actions/setup-node`は、`package.json`の`packageManager`などでnpmを指定すると、`cache`を指定しなくてもキャッシュを使う。現在は指定していないが、指定した場合にも`check`でキャッシュを使わないよう、`check`では`package-manager-cache: false`を指定する。
