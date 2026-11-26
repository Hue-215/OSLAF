# 技術選定

OSLAF（Open-source learning application framework、仮称）の技術選定です。

複数科目のカリキュラムをDuolingo形式で学べるWebアプリを作ります。工学系の式・図表を扱います。フレームワークとコンテンツは別々に開発します。

## 方針

- 各分野でデファクトスタンダードの技術を選ぶ（npmのダウンロード数で確認する）
- ブラウザで動かし、OSごとのビルドを不要にする
- 式や図のソースはテキストのまま管理し、表示用の形式にはビルド時に変換する
- 細部の仕様は、コンテンツ側に入れたい具体的な内容から決める

## 決定

| 項目 | 選定 | 備考 |
| --- | --- | --- |
| ライセンス | MIT | 依存はMIT・BSD・Apache-2.0系に揃える。GPL・AGPLは入れない。license-checkerで確認する |
| フレームワーク | Astro + @astrojs/node（standalone） | 教材ページは静的生成する。ユーザーの状態を扱うページだけ`prerender = false`にする |
| UI | React | 出題画面などをislandとして置く |
| サーバーとの通信 | Astro Actions | |
| ORM | Drizzle | SQLite・PostgreSQL・D1のどれにも移れる |
| DB | SQLite | ローカルで読み書きする。公開を検討する段階で再検討する |
| 認証 | Better Auth | 必要になってから導入する |
| 教材 | MDX + Content Collections | frontmatterをzodで検証する。gitで差分を見られる |
| 数式 | KaTeX | remark-math + rehype-katex。ビルド時に変換する |
| 図 | Mermaid | |
| グラフ | matplotlib | ビルド時にSVGを出力する。スクリプトはリポジトリで管理する |
| 回路図 | circuitikz | TeX Live + dvisvgmでビルド時にSVG化する |
| 配布 | Docker | マルチステージビルド。Python・TeX Liveはビルド用ステージにだけ入れる |

## 後回し

- FSRS（ts-fsrs）による復習間隔の計算
- 認証・同期。最初はブラウザ保存（IndexedDB + Dexie）だけでもよい

## 未決

- 関数をインタラクティブに動かす問題が必要になった場合のJSXGraph
- フレームワークとコンテンツを別々に開発する際の、リポジトリ構成とコンテンツの取り込み方
