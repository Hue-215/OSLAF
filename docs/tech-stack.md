# 技術選定

OSLAF（Open-source learning application framework）の技術選定。

複数科目のカリキュラムをマイクロラーニング形式で学習するWebアプリ向けフレームワーク。フレームワークとコンテンツは別々に開発する。

## 方針

- 問題は手順の並び替えや、式・手法・解釈の選択などを中心とする（問題タイプは[問題タイプ](question-types.md)で定義する）
- 各分野でデファクトスタンダードの技術を優先する
- ブラウザ上で動作させ、OSごとのビルドを不要にする
- 式や図のソースはテキストで管理し、ビルド時に表示用の形式へ変換する
- 細部の仕様は、コンテンツ側で必要になる具体的な内容から決定する

## 表現の要件

フレームワークが最低限扱う式・図表の範囲。科目は範囲の例で、対象科目は未確定。

| 科目 | 必要な表現 |
| --- | --- |
| 三角関数 | 単位円、関数のグラフ |
| 微積分 | 関数のグラフ、接線、面積 |
| ベクトル | 矢印の合成・分解、座標平面 |
| 加工学 | 工具形状や切削の断面図、公式 |
| 材料力学 | 荷重・支持の図、せん断力図・曲げモーメント図、応力ひずみ線図、断面図 |
| 熱力学 | P-V線図、T-S線図、サイクル図、公式 |
| 物理の基礎 | 力の図、運動のグラフ、単位換算 |

## 決定

