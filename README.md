# OSLAF

OSLAFは、複数科目のカリキュラムをマイクロラーニング形式で学習するWebアプリを作るための、[Astro](https://astro.build/)のintegrationです。

選択・並び替え・組み合わせの問題を作成可能なほか、Typstによる数式および図の描画に対応します。

## 構成

OSLAFでは、科目単位で作成した教材を組み合わせ、1つのカリキュラムとして公開します。科目をnpmパッケージとして作成することで、作者の異なる科目を扱うことが可能です。また、カリキュラムのリポジトリ内に独自の科目を作成することも可能です。

科目を跨ぐユニットの依存関係はカリキュラム側で定義し、学習者はユニット一覧とマップで確認することが可能です。

Node.js 22.23.4以上、Linuxの環境にて動作を確認しています。

## 科目の作成

[examples/subject](examples/subject)を雛形に、1つのリポジトリに1つの科目を作成します。最小構成は次のとおりです。

```
package.json
astro.config.mjs          プレビュー用
src/content.config.ts     プレビュー用
subject.yaml
<ユニットID>/<レッスンID>.mdx
<ユニットID>/figures/<名前>.typ   図を使う場合
```

`package.json`

```json
{
  "name": "@x/math",
  "version": "0.1.0",
  "type": "module",
  "files": ["subject.yaml", "*/*.mdx", "*/figures/*"],
  "scripts": { "dev": "astro dev", "build": "astro build" },
  "peerDependencies": { "oslaf": "^0.1.0" },
  "devDependencies": {
    "oslaf": "github:Hue-215/OSLAF#v0.1.0",
    "astro": "^7.4.13"
  }
}
```

`astro.config.mjs`（`subject`はプレビュー用の科目IDです）

```js
import { defineConfig } from 'astro/config';
import oslaf from 'oslaf';

export default defineConfig({
  integrations: [oslaf({ subject: 'math', progress: 'browser' })],
});
```

`src/content.config.ts`

```ts
export { collections } from 'oslaf/content';
```

`subject.yaml`

```yaml
name: 数学
units:
  - id: calc
    name: 微積分
    lessons: [derivative]
```

`calc/derivative.mdx`（最後のページは問題にします）

```mdx
---
title: 導関数
---

<Explain title="導関数">
$x^n$の導関数は$n x^(n-1)$です。
</Explain>

<Choice>
  <Prompt>$x^2$の導関数はどれですか。</Prompt>
  <Option correct>$2x$</Option>
  <Option>$x$</Option>
  <Option>$2x^2$</Option>
  <Explanation>$n = 2$のため、$2x$です。</Explanation>
</Choice>
```

`npm install`の後、`npm run dev`で科目単体をプレビューできます。問題タイプや数式・図の書き方は[教材の構成](docs/content-schema.md)、科目のバージョンの上げ方は[配布とリポジトリの構成](docs/distribution.md#科目のバージョン)を参照してください。

## カリキュラムの作成

[examples/static](examples/static)を雛形に、科目を依存に加え、`curriculum.yaml`で組み合わせます。

`package.json`

```json
{
  "private": true,
  "type": "module",
  "scripts": { "dev": "astro dev", "build": "astro build", "preview": "astro preview" },
  "dependencies": {
    "oslaf": "github:Hue-215/OSLAF#v0.1.0",
    "@x/math": "github:x/math#v0.1.0",
    "astro": "^7.4.13"
  }
}
```

`astro.config.mjs`

```js
import { defineConfig } from 'astro/config';
import oslaf from 'oslaf';

export default defineConfig({
  integrations: [oslaf({ progress: 'browser' })],
});
```

`src/content.config.ts`

```ts
export { collections } from 'oslaf/content';
```

`curriculum.yaml`

```yaml
subjects: [math]
sources:
  math: '@x/math'
```

`npm install`と`npm run build`の後、生成された`dist/`の内容を静的ホスティングのルートに配置します。サブディレクトリへの配置（`base`の設定）には対応していません。

科目を跨ぐ依存関係の書き方は[教材の構成](docs/content-schema.md#curriculumyaml)、進捗をサーバーに保存する構成（試験的な機能）は[配布とリポジトリの構成](docs/distribution.md)を参照してください。

## ユーザーのデータの扱い

標準の構成では、進捗と画面の表示状態を学習者のブラウザ（`localStorage`、Cookie、`sessionStorage`）に保存します。Cookie（前回の科目など）はページの要求とともにホスティングへ送られますが、サーバー側では使用しません。また、科目が外部の画像を参照している場合は、ブラウザがその画像のサーバーから読み込みます。

進捗をサーバーに保存する構成（OAuth認証によるログイン機能を含む）は現在試験的な段階であり、セキュリティ面に複数の懸念があるため利用を推奨しません。

この構成を使う場合は、[秘密情報の管理](docs/distribution.md#設定値の保管場所)、[レート制限](docs/distribution.md#認証の設定)、[バックアップ](docs/distribution.md#バックアップと復元)を参照してください。

## ライセンス

OSLAFは[MIT](LICENSE)ライセンスで提供します。同梱するフォント（Noto Sans JP、STIX Two Math。SIL OFL 1.1）とTypstのパッケージ（CeTZはLGPL-3.0-or-later）はそれぞれのライセンスに従い、ライセンスの文書は[src/internal/typst/](src/internal/typst/)の各ディレクトリに置いています。

## セキュリティ

脆弱性を発見した場合は、公開のIssueではなく[SECURITY.md](SECURITY.md)の方法で報告してください。
