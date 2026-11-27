# 教材の構成

科目・ユニット・レッスンの構成と、レッスンのMDXの書き方。[Issue #4](https://github.com/Hue-215/OSLAF/issues/4)で決定した。用語は[ユニット一覧とマップ](unit-list.md#用語)に従う。

ページの種類と問題タイプの概念（入力方法と正誤判定）は[問題タイプ](question-types.md)を原本とし、本書はそのMDXでの書き方と、ビルド時に検証する条件を定める。

科目の取得元と、フレームワークへの取り込み方法は[配布とリポジトリの構成](distribution.md)に従う。本書のパスは、`curriculum.yaml`はカリキュラムのプロジェクトのルート、それ以外は科目の取得元のルート（`subject.yaml`のあるディレクトリ）からの相対パスとする。

## ファイル構成

```
curriculum.yaml               科目の順序、科目の取得元、科目をまたぐ前提（カリキュラムのプロジェクト）
subject.yaml                  科目名、ユニットの順序・科目内の前提、レッスンの順序（科目の取得元）
<ユニットID>/<レッスンID>.mdx    レッスン（科目の取得元）
```

科目は、ほかの科目を参照せずに単体で作成する。`curriculum.yaml`は、作成済みの科目を組み合わせる側が書き、科目の順序、科目の取得元、科目をまたぐ前提を定義する。

順序と前提は親のファイルに列挙して定義する。ファイル名の番号や、子のファイルの項目では定義しない。

図のソースの配置と、MDXから図を参照する方法は[Issue #6](https://github.com/Hue-215/OSLAF/issues/6)で決定する。

### ID

- 科目ID、ユニットID、レッスンIDは、英小文字と数字の並びをハイフンでつないだ文字列とする（正規表現`^[a-z0-9]+(-[a-z0-9]+)*$`）
- 科目IDは全体で、ユニットIDは科目内で、レッスンIDはユニット内で一意とする
- 科目IDは、`curriculum.yaml`を書く側が決める。科目の作成者は科目IDを参照しないため、別々に作成した科目のIDが重複した場合も、`curriculum.yaml`の科目ID（`subjects`、`sources`、`prereqs`）の変更で解消できる（変更前の進捗は次の項目のとおり引き継がれない）
- 科目IDとユニットIDには、[予約名](distribution.md#予約名)を使えない
- 科目をまたいで識別する場合は、ユニットを`<科目ID>/<ユニットID>`（以下、ユニットの完全ID）、レッスンを`<科目ID>/<ユニットID>/<レッスンID>`（以下、レッスンの完全ID）で表す。完全IDは識別子の表記で、ファイルのパスとは別とする
- 進捗はレッスンの完全IDで記録するため、IDを変更すると、変更前の進捗は引き継がれない

### curriculum.yaml

本節と次節の例の科目IDとユニットIDは、[ユニット一覧とマップ](unit-list.md#サンプルデータ)のモックのサンプルデータに合わせた。レッスンIDは仮の値とする。`curriculum.yaml`の例は`sources`を省略しているため、各科目を`./<科目ID>`から読む。

```yaml
subjects: [math, phys, mat]
prereqs:
  phys/mech: [math/vec]
  mat/stress: [phys/mech]
  mat/bmd: [math/calc]
  mat/defl: [math/calc]
```

| 項目 | 型 | 内容 |
| --- | --- | --- |
| `subjects` | 科目IDの配列 | 科目の順序。マップの列の順になる。1つ以上 |
| `sources` | 科目IDから、取得元への対応 | 科目の取得元。[科目の取得元](distribution.md#科目の取得元)を参照 |
| `prereqs` | ユニットの完全IDから、ユニットの完全IDの配列への対応 | 科目をまたぐ直接の前提。キーのユニットが、値のユニットを前提とする。省略時は空 |

ユニットの前提は、`subject.yaml`の科目内の前提と、`curriculum.yaml`の科目をまたぐ前提を合わせたものとする。

### subject.yaml

```yaml
name: 材料力学
units:
  - id: stress
    name: 応力とひずみ
    lessons: [stress, strain, stress-strain-curve]
  - id: react
    name: はりの反力
    prereqs: [stress]
    lessons: [supports, simple-beam, cantilever]
  - id: bmd
    name: せん断力と曲げモーメント
    prereqs: [react]
    lessons: [shear-force, cantilever-moment, simple-beam-moment, load-relation]
  - id: defl
    name: はりのたわみ
    prereqs: [bmd]
    lessons: [deflection-eq, deflection-calc]
```

| 項目 | 型 | 内容 |
| --- | --- | --- |
| `name` | 文字列 | 科目名 |
| `units` | ユニットの配列 | 学習順に並べる。1つ以上 |
| `units[].id` | 文字列 | ユニットID |
| `units[].name` | 文字列 | ユニット名 |
| `units[].prereqs` | ユニットIDの配列 | 同じ科目内の直接の前提。学習順で前のユニットのみを指定できる。省略時は空 |
| `units[].lessons` | レッスンIDの配列 | 学習順に並べる。1つ以上 |

## レッスンのMDX

frontmatterと、ページを表すコンポーネントの並びからなる。コンポーネントはフレームワークが提供するため、`import`は書かない。コンポーネントの外には、空行とMDXのコメント（`{/* */}`）のみを置ける。

```mdx
---
title: 片持ちはりの曲げモーメント
---

<Explain title="片持ちはり">
一端を固定し、他端を自由にしたはりを片持ちはりといいます。

$$
M(x) = -P(L - x)
$$
</Explain>

<Choice>
  <Prompt>固定端（$x = 0$）での曲げモーメントの大きさはどれですか。</Prompt>
  <Option correct>$PL$</Option>
  <Option>$\dfrac{PL}{2}$</Option>
  <Option>$\dfrac{P}{L}$</Option>
  <Option>$\dfrac{PL^2}{2}$</Option>
  <Explanation>$M(0) = -PL$となり、大きさは$PL$です。</Explanation>
</Choice>
```

### frontmatter

| 項目 | 型 | 内容 |
| --- | --- | --- |
| `title` | 文字列 | レッスン名 |

問題数はfrontmatterに書かず、ビルド時に本文から数える（[問題数](#問題数)）。

### ページの並び

- ページはコンポーネントの順に表示する
- 最後のページは問題とする。出題画面の「結果を見る」は、判定後の最終ページにのみ表示するため（[出題画面と学習フロー](lesson-screen.md#画面構成)）

### コンポーネント

コンポーネントの中身はMarkdownとして扱い、数式と図を含められる。ディスプレイ数式は、`$$`を前後の独立した行に置く（同じ行で閉じるとインラインの数式になるため）。

| コンポーネント | ページの種類 | 属性 |
| --- | --- | --- |
| `Explain` | 説明 | `title`（文字列、必須） |
| `Choice` | 選択 | `multiple`（真偽値。省略時は単一選択） |
| `Order` | 並び替え | `initial`（数値の配列、必須） |
| `Match` | 組み合わせ | `initial`（数値の配列、必須） |

`Explain`の子要素は本文とする。問題のコンポーネント（`Choice`、`Order`、`Match`）の子要素は、次の順に置く。

| 順 | 子要素 | 個数 | 内容 |
| --- | --- | --- | --- |
| 1 | `Prompt` | 1つ | 問題文。図を含む場合は、図を先頭に置く |
| 2 | タイプごとの項目 | 2つ以上 | 次の表のとおり |
| 3 | `Explanation` | 1つ | 解説 |

| タイプ | 項目 | 定義 |
| --- | --- | --- |
| 選択 | `Option` | 表示順に並べ、正解に`correct`属性を付ける。単一選択では`correct`を1つ、複数選択では1つ以上とする。数の目安は[問題タイプ](question-types.md#問題タイプ)に従う |
| 並び替え | `Item` | 正解の順序で並べる。`initial`に、初期表示の順序を`Item`の位置（0始まり）で指定する。`initial`は正解の順序と異なる順序とする |
| 組み合わせ | `Pair` | `Left`と`Right`を1つずつ含めて、正解の組を表す。左列は`Pair`の順に表示する。`initial`に、右列の表示順を`Pair`の位置（0始まり）で指定する |

並び替えと組み合わせの`initial`は、`Item`または`Pair`の位置をすべて1回ずつ含む。

組み合わせの例を示す。右列は「反力なし」「$R_y$のみ」「$R_x$と$R_y$」の順に表示する。

```mdx
<Match initial={[2, 0, 1]}>
  <Prompt>支持の種類と、その支持に生じる反力を組み合わせてください。</Prompt>
  <Pair><Left>移動支持（ローラー）</Left><Right>$R_y$のみ</Right></Pair>
  <Pair><Left>回転支持（ピン）</Left><Right>$R_x$と$R_y$</Right></Pair>
  <Pair><Left>自由端</Left><Right>反力なし</Right></Pair>
  <Explanation>支持が拘束する変位の数だけ反力が生じます。</Explanation>
</Match>
```

`Pair`の構造上、組み合わせは左右の項目数が同じで1対1に対応する。[問題タイプ](question-types.md#未決)の未決事項が決まった場合は、本書を合わせて変更する。

## 問題数

レッスンの問題数は、ビルド時に本文の問題のコンポーネントを数え、レッスンのエントリのデータとして持つ。ユニット一覧の「問題n問」と、完了画面の問題の総数に使う。数える処理の実装方法は[Issue #6](https://github.com/Hue-215/OSLAF/issues/6)で決定する。

## ビルド時の検証

次のいずれかに該当する場合は、ファイルと理由を表示してビルドを失敗させる。ファイル単体の検証はContent Collectionsのzodスキーマと、本文を解析するremarkプラグインで行う。ファイルをまたぐ検証（構成と前提）は、全ファイルの読み込み後に行う（実装方法は[Issue #6](https://github.com/Hue-215/OSLAF/issues/6)で決定）。

科目単体の検証（`curriculum.yaml`を除く条件）は、`curriculum.yaml`がなくても実行できるようにする。科目の取得元、integrationの設定、予約名に関する条件は、[配布とリポジトリの構成](distribution.md#ビルド時の検証)で定める。次の表の「列挙した科目のファイルが存在しない」は同書の「取得元に`subject.yaml`がない」を、「存在する科目のファイル」は同書の[科目のディレクトリ](distribution.md#科目のディレクトリ)を指す。

| 対象 | 条件 |
| --- | --- |
| ID | 形式が[ID](#id)の規則に反する、または重複する |
| 構成 | `curriculum.yaml`・`subject.yaml`に列挙した科目・レッスンのファイルが存在しない |
| 構成 | 存在する科目・レッスンのファイルが、`curriculum.yaml`・`subject.yaml`に列挙されていない |
| 前提 | 存在しないユニットを指す（`curriculum.yaml`では、キーのユニットを含む） |
| 前提 | `subject.yaml`で、学習順で同じか後のユニットを指す |
| 前提 | `curriculum.yaml`で、同じ科目のユニットを指す |
| 前提 | 科目内の前提と科目をまたぐ前提を合わせて、循環する |
| frontmatter・YAML | 必須の項目がない、型が異なる、または1つ以上とする配列が空 |
| 本文 | 表にないコンポーネント、`import`、コンポーネントの外の内容のいずれかがある |
| 本文 | 最後のページが問題でない |
| 本文 | 子要素の種類・個数・順序、または属性が、[コンポーネント](#コンポーネント)の定義に反する |

## 確認項目

教材の読み込みを実装するIssueで、自動テストとして実装する。テストの基盤は[Issue #6](https://github.com/Hue-215/OSLAF/issues/6)で決定する。

| 仕様 | 確認項目 |
| --- | --- |
| ファイル構成 | 科目・ユニット・レッスンが、`curriculum.yaml`・`subject.yaml`の列挙の順に並ぶ。ファイル名の順と異なるサンプルで確認する |
| ファイル構成 | ユニットの前提が、`subject.yaml`の科目内の前提と`curriculum.yaml`の科目をまたぐ前提を合わせたものになる |
| ビルド時の検証 | `curriculum.yaml`のない科目単体で、科目単体の検証が実行される |
| コンポーネント | サンプル教材の各問題タイプのページが、定義どおりの選択肢・項目の順序と初期表示で出題画面に表示され、正解の回答で正解と判定される |
| コンポーネント | `multiple`の有無で、単一選択と複数選択が切り替わる |
| 問題数 | 説明ページと問題ページを含むレッスンで、問題数が問題ページの数になる |
| ビルド時の検証 | 正しい教材のサンプルで、ビルドが成功する |
| ビルド時の検証 | 検証の表の各条件について、該当する誤りを1つだけ含むサンプルで、ファイルと理由を表示してビルドが失敗する。本文の条件は、少なくとも次の例で確認する：単一選択で`correct`が2つ、`initial`が正解の順序と同じ、`initial`の位置の重複と欠落、`Prompt`がない、`Explanation`が2つ、項目が1つ、最後のページが説明、`lessons`が空 |