| 項目 | 選定 | 備考 |
| --- | --- | --- |
| ライセンス | MIT | 配布物に含まれるnpm依存（フレームワークの`dependencies`と、その推移的な依存）はMIT・BSD・Apache-2.0・ISC・0BSD・パブリックドメイン（Unlicense、CC0-1.0）に限定し、`npm run check:licenses`（Node.jsの標準モジュールのみで、依存を持たない自前のスクリプト）で、各パッケージの`package.json`の`license`を確認する。対象は、`dependencies`と`optionalDependencies`から、利用者が導入する`peerDependencies`を除いてたどれる導入済みのパッケージで、`license`がないものは違反とする。途中のパッケージの`peerDependencies`（npmが自動で導入する）はたどらない。license-checkerから置き換えた（[Issue #80](https://github.com/Hue-215/OSLAF/issues/80)）。license-checkerは保守が終了したパッケージに依存し、対象の選び方と許可の判定は既にスクリプト側で持っていたため、ツールの役割はライセンスの値の取得のみだった。置き換えの時点（2026-12-03）で、license-checkerの結果390件（うち判定の対象238件）の値は、すべて`package.json`の`license`と一致し、LICENSEファイルからの推測は0件だった。比較した候補：license-checker-rseidelsohn・licensee（`@npmcli/arborist`などで依存が多い。licenseeは独自の補正で判定が変わりうる）、license-report（判定の機能を持たない）、npm本体の`npm query`（依存の木が途中のパッケージのpeerを含み、対象の選び方は別に要る。出力の形がnpmの版に左右される）。利用者が導入するAstroとアダプター（`@astrojs/node`、`@astrojs/cloudflare`）、`wrangler`（フレームワークの依存でない）、その依存は対象外とする。`OR`の式は、いずれかが許可されていれば可とし、`AND`・`WITH`を含む式は不可とする。フォントのパッケージは例外とし、`@fontsource-variable/noto-sans-jp`（SIL OFL 1.1）を許可する。フレームワークに同梱するフォントとTypstのパッケージ（[教材の構成](content-schema.md#同梱するtypstのパッケージ)）は、npmの依存でないため`npm run check:licenses`では確認できず、同梱・更新の時点で確認する。フォントはNoto Sans JP（TTF）とSTIX Two Math（OTF・WOFF2）（SIL OFL 1.1。字形を図に埋め込むことを許可している）。Typstのパッケージは、npm依存と同じ許可の範囲に加え、CeTZ（LGPL-3.0-or-later）を許可する。CeTZは改変せずにソースのまま同梱し、ライセンスの文書を添える。図の出力（SVG）はCeTZの派生物にあたらないと判断した |
| フレームワーク | Astro（ブラウザ保存の構成はアダプターなし。サーバー保存の構成は@astrojs/node（standalone）または@astrojs/cloudflare） | 標準のブラウザ保存の構成は、全ページを静的生成する（[進捗と表示状態の保存](progress.md#構成)）。試験的な機能のサーバー保存の構成は、教材ページを静的生成し、ユーザーの状態を扱うページのみ`prerender = false`とする。アダプターは利用者が選ぶ（[配布とリポジトリの構成](distribution.md#アダプター)） |
| UI | React | 出題画面などをislandとして配置 |
| アイコン | Material Symbols（Outlined）のSVG（`@material-symbols/svg-400`、`@material-symbols/svg-600`） | Apache-2.0。使用するアイコンのみをビルド時にインラインのSVGとして埋め込む（全アイコンを含むフォント（約4.0MB）を配信しないため。[Issue #42](https://github.com/Hue-215/OSLAF/issues/42)で決定）。ウェイトは400と600の2種を使い分ける。パッケージのSVGは光学サイズ48pxの字形のため、24pxで表示すると、可変フォントを光学サイズ24pxで描画した場合より線が約2割細い。フォントから字形を生成する案、`svg-500`・`svg-700`で代用する案と比較し、この差を許容した。使い方は[出題画面と学習フロー](lesson-screen.md#デザイントークン) |
| サーバーとの通信 | Astro Actions | サーバー保存の構成のみ。ブラウザ保存の構成はサーバーがないため使わない |
| ORM | Drizzle | SQLite・PostgreSQL・D1に対応 |
| 進捗の保存先（ブラウザ保存の構成） | `localStorage` | 標準の構成。[Issue #37](https://github.com/Hue-215/OSLAF/issues/37)で追加した。IndexedDBと比較し、内容が小さく同期的に読めるため選んだ。D1を含む構成では、自動デプロイのAPIトークンが漏れると、Workerを経由してD1を読み書きされる（[Issue #72](https://github.com/Hue-215/OSLAF/issues/72)）。DBと認証の運用の負担に対し、サーバー保存の構成の利点が端末をまたいだ進捗の保存のみのため、こちらを標準とした。データと反映の方法は[ブラウザ保存の構成](progress.md#ブラウザ保存の構成) |
| ブラウザのスクリプトのバンドル | rolldown | MIT。ページのスクリプト（ブラウザ保存の構成の反映、ユニット一覧、マップ、ログインなど）を、入口ごとに1つのスクリプトにまとめる（[ページのスクリプト](distribution.md#ページのスクリプト)）。比較は[ユニット一覧とマップへの反映](progress.md#ユニット一覧とマップへの反映)。版の範囲は、Viteの`dependencies`の範囲と同じとし、重複して導入されないようにする |
| DB（サーバー保存の構成） | SQLite（`node:sqlite`）、D1 | 試験的な機能。アダプターで切り替える（`@astrojs/node`はSQLite、`@astrojs/cloudflare`はD1）。D1は、Cloudflare Workersでの試運転のため[Issue #36](https://github.com/Hue-215/OSLAF/issues/36)で追加した。SQLite・D1とも、本番の公開に向けて再選定する。進捗をユーザーIDに紐付けて保存（[認証](auth.md#動作のモード)）。データモデルは[進捗のデータ](progress.md#進捗のデータ)、実装は[DBの実装](progress.md#dbの実装) |
| 認証 | Better Auth（OAuthのGoogle・GitHubのみ） | サーバー保存の構成（試験的な機能）でのみ使う。[Issue #38](https://github.com/Hue-215/OSLAF/issues/38)で決定。MIT。セキュリティに関わるため、実績のあるライブラリから選んだ。Drizzleのアダプターで、進捗と同じDB（SQLiteの`sqlite-proxy`、D1）にユーザーとセッションを保存でき、推移的な依存もすべてMITで、ネイティブのビルドを要しない。OAuthのみとし、パスワードの保管とメールの送信のサービスを不要にした。比較した候補：Auth.js（auth-astro。2025年9月以降はセキュリティの修正のみで、新規の採用に不向き）、arcticなどによる自作（セキュリティに関わる実装を自前で保守することになる）、Cloudflare Access（Workersの構成に限られ、Node.jsの構成で動作しない）、ホスティング型のClerk・Auth0（外部のサービスへの依存と費用）。バージョンは固定する。仕様は[認証](auth.md) |
| 教材 | MDX + Content Collections | frontmatterをzodで検証。構成と書き方は[教材の構成](content-schema.md) |
| 数式 | Typst（MathMLで出力） | 記法はTypstの数式の記法。remark-mathで本文から切り出し、rehypeプラグインがビルド時にTypstのHTMLの出力でMathMLに変換する。図の中の数式と記法を1つにするため、KaTeX（LaTeXの記法）から置き換えた（[Issue #77](https://github.com/Hue-215/OSLAF/issues/77)）。表示はブラウザのMathMLの処理で、フォントはSTIX Two Mathをフレームワークに同梱して自己ホストする（閲覧環境によらず同じ見た目にするため。ゴシック系のNoto Sans Mathと比べ、教科書で見慣れた明朝系を選んだ）。Astro 7.4の時点で標準のMarkdownの処理系（`satteri`）はremark・rehypeのプラグインを実行しないため、integrationが`markdown.processor`に`@astrojs/markdown-remark`の`unified()`を設定する。MDXもこの設定を引き継ぐ |
| 図 | Typst（パッケージはCeTZ・lilaq・fletcher） | 模式図はCeTZ、グラフはlilaq、ノードと矢印の図はfletcher。ソースは科目のリポジトリで管理し、ビルド時にSVGへ変換して、図のデザインを統一する（[教材の構成](content-schema.md#図)）。Mermaid・matplotlib・TikZから置き換えた（[Issue #77](https://github.com/Hue-215/OSLAF/issues/77)）。matplotlib・TikZは図のソースから任意のコードを実行でき、Landlock・seccompによる隔離とLinux 6.2以降を要したため。また、TeX Live・Python・Chromiumをビルドの環境に要し、Workers Buildsなどのビルド環境で使えなかったため。Typstは外部のコマンドの実行、ファイルの書き込み、ワークスペースの外の読み取りの機能を持たず、npmで導入できる。パッケージはフレームワークに同梱する |
| Typstのコンパイラー | typst.ts（`@myriaddreamin/typst-ts-node-compiler`） | Apache-2.0。npmのパッケージにOSごとのビルド済みのバイナリを含み、`npm ci`のみで導入できる。公式のCLIはnpmで配布されておらず、GitHub Releasesから取得する仕組みを要するため選ばなかった。子プロセスで動かし、時間の上限で停止する（[教材の構成](content-schema.md#コンパイラー)）。Typst 0.15（MathMLの出力）を含む版がRC版のみのため、版を固定し、安定版が出た時点で上げる |
| フレームワークの配布 | Astroのintegration | gitのタグで配布。カリキュラムのプロジェクトが、フレームワークと科目を依存として取り込む。構成は[配布とリポジトリの構成](distribution.md) |
| 並び替えのドラッグ操作 | Pointer Events（自前の実装） | 依存を増やさず、順序の状態を出題画面のislandだけが持つため（SortableJSは自身でDOMを並べ替えるため、islandの状態とDOMの順序を二重に管理することになる。自前の実装では、状態からDOMに反映する）。マウス・タッチ・ペンを同じ処理で扱う。リストの端での自動スクロールはない（1画面に収まる少数の項目を想定）。[Issue #14](https://github.com/Hue-215/OSLAF/issues/14)で決定。動作は[出題画面と学習フロー](lesson-screen.md#並び替え)、アニメーションは[出題画面と学習フロー](lesson-screen.md#アニメーション) |
| アニメーション | CSSのトランジション・アニメーションと、Web Animations API（ライブラリなし） | 依存を増やさないため。並び替えの入れ替えはFLIP（DOM上の並べ替えの前後の位置の差を`transform`の初期値とし、0へ移動する）とする。項目の順序は、読み上げ順と表示順を一致させるためDOM上で並べ替えており、状態からDOMに反映する処理の中で前後の位置を比較できるため。ドラッグ中の項目は、掴んだ項目の位置を指やポインターの位置で示すため、ポインターに追従させる。`prefers-reduced-motion: reduce`ではアニメーションしない。[Issue #33](https://github.com/Hue-215/OSLAF/issues/33)で決定。動作は[出題画面と学習フロー](lesson-screen.md#アニメーション) |
| テスト | Vitest + Playwright Test | [テスト](testing.md) |
| リンター・フォーマッター | Biome | ESLint + Prettierより依存が少なく（プラグインなしで`.astro`・`.tsx`を扱える）、設定が単純なため。型情報を使う規則はないが、型の検査は`tsc --noEmit`（strict）が担う。版ごとに規則・整形の結果が変わるため、版を固定する。`.astro`はテンプレートを含めて扱う（experimentalの機能）。対象と使い方は[テスト](testing.md#静的な検査) |
| メッセージの言語 | 英語 | フレームワークが出力するメッセージ（ビルド時の検証の誤り、図の変換の失敗、例外、サーバーのログ）。日本語のフォントやロケールのない端末・CIのログでも読めるようにするため。科目名・パス・ツールのエラー出力など、教材やツールに由来する値はそのまま埋め込む。検証の誤りの見出しは`Content validation failed`。学習者が見る画面の文言は日本語 |
| デプロイ | 静的ホスティング、Node.jsのサーバー、Cloudflare Workers（wrangler） | ブラウザ保存の構成は、`dist/`を静的なファイルを配信するホスティングのルートに置く（[静的ホスティング](distribution.md#静的ホスティング)）。ビルドはNode.jsのみで行える。サーバー保存の構成で`@astrojs/node`を使う場合は、`node dist/server/entry.mjs`で起動する（[Node.jsのサーバー](distribution.md#nodejsのサーバー)）。Dockerfileの雛形は、ビルドに専用のツールが不要になったため廃止した。Cloudflare Workersは、ビルドの後に`wrangler deploy`で公開する（[Cloudflare](distribution.md#cloudflare)） |

## 未決

- 教材コンテンツのライセンス
