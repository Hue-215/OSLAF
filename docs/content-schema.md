# 教材の構成

科目・ユニット・レッスンの構成と、レッスンのMDXの書き方。[Issue #4](https://github.com/Hue-215/OSLAF/issues/4)で決定した。用語は[ユニット一覧とマップ](unit-list.md#用語)に従う。

ページの種類と問題タイプの概念（入力方法と正誤判定）は[問題タイプ](question-types.md)を原本とし、本書はそのMDXでの書き方と、ビルド時に検証する条件を定める。

科目の取得元と、フレームワークへの取り込み方法は[配布とリポジトリの構成](distribution.md)に従う。本書のパスは、`curriculum.yaml`をカリキュラムのプロジェクトのルート、それ以外を科目の取得元のルート（`subject.yaml`のあるディレクトリ）からの相対パスとする。

## ファイル構成

```
curriculum.yaml               科目の順序、科目の取得元、科目をまたぐ前提（カリキュラムのプロジェクト）
subject.yaml                  科目名、ユニットの順序・科目内の前提、レッスンの順序（科目の取得元）
<ユニットID>/<レッスンID>.mdx    レッスン（科目の取得元）
<ユニットID>/figures/<ファイル名>  図のソースと画像（科目の取得元）
```

科目は、ほかの科目を参照せずに単体で作成する。`curriculum.yaml`は、作成済みの科目を組み合わせる側が書き、科目の順序、科目の取得元、科目をまたぐ前提を定義する。

順序と前提は親のファイルに列挙して定義する。ファイル名の番号や、子のファイルの項目では定義しない。

図のソースと画像は、ユニットのディレクトリの`figures/`に置く（[図](#図)）。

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
| 組み合わせ | `Pair` | `Left`と`Right`を1つずつ含めて、正解の組を表す。左列は`Pair`の順に表示する。`initial`に、右列の表示順を`Pair`の位置（0始まり）で指定する。`initial`は`Pair`の順と同じでもよい（学習者には右列の並びが正解の順かどうか分からないため） |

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

### コンポーネントの書き方

ページのコンポーネント（`Explain`、`Choice`、`Order`、`Match`）は、開始タグ・内容・終了タグを1行に書かない。1行に書くと、MDXでは段落の中の要素になり、`<p>`の中にページが描画されるため。子要素（`Prompt`、`Option`など）は、1行に書いてもよい。

コンポーネントの属性は、次の形で書く。表にない属性、同じ属性の重複、`{...props}`の形の属性は書けない。

| 型 | 書き方 |
| --- | --- |
| 文字列 | 引用符で囲む（`title="片持ちはり"`）。`title={"片持ちはり"}`のような式は書けない |
| 真偽値 | 属性名のみ（`multiple`）で真。`multiple={true}`・`multiple={false}`も書ける |
| 数値の配列 | `initial={[2, 0, 1]}`。要素は0以上の整数のリテラルとする |

属性は[コンポーネント](#コンポーネント)の表のとおりとし、子要素のコンポーネントの属性は次のとおりとする。どちらの表にもないコンポーネントは属性を持たない。

| コンポーネント | 属性 |
| --- | --- |
| `Option` | `correct`（真偽値。省略時と`correct={false}`は不正解） |

コンポーネント（名前が英小文字で始まらない要素（`Foo`、`_foo`、`$foo`、`Foo-bar`）、`a.b`の形の名前の要素、名前のない要素`<>`）は、次の場所にのみ置ける。それ以外の場所に置いた場合は、表にないコンポーネントとして扱う。

| 場所 | 置けるコンポーネント |
| --- | --- |
| 最上位 | `Explain`、`Choice`、`Order`、`Match` |
| `Choice` | `Prompt`、`Option`、`Explanation` |
| `Order` | `Prompt`、`Item`、`Explanation` |
| `Match` | `Prompt`、`Pair`、`Explanation` |
| `Pair` | `Left`、`Right` |
| 本文（`Explain`、`Prompt`、`Option`、`Item`、`Left`、`Right`、`Explanation`の中） | なし |

- 本文の中には、[書けるHTMLの要素](#書けるhtmlの要素と属性)（`<br />`、`<sup>`など）とコメントのみの式（`{/* ... */}`。中身が空・空白のみの`{}`を含む）を書ける。HTMLの要素の中にも、コンポーネントは置けない
- 本文の中には、コメント以外の式（`{1 + 1}`、`{<Foo />}`など）を書けない。式はビルド時に評価され、中身を検証できないため（式の中のJSXを検証しても、関数の呼び出しなどJSX以外の式が実行される）。文章に波括弧を書くときは、`\{`のようにエスケープする。数式の中の`{ }`は式にならない。検証は、MDXのページと同じ構文の拡張（GFMとremark-math）で本文を解析し、表のセルや脚注の中の式も対象とする。ページのGFMは、利用者の設定によらず有効に固定する
- 本文の中にも、`import`・`export`は書けない。MDXはコンポーネントの中の`export`もモジュールの最上位に移し、ビルド時に実行するため
- HTMLの要素の属性は、引用符で囲んだ文字列（`title="説明"`）と属性名のみ（`open`）の形で書く。値を式にした属性（`title={"説明"}`）と`{...props}`の形の属性は、同じ理由で書けない。書ける属性は[書けるHTMLの要素と属性](#書けるhtmlの要素と属性)の表のとおりとする
- 最上位、および問題のコンポーネント・`Pair`の子要素の間には、HTMLの要素を置けない。問題のコンポーネントと`Pair`の子要素の間には、空白とMDXのコメントのみを置ける
- 自己終了タグ（`<Explain title="a" />`）も書ける。`Explain`・`Prompt`など、本文を持つコンポーネントの本文が空であることは検証しない

### 書けるHTMLの要素と属性

本文の中には、次の表のHTMLの要素と属性のみを書ける。それ以外の要素と属性は、未知のものを含めて誤りとする。

- 書ける要素と属性は、文章の構造と装飾に必要なものに限る。ファイルの埋め込み（`img`、`video`、`iframe`など）、スクリプト、スタイル、フォーム、SVG、MathMLは書けない。図はMarkdownの画像の記法（[図](#図)）、数式は`$`の記法で書く。ページの動作と見た目を変える場合は、科目ではなく、科目を組み合わせるカリキュラムの側で行う
- 書けるものを列挙する。書けないものを列挙する方式では、ブラウザーやAstroの処理（要素名の切り詰め、`set:html`など）の変化と、列挙の漏れで、検証を迂回できるため
- ローカルのファイルの参照は、Astroがビルドに取り込まず、ビルドが成功したまま実行時に欠ける。書ける要素と属性のうち、ファイルを参照できるのは`a`の`href`のみで、リンクとしてページを移動する（Markdownのリンクと同じ）

| 種類 | 要素 |
| --- | --- |
| 文字の装飾 | `br`、`wbr`、`span`、`strong`、`em`、`b`、`i`、`u`、`s`、`small`、`mark`、`sup`、`sub`、`code`、`kbd`、`samp`、`var`、`abbr`、`dfn`、`q`、`cite`、`ins`、`del`、`bdi`、`bdo` |
| ルビ | `ruby`、`rt`、`rp` |
| ブロック | `div`、`p`、`blockquote`、`pre`、`hr`、`h1`〜`h6`、`figure`、`figcaption`、`details`、`summary` |
| リスト | `ul`、`ol`、`li`、`dl`、`dt`、`dd` |
| 表 | `table`、`caption`、`thead`、`tbody`、`tfoot`、`tr`、`th`、`td`、`colgroup`、`col` |
| リンク | `a` |

| 対象 | 属性 |
| --- | --- |
| 書けるすべての要素 | `title`、`lang`、`dir` |
| `a` | `href` |
| `ol` | `start`、`reversed`、`type` |
| `li` | `value` |
| `th`・`td` | `colspan`、`rowspan` |
| `th` | `scope` |
| `col`・`colgroup` | `span` |
| `details` | `open` |

- 名前が英小文字で始まる要素をHTMLの要素とする。要素名と属性名は、ASCIIの英大文字のみを小文字にしてから表と照合する（`<bR />`、`colSpan`も書ける）。ブラウザーがHTMLの要素名と属性名のASCIIの大文字・小文字を区別しないため。ASCII以外の文字は変換しない
- 表と完全に一致しない名前は誤りとする。例：名前空間の付いた名前（`svg:image`、`xlink:href`）、`scriptµ`（Astroは要素名として正しい先頭の部分のみを出力し、`<script>`になる）、`custom-element`
- `id`・`class`・`style`は書けない。`id`はフレームワークや脚注のIDと衝突し、`class`・`style`はページの見た目を変えるため
- `data-*`属性は書けない。出題画面がページ・選択肢・解説・フィードバックの位置などを`data-*`属性（`data-page`、`data-option`、`data-explanation`、`data-feedback-slot`など）で検索するため、本文に書くと出題画面の動作を変えられる（[Issue #29](https://github.com/Hue-215/OSLAF/issues/29)）。出題画面の検索方法は変更せず、本文に書けない属性とする。フレームワークの変換が生成する属性（脚注の`data-footnote-*`など）は、出題画面が検索する属性と名前が重ならない
- 誤りのメッセージには、書いたとおりの名前を使う
- `href`の値と、本文の中のMarkdownのリンク（`[リンク](javascript:...)`）・リンクの定義（`[f]: javascript:...`）のURLには、`javascript:`のURLを書けない。リンクのクリックでコードを実行するため。書ける属性のうちURLを受け取るのは`href`のみのため、ほかの属性の値は判定しない。画像のURLは、[図](#図)の参照の条件で誤りになる
  - ブラウザーのURLの解釈に合わせ、先頭の空白と制御文字（U+0000〜U+0020）を除き、途中のタブ・改行（U+0009、U+000A、U+000D）を除いて、大文字・小文字を区別せずに`javascript:`で始まるかで判定する。文字参照（`&#58;`など）は、MDXの解析で解決された値で判定する
  - `data:`のURLは対象外とする。ブラウザーは`data:`のURLへのページ全体の移動を遮断し、`data:`のURLを読み込める`iframe`・`object`は書けないため
  - `<javascript:...>`の形は、MDXではJSXとして解析され、自動リンクにならない
- Markdownの記法とフレームワークの変換が生成する要素は、本文の検証の後に生成されるため、表の対象にならない。GFMのタスクリストの`<input>`、脚注の`section`と`id`、画像の`img`、図の変換の`span`・`svg`、Mermaidの図の`<picture>`（[変換](#変換)）、KaTeXの数式の要素など

## 図

図のソースと画像は、レッスンと同じユニットのディレクトリの`figures/`に置き、MDXから画像の記法で参照する。

```
<ユニットID>/figures/<名前>.tex   TikZ
<ユニットID>/figures/<名前>.py    matplotlib
<ユニットID>/figures/<名前>.png   画像（拡張子が.tex・.py以外はAstroの標準の処理）
```

```mdx
<Explain title="片持ちはり">
![片持ちはりと集中荷重](./figures/cantilever.tex)
</Explain>
```

- 画像は、インライン形式（`![代替テキスト](URL)`）で書く。参照形式の画像（`![図][f]`、`![f][]`、`![f]`と、定義`[f]: <URL>`の組）と`<img>`要素は、外部の画像を含めて書けない。参照形式の画像は、図の参照の検証と変換を経ずにAstroが定義を解決してビルドに取り込むため。`<img>`要素は[書けるHTMLの要素](#書けるhtmlの要素と属性)に含まれない。外部の画像もインライン形式で書けるため、書き方を1つに限り、検証と変換の対象をインライン形式のみとする
- 定義のない参照形式の画像は、Markdownの仕様どおり文字列として表示し、誤りにしない。リンクの参照形式（`[リンク][f]`）とその定義は、本文の中に書ける。最上位の定義は、コンポーネントの外の内容とする
- ローカルの画像（`http:`・`https:`・`data:`以外）の参照は`./figures/<ファイル名>`の形に限る。科目のパッケージの`files`（[科目のリポジトリ](distribution.md#科目のリポジトリ)）に含まれる場所に限定し、科目の外のファイルを変換しないため
- ローカルの画像の代替テキストは必須とし、生成した図の`aria-label`にする
- 図のソースは1ファイルで完結させる。変換は一時ディレクトリで行うため、相対パスでほかのファイルを参照できない
- Mermaidは、言語を`mermaid`としたコードブロックで書く。Font Awesomeのアイコン（`fa:`）は使わない（[技術選定](tech-stack.md#決定)のライセンス）

### 変換

remarkプラグインが`.tex`・`.py`の画像を、`<span class="oslaf-figure" role="img" aria-label="<代替テキスト>">`と、ビルド時に生成したインラインのSVGに置き換える。段落の中に置けるよう、インライン要素とする。

| 種類 | ソースの内容 | 変換 |
| --- | --- | --- |
| TikZ | `tikzpicture`環境。前に`\usetikzlibrary`を置ける | フレームワークの前文（`standalone`、`luatexja`、`tikz`）で包み、`lualatex -no-shell-escape --nosocket`でPDFにし、`dvisvgm --pdf --no-fonts --exact-bbox`でSVGにする |
| matplotlib | pyplotで現在の図に描くスクリプト。`savefig`は呼ばない | フレームワークの実行用スクリプトが、フォント（TeX Liveに含まれる原ノ味角ゴシック）と既定のスタイルを設定してからスクリプトを実行し、文字をパスにした透明な背景のSVGを保存する |
| Mermaid | コードブロック | rehype-mermaid（`img-svg`。ダークテーマ版も生成し、`<picture>`で切り替える）。見た目は[Mermaidの図の見た目](#mermaidの図の見た目)を参照 |

Pythonは、環境変数`OSLAF_PYTHON`、省略時は`PATH`の`python3`を使う。TikZの変換でも、[隔離](#変換の隔離)の起動スクリプトにPythonを使う。科目のスクリプトが使えるPythonのパッケージは、[配布とリポジトリの構成](distribution.md#フレームワークのリポジトリ)の`requirements.txt`のものに限る。

生成したSVGは、両テーマと同じページの複数の図に対応するため、次のとおり加工する。

- 要素のIDと参照に、図ごとの接頭辞を付ける。`url(#…)`は、大文字・小文字を区別せずに対象とする
- 黒（`#000`、`#000000`、`black`）を`currentColor`に置き換え、ルートの`fill`を`currentColor`にする
- 白（`#fff`、`#ffffff`、`white`）を背景色（`var(--bg)`）に置き換える

それ以外の色は両テーマで同じ色になるため、教材の作成者が両テーマの背景で読める色を選ぶ。図に埋め込む原ノ味角ゴシックはSIL OFL 1.1で、字形を生成物に含めることを許可している。

変換の結果は`node_modules/.cache/oslaf/figures/`に保存し、次の値のハッシュが同じなら再利用する。開発サーバーで図のソースだけを変更した場合は、MDXを保存し直すまで反映しない。

- 図の種類とソースの内容
- フレームワークの変換処理のファイル（`src/internal/figures/render.ts`、`svg.ts`、`sandbox.py`、`preparation/`の固定の図）の内容
- ツールのバージョン（`lualatex`と`dvisvgm`、またはPythonとmatplotlib）。ビルドのプロセスごとに1回だけ取得する
- 隔離せずに変換したか（`OSLAF_UNSAFE_FIGURES=1`）

変換に失敗した場合は、MDXと図のソースのパス、ツールのエラー出力を表示してビルドを失敗させる。1つの図の変換が120秒以内に終わらない場合、matplotlibの図で原ノ味角ゴシックが見つからない場合、変換を[隔離](#変換の隔離)できない場合、変換結果が[図のSVGの検査](#図のsvgの検査)に反する場合も、失敗とする。

### 図の配置

図のみの段落とMermaidの図は、ブロックの数式と同様に、中央揃えで表示する（[Issue #50](https://github.com/Hue-215/OSLAF/issues/50)）。

- 図のみの段落は、空白を除くと図（`.tex`・`.py`の図、画像）だけからなる段落とする。図は複数でもよい。リンクで包んだ画像を含む段落は対象外
- CSSでは段落の中のテキストの有無を判定できないため、rehypeプラグイン（`src/internal/figures/rehype-figure-paragraphs.ts`）が図のみの段落に`oslaf-figure-paragraph`クラスを付ける
- Mermaidの図は、本文の直下（`.prose > picture`）に置いた場合に中央揃えとする。Mermaidの図は段落の外に出力される
- 文中に置いた図は、インラインのまま表示する
- 組み合わせの正解の注記で図を代替テキストに置き換えた段落は、中央揃えにしない

### Mermaidの図の見た目

Mermaidの図は、出題画面の[デザイントークン](lesson-screen.md#デザイントークン)に合わせる（[Issue #34](https://github.com/Hue-215/OSLAF/issues/34)で決定）。変換方式は`img-svg`のまま、Mermaidの`base`テーマに、テーマごとの`themeVariables`を設定する。ライトテーマの設定はrehype-mermaidの`mermaidConfig`、ダークテーマの設定は`dark`に渡す（`dark: true`はMermaidの`dark`テーマになるため）。設定は`src/internal/mermaid-theme.ts`に置く。

| 要素 | 見た目 |
| --- | --- |
| ノード | 背景は`--fg-faint`、枠線は1pxの`--fg-muted`。`--fg-faint`は背景とのコントラスト比が低く（ライト1.28:1、ダーク1.37:1）、塗りだけでは図形の境界が見えないため、背景に対して5.5:1（ライト）・7.06:1（ダーク）の`--fg-muted`で枠線を付ける |
| サブグラフ | 背景は`--bg`、枠線は1pxの`--fg-muted` |
| エッジ（矢印の線） | 1pxの`--fg-muted`。ラベルの背景は`--bg` |
| 文字 | `--fg`。大きさはSVGの座標で16px（本文の`1rem`と同じ）。本文の幅より広い図は`max-width: 100%`で縮小され、表示上の文字も小さくなる |
| フォント | `'Noto Sans JP', 'Noto Sans CJK JP', sans-serif`。`<img>`の中からはページのWebフォントを使えないため、閲覧環境のフォントを使う（Windows・macOSでは実質`sans-serif`）。設定の最上位の`fontFamily`と`themeVariables.fontFamily`の両方に指定する（`mermaid-isomorphic`は最上位の既定に`arial,sans-serif`を入れるため） |

アクセント・正解・不正解の色は、操作の状態や正誤を表すため使わない。Mermaidの変数とトークンの対応は次のとおり。

| Mermaidの変数 | トークン |
| --- | --- |
| `background`、`secondaryColor`、`tertiaryColor`、`clusterBkg`、`edgeLabelBackground` | `--bg` |
| `primaryColor`、`mainBkg`、`noteBkgColor`、`actorBkg`、`labelBoxBkgColor` | `--fg-faint` |
| `primaryBorderColor`、`nodeBorder`、`secondaryBorderColor`、`tertiaryBorderColor`、`clusterBorder`、`noteBorderColor`、`actorBorder`、`labelBoxBorderColor`、`lineColor`、`actorLineColor`、`signalColor` | `--fg-muted` |
| `primaryTextColor`、`secondaryTextColor`、`tertiaryTextColor`、`textColor`、`titleColor`、`noteTextColor`、`actorTextColor`、`signalTextColor`、`labelTextColor`、`loopTextColor` | `--fg` |
| `darkMode` | ダークテーマでのみ`true` |

調整はフローチャート（`flowchart`）とシーケンス図（`sequenceDiagram`）で確認した。ほかの種類も同じ変数の色になるが、次は対象外とする。

- 区別に多色を使う図（円グラフ、ガントチャートなど）の配色。デザイントークンに分類用の色がなく、`base`テーマの派生の色では背景と区別できない部分が出る
- ノードの角丸（`--radius`）。`themeVariables`では指定できないため
- 閲覧環境のフォントとビルド時の計測の差による、ラベルの幅のずれ（`img-svg`の制約）

### 画像の表示

`.tex`・`.py`以外の画像（PNG・JPEG・外部の画像など）は、Astroの標準の処理で`<img>`として出力し、色を加工しない。透明な背景に暗い色で描いた画像もダークテーマで読めるよう、ダークテーマでのみ、明るい背景の台紙を付けて表示する（[Issue #54](https://github.com/Hue-215/OSLAF/issues/54)で決定）。ライトテーマでは付けない。

| 項目 | 値 |
| --- | --- |
| 背景色 | `#FAFAFA`（ライトテーマの`--bg`と同じ値。変数ではなく値で指定する） |
| 余白 | 8px（画像の外側に加える。本文の幅が足りる場合、画像の表示の大きさは変えない） |
| 角丸 | `--radius` |

- 対象は、本文（説明、問題文、選択肢、並び替え・組み合わせの項目、解説、組み合わせのフィードバックで複製する相手の項目）の`<img>`のうち、`<picture>`に含まれないもの。`.tex`・`.py`の図（インラインのSVG）はテーマに追従するため、Mermaidの図はダークテーマ版を持つため、対象外とする。本文に`<img>`要素は直接書けないため（[図](#図)）、対象の`<img>`は、`.tex`・`.py`以外のMarkdownの画像のみとなる
- 不透明な画像（写真など）にも付く
- 背景色は、ダークテーマでは`--bg`が`#000000`となるため、変数を使わず値で指定する。ライトテーマの`--bg`を変更しても追従しない
- 余白を含めて、本文の幅を超えない。本文の幅が足りない場合は、余白を保ったまま画像を縮小する

### 変換の隔離

科目は他のリポジトリから取り込むため（[科目の取得元](distribution.md#科目の取得元)）、図のソース（matplotlibのスクリプト、TikZの`\directlua`など）を信頼しない。図の変換のツール（matplotlibの実行用スクリプト、`lualatex`、`dvisvgm`）は、ビルドの環境の秘密情報を読めず、ネットワークに接続できず、作業ディレクトリの外に書き込めないよう、隔離して実行する（[Issue #39](https://github.com/Hue-215/OSLAF/issues/39)）。`lualatex`の`-no-shell-escape`は外部のコマンドの実行のみを禁止し、`\directlua`の`io.open`で`/proc/self/environ`や任意のファイルを読めるため、それだけでは足りない。

隔離にはLinuxのカーネルの機能を使い、Python標準の`ctypes`でシステムコールを呼び出す（依存は追加しない）。必要な環境は、Landlockが有効な（LSMの一覧に`landlock`を含む）Linux 6.2以降で、アーキテクチャはx86_64・aarch64とする。Docker（標準のseccompのプロファイル）の`docker run`と`docker build`の中でも使える（Docker 29.9で確認）。ユーザー名前空間（bubblewrapなど）はDockerの中で使えず、WebAssembly（Pyodide）での実行は`import js`でNodeの機能に到達でき、TikZにも使えないため、採用しない。

| 機能 | 制限 |
| --- | --- |
| Landlock（ABI 3以降） | ファイルの読み取り・実行を、次の表のパスに限る。書き込み（作成・削除・切り詰めを含む）は、作業ディレクトリと`/dev/null`（準備の場合はツールのキャッシュも）に限る。ABI 4以降はTCPの接続・待ち受け、ABI 6以降は抽象UNIXソケットとシグナルの範囲も制限する |
| seccomp | `socket`・`io_uring_setup`・`add_key`・`request_key`・`keyctl`を拒否する（UDP・UNIXドメインを含む`socket`によるソケットの作成と、カーネルのキーリング。`socketpair`はプロセスの外に接続できないため許可する）。Landlockが制限しないファイルの属性の変更（`chmod`・`chown`・拡張属性・時刻の系統のシステムコール）も拒否する。ほかのアーキテクチャのシステムコールとx32 ABIは、プロセスを停止する |

| 読み取りを許可するパス | 理由 |
| --- | --- |
| `/usr`、`/bin`、`/sbin`、`/lib`、`/lib32`、`/lib64`、`/etc/ld.so.cache`、`/etc/fonts`、`/etc/texmf`、`/dev/urandom` | システムのコマンド・ライブラリ・フォント |
| Pythonの`sys.prefix`・`sys.base_prefix`・`sys.exec_prefix`と、`sys.path`の各ディレクトリ | matplotlibの実行 |
| `kpsewhich -var-value`の`TEXMFDIST`・`TEXMFMAIN`・`TEXMFLOCAL`・`TEXMFSYSVAR`・`TEXMFSYSCONFIG` | TeX Live |
| 実行するコマンドと`kpsewhich`の実体のディレクトリ | `/usr`の外に導入したTeX Live |
| ツールのキャッシュ（読み取り専用） | 下記 |

- `/proc`、`/tmp`、ホームディレクトリ、プロジェクトのディレクトリは読めない。`/proc/<親のPID>/environ`から、ビルドのプロセスの環境変数を読めないようにするため
- ツールには、ビルドのプロセスの環境変数を引き継がず、`PATH`、`HOME`・`TMPDIR`（作業ディレクトリ）、`LANG=C.UTF-8`と、ツールのキャッシュの変数のみを渡す
- 起動スクリプト（`src/internal/figures/sandbox.py`）が制限を適用してからツールを`exec`する。制限は子プロセスにも引き継がれる
- 起動スクリプトは、制限の適用後、`exec`の前にfd 3へ通知（`READY`）を書いて閉じる。通知がないまま終了した場合は、終了コードによらず変換の失敗とする（`The isolation launcher exited before applying the restrictions`）。隔離していないツールの結果を受け入れないため。隔離を無効にする方法を表示するのは、通知がなく終了コードが125の場合のみとする。図のスクリプトが同じ終了コードと表示で、隔離の無効化を勧める誤りを出せないようにするため。通知の後の終了コードは、ツールのものとして扱う
- ツールは新しいプロセスグループで起動し、終了時とタイムアウトの時に、グループ全体を停止する。図のスクリプトが起動した子プロセスを残さないため。グループを離脱したプロセスは残り得るが、隔離されたままのため許容する。そのプロセスが出力のパイプを保持していても、ツールの終了（またはタイムアウト）から1秒後にパイプを閉じ、ビルドを停止させない
- LandlockのABIが6未満（Linux 6.12未満）では、シグナルの範囲を制限しないため、図のスクリプトが同じユーザーのプロセスにシグナルを送れる。ビルドの妨害にとどまり、秘密情報には到達できないため許容する
- LandlockのABIが3未満の場合は、隔離できないものとする。許可していないファイルの切り詰め（`truncate`）を防げないため

フォントのキャッシュ（matplotlibのフォントの一覧、luaotfloadのフォントの名前と表）は、ビルドのプロセスごとに一時ディレクトリに作り、プロセスの終了時に削除する。種類ごとに、最初の変換の前に1回だけ、フレームワークに含む固定の図を、キャッシュへの書き込みを許可して（隔離して）変換する。科目の図の変換では、キャッシュを読み取り専用とし、ほかの図に影響する改ざんを防ぐ。matplotlibは`MPLCONFIGDIR`、TikZは`TEXMFCACHE`（`<キャッシュ>:<作業ディレクトリ>/texmf-var`。luaotfloadは書き込めるパスがないと終了するため、作業ディレクトリを後ろに加える）と`TEXMFVAR`（`<作業ディレクトリ>/texmf-var`）で指定する。準備では、どちらもキャッシュのディレクトリとする。テスト用のイメージで測定した時点（2026年12月）では、キャッシュがない場合、TikZの図1つの変換に約6秒かかった（ある場合は約1.4秒）。準備に失敗した場合は、`Failed to prepare the font cache for <種類> figures`とツールの出力を表示する。

隔離できない場合（Linux以外、Landlockが無効、古いカーネルなど）は、理由と次の設定を表示してビルドを失敗させる。

- 環境変数`OSLAF_UNSAFE_FIGURES=1`の場合は、隔離せずにツールを実行する（環境変数の制限、キャッシュの準備、[図のSVGの検査](#図のsvgの検査)は行う）。隔離せずに変換した結果は、変換の結果のキャッシュのキーを分け、隔離するビルドで再利用しない。ビルドのプロセスごとに1回、警告を標準エラー出力に表示する。`1`以外の値は、設定していないものとして扱う
- すべての科目を信頼できる手元の作業（macOSでのビルドなど）のための設定とし、CIや公開のビルドでは使わない

### 図のSVGの検査

図のスクリプトは任意のSVG（`<script>`、イベントハンドラーの属性、`<style>`、出題画面が検索する`data-*`属性など）を出力できるため、remarkプラグインが、加工してHTMLとして解析した後の構文木（ページに埋め込む内容）を検査し、誤りがあればビルドを失敗させる。変換の結果のキャッシュから読んだ場合も、毎回検査する。本文と同じく、書けるものを列挙する。

検査の前に、matplotlibが常に出力する次の要素を除く。

- `metadata`要素（中身ごと）
- 子がテキストのみで、前後の空白を除いた中身が`*{stroke-linejoin: round; stroke-linecap: butt}`の`style`要素。ページ全体に適用されるため、除いてルートの`svg`に`stroke-linejoin="round"`・`stroke-linecap="butt"`を加える

| 種類 | 要素 |
| --- | --- |
| 構造 | `svg`、`g`、`defs`、`symbol`、`use`、`title`、`desc` |
| 図形 | `path`、`rect`、`circle`、`ellipse`、`line`、`polyline`、`polygon` |
| 塗り・切り抜き | `clipPath`、`mask`、`pattern`、`linearGradient`、`radialGradient`、`stop` |
| 画像 | `image`（matplotlibの`imshow`） |

| 対象 | 属性 |
| --- | --- |
| すべての要素 | `id`、`transform`、`style`、`fill`、`fill-opacity`、`fill-rule`、`stroke`、`stroke-width`、`stroke-opacity`、`stroke-linecap`、`stroke-linejoin`、`stroke-miterlimit`、`stroke-dasharray`、`stroke-dashoffset`、`opacity`、`clip-path`、`clip-rule`、`mask`、`color`、`overflow` |
| `svg` | `xmlns`、`xmlns:xlink`、`version`、`width`、`height`、`viewBox`、`preserveAspectRatio`、`x`、`y` |
| `symbol` | `viewBox`、`preserveAspectRatio` |
| `use` | `x`、`y`、`width`、`height`、`href`、`xlink:href` |
| `path` | `d` |
| `rect` | `x`、`y`、`width`、`height`、`rx`、`ry` |
| `circle`・`ellipse` | `cx`、`cy`、`r`、`rx`、`ry` |
| `line` | `x1`、`y1`、`x2`、`y2` |
| `polyline`・`polygon` | `points` |
| `clipPath` | `clipPathUnits` |
| `mask` | `x`、`y`、`width`、`height`、`maskUnits`、`maskContentUnits` |
| `pattern` | `x`、`y`、`width`、`height`、`viewBox`、`preserveAspectRatio`、`patternUnits`、`patternContentUnits`、`patternTransform` |
| `linearGradient`・`radialGradient` | `gradientUnits`、`gradientTransform`、`spreadMethod`、`x1`、`y1`、`x2`、`y2`、`cx`、`cy`、`r`、`fx`、`fy` |
| `stop` | `offset`、`stop-color`、`stop-opacity` |
| `image` | `x`、`y`、`width`、`height`、`href`、`xlink:href`、`preserveAspectRatio` |

| 対象 | 値の条件 |
| --- | --- |
| `id` | 加工で付けた図の接頭辞で始まる。引用符のない`id`など、接頭辞が付かなかったIDがページのほかの要素と衝突しないようにする |
| `use`の`href`・`xlink:href` | `#<ID>`の形で、同じ図の中に存在するIDを指す |
| `image`の`href`・`xlink:href` | `data:image/png;base64,`または`data:image/jpeg;base64,`で始まる。外部の読み込みと、スクリプトを含められるSVGの画像を防ぐ |
| すべての属性 | `url(`（大文字・小文字を区別しない）を含む場合は、すべて`url(#<ID>)`の形で、同じ図の中に存在するIDを指す |
| すべての属性 | `\`を含まない。ブラウザーは表示の属性の値もCSSとして解析し、エスケープ（`\75 rl(`など）を解決するため |
| `style`と表示の属性（`fill`など、`style`に書けるプロパティと同じ名前の属性） | `/*`（コメント）と引用符（`"`・`'`）を含まない。関数は`url`・`var`・`rgb`・`rgba`・`hsl`・`hsla`に限る（`image-set("…")`などは`url(`を使わずに外部を読み込めるため） |
| `style` | 宣言のプロパティ（大文字・小文字を区別しない）は、すべての要素の属性のうち`id`・`transform`・`style`以外のものと、`stop-color`・`stop-opacity`・`image-rendering`（matplotlibの`imshow`の`interpolation='none'`が出力する）に限る |

- 書けないものの例：`script`、`foreignObject`、`a`、`text`（文字はパスにする）、`animate`・`set`、`filter`、`style`（上記の除去を除く）、イベントハンドラーの属性、`data-*`、`class`、`aria-hidden`・`focusable`（remarkプラグインが付ける）
- 要素名は構文木の要素名（HTMLの解析がSVGの名前に補正した`clipPath`などを含む）、属性名は構文木のプロパティ名を`property-information`で属性名に戻した名前で照合する。加工が付ける`currentColor`と`var(--bg)`は、値の条件に反しない
- 誤りは1件につき1行、`<図のソースのパス>: <理由>`の形で表示する。書けない要素は、その要素の1件のみとし、属性と子孫は検査しない。1つの属性の誤りは、名前、値の順に判定し、最初に反した条件の1件のみとする

| 誤り | メッセージ |
| --- | --- |
| ルートが`svg`でない | `The conversion result is not SVG (<要素>)` |
| 要素 | `The <要素> element is not allowed in figures` |
| 属性 | `The <属性> attribute of <要素> is not allowed in figures` |
| `id` | `The id attribute of <要素> must start with the figure prefix (<接頭辞>-)` |
| `use`の参照 | `The <属性> attribute of use must refer to an element in the figure` |
| `image`の参照 | `The <属性> attribute of image must be a PNG or JPEG data: URL` |
| `url(` | `The <属性> attribute of <要素> must not refer to anything outside the figure` |
| エスケープ・コメント | `The <属性> attribute of <要素> must not contain CSS escapes or comments` |
| 引用符 | `The <属性> attribute of <要素> must not contain quotes` |
| 関数 | `The <属性> attribute of <要素> must not use the <関数>() function` |
| `style`のプロパティ | `The <プロパティ> property in the style attribute of <要素> is not allowed in figures` |

## 問題数

レッスンの問題数は、ビルド時に本文の問題のコンポーネントを数え、レッスンのエントリのデータ（`questionCount`）として持つ。ユニット一覧の「n問」と、完了画面の問題の総数に使う。loaderが本文を構文木にし、最上位の問題のコンポーネントを数える。ページの描画を待たずに、ユニット一覧がエントリのデータだけで問題数を表示できるようにするため。

## ビルド時の検証

次のいずれかに該当する場合は、ファイルと理由を表示してビルドを失敗させる。検証は次の2段階で行う。どちらの段階も、誤りをすべて集めてから、1件につき1行の`<プロジェクトのルートからの相対パス>: <理由>`の形式でまとめて表示する。構成の段階に誤りがあれば、レッスンの段階は実行しない。開発サーバーでのファイルの変更で見つかった誤りは、その都度表示し、そのレッスンは直前の正しい内容を保持する。ページにも直前の正しい内容を描画し、誤りのある内容（式を含む）は評価しない。直前の正しい内容がない場合は、描画せずに誤りを表示する。フレームワークの更新で本文の解析や検証が変わった場合は、変更していないレッスンも読み直す。

| 段階 | 時点 | 対象 |
| --- | --- | --- |
| 構成 | integrationの`astro:config:setup` | 設定、取得元、ID、構成、前提、YAML。MDXの本文は読まない |
| レッスン | loaderで全レッスンを読み込んだ後 | frontmatter（zodスキーマ）、本文と図の参照（本文の構文木） |

存在しないファイルの誤りは、列挙した側のファイルではなく、存在しないファイル自体のパスで表示する。

誤りの理由は英語で表示する（[技術選定](tech-stack.md#決定)のメッセージの言語）。

- 前提の誤りは、前提を書いたファイル（`subject.yaml`または`curriculum.yaml`）で表示する。誤りのある前提は、循環の判定に含めない
- 前提の循環は、循環するユニットの組（強連結成分）ごとに1行で、循環の経路を「前提とする」向きの矢印（`->`）で表示する（例：`curriculum.yaml: Prerequisites form a cycle: a/u1 -> b/u1 -> a/u2 -> a/u1`）。経路は、組のうち科目の順・ユニットの順で最初のユニットから始め、組の中で最初のユニットに戻る最短の経路とする（同じ長さの経路が複数ある場合は、前提の列挙の順で先のものを選ぶ。列挙の順は、`subject.yaml`の前提、`curriculum.yaml`の前提の順で、それぞれ書いた順とする）。科目内の前提は学習順で前のユニットに限るため、循環は必ず科目をまたぐ前提を含み、`curriculum.yaml`で表示する。複数の循環は、経路の最初のユニットの順に並べる
- 本文の誤りには、MDXのファイルの行番号を付ける（例：`a/u1/l1.mdx: Choice has no Prompt (line 12)`）。ページがない誤りには付けない。MDXの構文の誤りの行番号も、ファイルの行番号とする。本文がファイルの何行目から始まるかを求められない場合は、誤った行番号を示さないよう、行番号を付けない
- 1つの誤りから、別の誤りを連鎖して表示しない。本文では次のとおりとする
  - ページは、最上位のページのコンポーネントとする。1行に書いたページは、その誤りのみを表示し、ページとして数えるが、属性と子要素は検証しない
  - 置けない場所の要素は、その誤りのみを表示し、中身（属性を含む）を検証しない。ページ・子要素として数えない
  - 本文の中のコメント以外の式は、式ごとに1件の誤りとし、中身を検証しない（式の中のHTMLの要素・コンポーネントの誤りを表示しない）。HTMLの要素の属性の誤りは属性ごとに1件とし、属性の式の中も検証しない。表にない属性の誤りは、値の誤り（式、`javascript:`のURL）より優先する（`onClick={x}`は表にない属性の1件）。属性に誤りのあるHTMLの要素も、中身は検証する
  - 本文の中の表にないHTMLの要素は、その要素の誤りのみを表示し、中身（属性を含む）を検証しない。参照形式の画像は、定義の位置に関係なく誤りとし、参照の行で表示する。定義を最上位に置いた場合は、別の誤りとして、定義の「コンポーネントの外の内容」の誤りも表示する
  - 最上位の段落は、要素・空白・コメントのみからなる場合は、要素ごとに「1行に書いたページ」または「置けない場所の要素」の誤りとする。文章を含む場合は、段落ごとに「コンポーネントの外の内容」の1件とし、段落の中のページもページとして数える
  - ページがない場合は、最後のページの誤りを表示しない
  - 子要素の順序は、`Prompt`と`Explanation`がそれぞれ1つの場合のみ判定する
  - 単一選択・複数選択の`correct`の個数は、`Option`の個数の誤りと独立に判定する。`correct`・`multiple`の属性に誤りがある場合は、正解の個数を判定しない
  - 同じ属性が重複している場合は、どちらの値も使わない
  - `initial`の値（位置の重複・欠落・範囲外、並び替えでは正解の順序と同じ）は、`initial`の属性に誤り（型の誤り・重複）がなく、項目（`Item`・`Pair`）が2つ以上の場合のみ判定する。正解の順序と同じかは、位置をすべて1回ずつ含む場合のみ判定する。誤りは`Order`・`Match`の要素の行で表示する

構成は、YAMLとファイル名だけから組み立てられるため、ファイルをまたぐ検証（構成と前提）はMDXの読み込みの前に行う。組み立てた構成は、Viteの仮想モジュールでloaderとページに渡す。`curriculum.yaml`と`subject.yaml`は、開発サーバーで変更すると再起動させる。

科目単体の検証（`curriculum.yaml`を除く条件）は、`curriculum.yaml`がなくても実行できるようにする。科目の取得元、integrationの設定、予約名に関する条件は、[配布とリポジトリの構成](distribution.md#ビルド時の検証)で定める。次の表の「列挙した科目のファイルが存在しない」は同書の「取得元に`subject.yaml`がない」を、「存在する科目のファイル」は同書の[科目のディレクトリ](distribution.md#科目のディレクトリ)を指す。「存在するレッスンのファイル」は、科目の取得元の直下のディレクトリ（[予約名](distribution.md#予約名)を除く）にあるMDXを指す。MDXを含まないディレクトリは対象外とする。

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
| 図 | ローカルの画像の参照が`./figures/<ファイル名>`の形でない、代替テキストがない、または参照形式の画像がある |
| 本文 | 表にないコンポーネント（置けない場所の要素を含む）、`import`・`export`、コンポーネントの外の内容のいずれかがある |
| 本文 | [書けるHTMLの要素と属性](#書けるhtmlの要素と属性)の表にない要素・属性、`javascript:`のURLの`href`・リンクがある |
| 本文 | ページのコンポーネントを1行に書く |
| 本文 | 本文の中にコメント以外の式がある、またはHTMLの要素の属性が式を含む |
| 本文 | ページがない、または最後のページが問題でない |
| 本文 | 子要素の種類・個数・順序、または属性が、[コンポーネント](#コンポーネント)と[コンポーネントの書き方](#コンポーネントの書き方)の定義に反する |

## 確認項目

教材の読み込みを実装するIssueで、自動テストとして実装する。テストの基盤は[テスト](testing.md)に従う。検証の条件のうち、前提（存在しないユニットを指す条件を除く）と本文の条件は[Issue #13](https://github.com/Hue-215/OSLAF/issues/13)、それ以外は[Issue #6](https://github.com/Hue-215/OSLAF/issues/6)で扱う。本文の条件のうち、`initial`の値の条件（並び替えで正解の順序と同じ、位置の重複・欠落・範囲外）は[Issue #14](https://github.com/Hue-215/OSLAF/issues/14)・[#15](https://github.com/Hue-215/OSLAF/issues/15)で扱う。

| 仕様 | 確認項目 |
| --- | --- |
| ファイル構成 | 科目・ユニット・レッスンが、`curriculum.yaml`・`subject.yaml`の列挙の順に並ぶ。ファイル名の順と異なるサンプルで確認する |
| ファイル構成 | ユニットの前提が、`subject.yaml`の科目内の前提と`curriculum.yaml`の科目をまたぐ前提を合わせたものになる |
| ビルド時の検証 | `curriculum.yaml`のない科目単体で、科目単体の検証が実行される |
| ビルド時の検証 | 開発サーバーで、レッスンを検証の誤り（本文の式、`export`、frontmatter、MDXの構文）のある内容に変更すると、ページに直前の正しい内容が描画され、誤りのある内容の式は評価されない。正しい内容に変更した後に再び誤りのある内容にすると、その正しい内容が描画される |
| コンポーネント | サンプル教材の各問題タイプのページが、定義どおりの選択肢・項目の順序と初期表示で出題画面に表示され、正解の回答で正解と判定される |
| コンポーネント | `multiple`の有無で、単一選択と複数選択が切り替わる |
| 問題数 | 説明ページと問題ページを含むレッスンで、問題数が問題ページの数になる |
| 図の配置 | 図のみの段落の図（`.tex`・`.py`の図、画像）とMermaidの図が本文の幅の中央に表示され、文字の段落は中央揃えにならない。文中の図とリンクで包んだ画像を含む段落には、`oslaf-figure-paragraph`クラスが付かない |
| Mermaidの図の見た目 | ライト・ダークのSVGが、デザイントークンの色（ノードの塗り、枠線と線、文字）とフォントの指定で描画され、Mermaidの既定のテーマの色と`arial`を含まない。フローチャートとシーケンス図で確認する |
| 画像の表示 | `examples/subject`の`/math/trig/graph/`の画像（`wave.png`）が、ダークテーマで背景色`#FAFAFA`・余白8px・角丸`--radius`の台紙付きで表示され、画像の表示の大きさ（余白を除く）が両テーマで同じ（240×80px）となる。ライトテーマでは背景が透明・余白0となる |
| 画像の表示 | ダークテーマで、Mermaidの図（`<picture>`の`<img>`）と`.tex`・`.py`の図（`.oslaf-figure`）の背景が透明・余白0のままとなる |
| 画像の表示 | ダークテーマで、本文の幅を画像と余白の和より狭くすると（テストでは本文の要素の幅を200pxにする）、画像が余白8pxを保ったまま縮小され、余白を含めて本文の幅を超えない |
| ビルド時の検証 | 正しい教材のサンプルで、ビルドが成功する |
| ビルド時の検証 | 検証の表の各条件について、該当する誤りを1つだけ含むサンプルで、ファイルと理由を表示してビルドが失敗する。本文の条件は、少なくとも次の例で確認する：単一選択で`correct`が2つ、`initial`が正解の順序と同じ、`initial`の位置の重複と欠落、`Prompt`がない、`Explanation`が2つ、項目が1つ、最後のページが説明、`lessons`が空 |
