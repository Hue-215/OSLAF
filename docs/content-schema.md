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
  <Option correct>$P L$</Option>
  <Option>$(P L)/2$</Option>
  <Option>$P/L$</Option>
  <Option>$(P L^2)/2$</Option>
  <Explanation>$M(0) = -P L$となり、大きさは$P L$です。</Explanation>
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

コンポーネントの中身はMarkdownとして扱い、[数式](#数式)と[図](#図)を含められる。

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
- Markdownの記法とフレームワークの変換が生成する要素は、本文の検証の後に生成されるため、表の対象にならない。GFMのタスクリストの`<input>`、脚注の`section`と`id`、画像の`img`、図の変換の`span`・`svg`（[図の変換](#図の変換)）、数式の変換の`math`の要素（[数式の変換](#数式の変換)）など

## 数式

本文の数式は`$`の記法で書き、中身はTypstの数式の記法とする（[Issue #77](https://github.com/Hue-215/OSLAF/issues/77)で決定）。LaTeXの記法は使えない。図の中の数式と記法を1つにするため。

````mdx
片持ちはりの固定端では、$M = -P L$となります。

$$
M(x) = -P(L - x)
$$
````

- インラインの数式は`$...$`、ディスプレイ数式は`$$`を前後の独立した行に置いて書く（同じ行で閉じるとインラインの数式になるため）
- 本文からの切り出しはremark-mathで行う。remark-mathは中身を解釈しないため、中身の記法には影響しない
- 2文字以上の英字の並びは、変数の積ではなく、名前（`alpha`、`sin`など）として解釈する。積は`P L`のように空白で区切る。数式の中の文字列（単位、日本語など）は`"長さ"`のように引用符で囲む

LaTeXの記法との主な対応は次のとおり。

| LaTeX | Typst |
| --- | --- |
| `\frac{a}{b}` | `a/b`、`frac(a, b)` |
| `\sqrt{x}`、`\sqrt[3]{x}` | `sqrt(x)`、`root(3, x)` |
| `x_{i}^{2}` | `x_i^2` |
| `\alpha`、`\Delta` | `alpha`、`Delta` |
| `\int_0^1 f(x)\,dx` | `integral_0^1 f(x) dif x` |
| `\sum_{i=1}^{n}` | `sum_(i=1)^n` |
| `\vec{v}`、`\hat{x}` | `arrow(v)`、`hat(x)` |
| `\mathrm{kg}` | `upright("kg")`（引用符の文字列も立体になる） |
| `\begin{aligned} a &= b \\ c &= d \end{aligned}` | `a &= b \ c &= d`（改行は`\`） |
| `\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}` | `mat(1, 2; 3, 4)` |

### 数式の変換

rehypeプラグインが、数式ごとに、TypstのHTMLの出力でMathMLの`math`要素に変換して置き換える。ディスプレイ数式は`display="block"`とする。変換の共通の処理（子プロセス、制限、キャッシュ、失敗）は[Typstの変換](#typstの変換)に従う。

- MathMLは文字として表示されるため、文字の選択と、構造に沿った読み上げができる
- 組版はブラウザーのMathMLの処理（MathML Core）が行う。フォントは、フレームワークが配信するSTIX Two Math（[フォント](#フォント)）を`math`要素に指定する。閲覧環境のフォントによって見た目が変わらないようにするため
- 文字の色はテキストの色に従う。Typstの`text`の`fill`などの色は出力されない
- 揃え（`&`）を含む数式と`cases`は、Typstが`mtable`に`class`（`aligned`、`multiline-equation`、`cases`）を付けて出力する。揃えはフレームワークのCSSで表示する
- HTMLの出力が数式の外側に加える`div`・`p`は除き、`math`要素のみを使う

### 数式のMathMLの検査

数式の中には、`#html.elem("script")`や`#link("javascript:...")`のように、任意のHTMLの要素を書ける。rehypeプラグインが、変換の結果を書けるものの列挙で検査し、誤りがあればビルドを失敗させる。キャッシュから読んだ場合も、毎回検査する。

| 種類 | 要素 |
| --- | --- |
| 構造 | `math`、`mrow`、`mspace`、`mtable`、`mtr`、`mtd` |
| 文字 | `mi`、`mn`、`mo`、`mtext` |
| 配置 | `mfrac`、`msqrt`、`mroot`、`msub`、`msup`、`msubsup`、`munder`、`mover`、`munderover`、`mmultiscripts`、`mprescripts` |

| 対象 | 属性と値 |
| --- | --- |
| `math` | `display`（`block`） |
| `mi` | `mathvariant`（`normal`）、`style`（`math-shift: normal`） |
| `mo` | `form`（`prefix`・`infix`・`postfix`）、`stretchy`（`true`・`false`）、`lspace`・`rspace`（`<数>em`） |
| `mspace` | `width`（`<数>em`） |
| `mfrac` | `linethickness`（`0`） |
| `mover` | `accent`（`true`・`false`） |
| `munder` | `accentunder`（`true`・`false`） |
| `mtable` | `class`（`aligned`・`multiline-equation`・`cases`を空白で区切った並び） |

- 要素の子は、表の要素とテキストのみとする
- 表は、Typst 0.15.1の出力（分数、根号、添字、総和・積分、極限、行列・ベクトル、`cases`、揃え、アクセント、上下の括弧、書体、文字列）から作った。Typstの更新で出力が変わった場合は、表を改訂する
- 誤りは`<MDXのパス>: The <要素> element is not allowed in math (math at line <行>)`、`<MDXのパス>: The <属性> attribute of <要素> is not allowed in math (math at line <行>)`の形で表示する。行は数式の開始の行とする
- 数式の外に内容がある場合（`# 教材の構成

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
  <Option correct>$P L$</Option>
  <Option>$(P L)/2$</Option>
  <Option>$P/L$</Option>
  <Option>$(P L^2)/2$</Option>
  <Explanation>$M(0) = -P L$となり、大きさは$P L$です。</Explanation>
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

コンポーネントの中身はMarkdownとして扱い、[数式](#数式)と[図](#図)を含められる。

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
- Markdownの記法とフレームワークの変換が生成する要素は、本文の検証の後に生成されるため、表の対象にならない。GFMのタスクリストの`<input>`、脚注の`section`と`id`、画像の`img`、図の変換の`span`・`svg`（[図の変換](#図の変換)）、数式の変換の`math`の要素（[数式の変換](#数式の変換)）など

## 数式

本文の数式は`$`の記法で書き、中身はTypstの数式の記法とする（[Issue #77](https://github.com/Hue-215/OSLAF/issues/77)で決定）。LaTeXの記法は使えない。図の中の数式と記法を1つにするため。

````mdx
片持ちはりの固定端では、$M = -P L$となります。

$$
M(x) = -P(L - x)
$$
````

- インラインの数式は`$...$`、ディスプレイ数式は`$$`を前後の独立した行に置いて書く（同じ行で閉じるとインラインの数式になるため）
- 本文からの切り出しはremark-mathで行う。remark-mathは中身を解釈しないため、中身の記法には影響しない
- 2文字以上の英字の並びは、変数の積ではなく、名前（`alpha`、`sin`など）として解釈する。積は`P L`のように空白で区切る。数式の中の文字列（単位、日本語など）は`"長さ"`のように引用符で囲む

LaTeXの記法との主な対応は次のとおり。

| LaTeX | Typst |
| --- | --- |
| `\frac{a}{b}` | `a/b`、`frac(a, b)` |
| `\sqrt{x}`、`\sqrt[3]{x}` | `sqrt(x)`、`root(3, x)` |
| `x_{i}^{2}` | `x_i^2` |
| `\alpha`、`\Delta` | `alpha`、`Delta` |
| `\int_0^1 f(x)\,dx` | `integral_0^1 f(x) dif x` |
| `\sum_{i=1}^{n}` | `sum_(i=1)^n` |
| `\vec{v}`、`\hat{x}` | `arrow(v)`、`hat(x)` |
| `\mathrm{kg}` | `upright("kg")`（引用符の文字列も立体になる） |
| `\begin{aligned} a &= b \\ c &= d \end{aligned}` | `a &= b \ c &= d`（改行は`\`） |
| `\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}` | `mat(1, 2; 3, 4)` |

### 数式の変換

rehypeプラグインが、数式ごとに、TypstのHTMLの出力でMathMLの`math`要素に変換して置き換える。ディスプレイ数式は`display="block"`とする。変換の共通の処理（子プロセス、制限、キャッシュ、失敗）は[Typstの変換](#typstの変換)に従う。

- MathMLは文字として表示されるため、文字の選択と、構造に沿った読み上げができる
- 組版はブラウザーのMathMLの処理（MathML Core）が行う。フォントは、フレームワークが配信するSTIX Two Math（[フォント](#フォント)）を`math`要素に指定する。閲覧環境のフォントによって見た目が変わらないようにするため
- 文字の色はテキストの色に従う。Typstの`text`の`fill`などの色は出力されない
- 揃え（`&`）を含む数式と`cases`は、Typstが`mtable`に`class`（`aligned`、`multiline-equation`、`cases`）を付けて出力する。揃えはフレームワークのCSSで表示する
- HTMLの出力が数式の外側に加える`div`・`p`は除き、`math`要素のみを使う

### 数式のMathMLの検査

数式の中には、`#html.elem("script")`や`#link("javascript:...")`のように、任意のHTMLの要素を書ける。rehypeプラグインが、変換の結果を書けるものの列挙で検査し、誤りがあればビルドを失敗させる。キャッシュから読んだ場合も、毎回検査する。

| 種類 | 要素 |
| --- | --- |
| 構造 | `math`、`mrow`、`mspace`、`mtable`、`mtr`、`mtd` |
| 文字 | `mi`、`mn`、`mo`、`mtext` |
| 配置 | `mfrac`、`msqrt`、`mroot`、`msub`、`msup`、`msubsup`、`munder`、`mover`、`munderover`、`mmultiscripts`、`mprescripts` |

| 対象 | 属性と値 |
| --- | --- |
| `math` | `display`（`block`） |
| `mi` | `mathvariant`（`normal`）、`style`（`math-shift: normal`） |
| `mo` | `form`（`prefix`・`infix`・`postfix`）、`stretchy`（`true`・`false`）、`lspace`・`rspace`（`<数>em`） |
| `mspace` | `width`（`<数>em`） |
| `mfrac` | `linethickness`（`0`） |
| `mover` | `accent`（`true`・`false`） |
| `munder` | `accentunder`（`true`・`false`） |
| `mtable` | `class`（`aligned`・`multiline-equation`・`cases`を空白で区切った並び） |

- 要素の子は、表の要素とテキストのみとする
- 表は、Typst 0.15.1の出力（分数、根号、添字、総和・積分、極限、行列・ベクトル、`cases`、揃え、アクセント、上下の括弧、書体、文字列）から作った。Typstの更新で出力が変わった場合は、表を改訂する
で数式を閉じて、続けて本文を書いた場合など）は、`The math must consist of a single equation`とする

## 図

図のソースと画像は、レッスンと同じユニットのディレクトリの`figures/`に置き、MDXから画像の記法で参照する。

```
<ユニットID>/figures/<名前>.typ   Typstの図
<ユニットID>/figures/<名前>.png   画像（拡張子が.typ以外はAstroの標準の処理）
```

```mdx
<Explain title="片持ちはり">
![片持ちはりと集中荷重](./figures/cantilever.typ)
</Explain>
```

- 画像は、インライン形式（`![代替テキスト](URL)`）で書く。参照形式の画像（`![図][f]`、`![f][]`、`![f]`と、定義`[f]: <URL>`の組）と`<img>`要素は、外部の画像を含めて書けない。参照形式の画像は、図の参照の検証と変換を経ずにAstroが定義を解決してビルドに取り込むため。`<img>`要素は[書けるHTMLの要素](#書けるhtmlの要素と属性)に含まれない。外部の画像もインライン形式で書けるため、書き方を1つに限り、検証と変換の対象をインライン形式のみとする
- 定義のない参照形式の画像は、Markdownの仕様どおり文字列として表示し、誤りにしない。リンクの参照形式（`[リンク][f]`）とその定義は、本文の中に書ける。最上位の定義は、コンポーネントの外の内容とする
- ローカルの画像（`http:`・`https:`・`data:`以外）の参照は`./figures/<ファイル名>`の形に限る。科目のパッケージの`files`（[科目のリポジトリ](distribution.md#科目のリポジトリ)）に含まれる場所に限定し、科目の外のファイルを変換しないため
- ローカルの画像の代替テキストは必須とし、生成した図の`aria-label`にする
- 図のソースは1ファイルで完結させる。変換は空の一時ディレクトリをワークスペースとして行うため、ほかのファイル（画像、データ、共通のスタイル）を読めない

### 図の種類

図は、Typstの本体の機能と、フレームワークが同梱するパッケージ（[同梱するTypstのパッケージ](#同梱するtypstのパッケージ)）で描く。

| 図 | パッケージ | 例 |
| --- | --- | --- |
| 模式図 | CeTZ | 荷重・支持の図、断面図、工具形状、単位円、力の図 |
| 関数やデータのグラフ | lilaq | 関数のグラフ、せん断力図・曲げモーメント図、応力ひずみ線図、P-V線図 |
| ノードと矢印の図 | fletcher | フローチャート、サイクル図 |

- パッケージは`#import "@preview/<名前>:<版>"`で読み込む。版は同梱の版と一致させる
- fletcherのノードの位置は、格子の座標（`(0, 0)`、`(1, 0)`など）で指定する。配置は自動では決まらない
- シーケンス図などのほかの種類の図は、必要になった時点でパッケージの追加を検討する

```typst
#import "@preview/cetz:0.5.3"
#cetz.canvas({
  import cetz.draw: *
  circle((0, 0), radius: 1)
  line((0, 0), (calc.cos(30deg), calc.sin(30deg)), mark: (end: ">"))
  content((0, -1.3), [単位円])
})
```

### 図の変換

remarkプラグインが`.typ`の画像を、`<span class="oslaf-figure" role="img" aria-label="<代替テキスト>">`と、ビルド時に生成したインラインのSVGに置き換える。段落の中に置けるよう、インライン要素とする。変換の共通の処理（子プロセス、制限、キャッシュ、失敗）は[Typstの変換](#typstの変換)に従う。

図のソースの前にフレームワークの前文を加えてコンパイルし、`plainSvg()`でSVGにする。前文は、図のデザインを統一するため、すべての図で同じものを使う。lilaqを使わない図でも、前文でlilaqを読み込む（変換の時間への影響は計測で見られなかった）。

| 前文の設定 | 値 |
| --- | --- |
| ページ | 幅と高さは内容に合わせる（`auto`）。余白は2pt、背景は透明 |
| 文字 | Noto Sans JP、12pt（SVGの座標で16px。本文の`1rem`と同じ） |
| 数式 | STIX Two Math |
| lilaqのグリッド線 | 不透明度30%の黒（`black.transparentize(70%)`）。加工で前景色に置き換わり、テーマに追従する。lilaqの既定の`#cccccc`は、ダークテーマで明るすぎてデータの線と競合するため。不透明度は、両テーマで比較し、ダークテーマで見え、ライトテーマで濃すぎない値とした |

- 出力が複数のページになる場合は、変換の失敗とする
- `svg()`は使わない。`foreignObject`・`style`・`data-*`を出力し、[図のSVGの検査](#図のsvgの検査)に反するため
- 文字はグリフのパスとなる

生成したSVGは、両テーマと同じページの複数の図に対応するため、次のとおり加工する。

- 要素のIDと参照に、図ごとの接頭辞を付ける。`url(#…)`は、大文字・小文字を区別せずに対象とする
- 黒（`#000`、`#000000`、`black`）を`currentColor`に置き換え、ルートの`fill`を`currentColor`にする
- 白（`#fff`、`#ffffff`、`white`）を背景色（`var(--bg)`）に置き換える
- 透明度付きの黒と白（`#000000XX`、`#ffffffXX`など8桁・4桁の16進）は、色を上と同じく置き換え、透明度を`fill-opacity`・`stroke-opacity`（`stop-color`は`stop-opacity`）に移す。要素に既に透明度がある場合は掛け合わせる。Typstは`black.transparentize(85%)`などを、透明度付きの16進で出力するため
- ルートの`xmlns:h5`属性を除く（Typstが常に出力し、使われない）

それ以外の色（lilaqの既定の系列の色など）は、両テーマで同じ色になる。教材の作成者が、両テーマの背景で読める色を選ぶ。

開発サーバーで図のソースだけを変更した場合は、MDXを保存し直すまで反映しない。

### 図の配置

図のみの段落は、ブロックの数式と同様に、中央揃えで表示する（[Issue #50](https://github.com/Hue-215/OSLAF/issues/50)）。

- 図のみの段落は、空白を除くと図（`.typ`の図、画像）だけからなる段落とする。図は複数でもよい。リンクで包んだ画像を含む段落は対象外
- CSSでは段落の中のテキストの有無を判定できないため、rehypeプラグイン（`src/internal/figures/rehype-figure-paragraphs.ts`）が図のみの段落に`oslaf-figure-paragraph`クラスを付ける
- 文中に置いた図は、インラインのまま表示する
- 組み合わせの正解の注記で図を代替テキストに置き換えた段落は、中央揃えにしない

### 画像の表示

`.typ`以外の画像（PNG・JPEG・外部の画像など）は、Astroの標準の処理で`<img>`として出力し、色を加工しない。透明な背景に暗い色で描いた画像もダークテーマで読めるよう、ダークテーマでのみ、明るい背景の台紙を付けて表示する（[Issue #54](https://github.com/Hue-215/OSLAF/issues/54)で決定）。ライトテーマでは付けない。

| 項目 | 値 |
| --- | --- |
| 背景色 | `#FAFAFA`（ライトテーマの`--bg`と同じ値。変数ではなく値で指定する） |
| 余白 | 8px（画像の外側に加える。本文の幅が足りる場合、画像の表示の大きさは変えない） |
| 角丸 | `--radius` |

- 対象は、本文（説明、問題文、選択肢、並び替え・組み合わせの項目、解説、組み合わせのフィードバックで複製する相手の項目）の`<img>`。`.typ`の図（インラインのSVG）はテーマに追従するため、対象外とする。本文に`<img>`要素は直接書けないため（[図](#図)）、対象の`<img>`は、`.typ`以外のMarkdownの画像のみとなる
- 不透明な画像（写真など）にも付く
- 背景色は、ダークテーマでは`--bg`が`#000000`となるため、変数を使わず値で指定する。ライトテーマの`--bg`を変更しても追従しない
- 余白を含めて、本文の幅を超えない。本文の幅が足りない場合は、余白を保ったまま画像を縮小する

### 図のSVGの検査

図のソースは信頼せず、Typstの出力の形もTypstとtypst.tsの更新で変わり得るため（`svg()`は`foreignObject`・`style`・`data-*`を出力する）、remarkプラグインが、加工してHTMLとして解析した後の構文木（ページに埋め込む内容）を検査し、誤りがあればビルドを失敗させる。変換の結果のキャッシュから読んだ場合も、毎回検査する。本文と同じく、書けるものを列挙する。

| 種類 | 要素 |
| --- | --- |
| 構造 | `svg`、`g`、`defs`、`symbol`、`use`、`title`、`desc` |
| 図形 | `path`、`rect`、`circle`、`ellipse`、`line`、`polyline`、`polygon` |
| 塗り・切り抜き | `clipPath`、`mask`、`pattern`、`linearGradient`、`radialGradient`、`stop` |
| 画像 | `image`（Typstの`image`） |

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
| `style` | 宣言のプロパティ（大文字・小文字を区別しない）は、すべての要素の属性のうち`id`・`transform`・`style`以外のものと、`stop-color`・`stop-opacity`・`image-rendering`（画像の拡大の方式）に限る |

- 書けないものの例：`script`、`foreignObject`、`a`、`text`（文字はパスにする）、`animate`・`set`、`filter`、`style`、イベントハンドラーの属性、`data-*`、`class`、`aria-hidden`・`focusable`（remarkプラグインが付ける）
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

## Typstの変換

数式と図の変換に共通の処理。

### コンパイラー

Typstのコンパイラーは、typst.ts（`@myriaddreamin/typst-ts-node-compiler`）を使う。npmのパッケージにOSごとのビルド済みのバイナリが含まれ、`npm ci`のみで導入できるため。公式のCLIはnpmで配布されていない。

- コンパイラーは、ビルドのプロセスから`child_process.fork`で起動した子プロセスで動かす。コンパイラーはネイティブのモジュールで、同じプロセスの中では、実行中のコンパイルを止められないため
- 子プロセスの数は`availableParallelism()`までとし、1つの子プロセスは変換を1つずつ行う。子プロセスはビルドの間保持し、フォントとパッケージの読み込みを使い回す。待機中の子プロセスは、ビルドのプロセスの終了を妨げない
- 子プロセスは、型の除去を経ずにNode.jsで実行できるよう、JavaScript（`src/internal/typst/worker.mjs`）で書く。Node.jsは`node_modules`の中の`.ts`の型を除去しないため
- 版は固定する。MathMLの出力に必要なTypst 0.15を含む版が、2026年12月の時点でRC版（`0.8.0-rc4`）のみのため。安定版が出た時点で上げる

### 変換の制限

科目は他のリポジトリから取り込むため（[科目の取得元](distribution.md#科目の取得元)）、数式と図のソースを信頼しない。Typstは、外部のコマンドの実行、ファイルの書き込み、ワークスペースの外のファイルの読み取りの機能を持たず、プラグインもWebAssemblyの中で実行する。そのため、TikZ・matplotlibのようなOSの機能による隔離（Landlock・seccomp）は行わず、次の制限を加える。

| 対象 | 制限 |
| --- | --- |
| ファイル | ワークスペースのルートを、ビルドのプロセスごとに作る空の一時ディレクトリとする。ソースは、ワークスペースのファイル（`main.typ`）としてコンパイラーの中に登録し、ディスクには書かない。Typstは書き込みの機能を持たないため、ワークスペースは空のまま保たれる |
| パッケージ | 同梱のパッケージを、Typstがパッケージを読むディレクトリに見せる。Linuxでは`XDG_DATA_HOME`を`src/internal`（`typst/packages/`を含む）、`XDG_CACHE_HOME`を空の一時ディレクトリとする。macOSでは`HOME`を一時ディレクトリとし、その`Library/Application Support/typst/packages`を同梱のパッケージへのシンボリックリンクとする。`HTTPS_PROXY`・`HTTP_PROXY`（小文字も）を接続できないアドレス（`http://127.0.0.1:9`）とし、同梱していないパッケージの取得を失敗させる |
| フォント | 同梱のフォント（[フォント](#フォント)）をメモリから渡す。Linuxでは、`FONTCONFIG_FILE`を空のディレクトリのみを指す設定とし、システムのフォントを検索させない。ビルドの環境によって図の見た目が変わらないようにするため |
| 環境変数 | 子プロセスには、ビルドのプロセスの環境変数のうち`PATH`のみを引き継ぎ、上記の変数と`HOME`（一時ディレクトリ）を加える |
| 時間 | 1つの変換が60秒以内に終わらない場合は、子プロセスを停止して失敗とする。停止した子プロセスには次の変換を割り当てず、必要に応じて新しい子プロセスを起動する |

- 対応するOSはLinuxとmacOSとする。Windowsでは、Typstがパッケージを読むディレクトリ（OSの既知のフォルダー）を環境変数で変えられず、同梱のパッケージを読ませられないため、変換を失敗させ、WSLを案内する（`Converting math and figures is not supported on Windows, ...`）
- macOSでは、システムのフォントの検索を止められない。教材ではフォントを指定しない
- メモリの使用量は制限しない。ネイティブのモジュールの使用量は、Node.jsの設定で制限できないため。使い過ぎた場合は、子プロセスが異常終了し、変換の失敗となる
- Landlockとseccompによる隔離（[Issue #39](https://github.com/Hue-215/OSLAF/issues/39)で決定）と、隔離を無効にする`OSLAF_UNSAFE_FIGURES`は廃止した。ビルドにLinux 6.2以降は不要となる

### 同梱するTypstのパッケージ

図のパッケージは、フレームワークに同梱する（`src/internal/typst/packages/preview/<名前>/<版>/`）。ビルドにネットワークへの接続を要さず、パッケージの版とライセンスをフレームワークが管理するため。教材の作成者が使えるパッケージは、同梱のものに限る。

| パッケージ | 用途 | ライセンス |
| --- | --- | --- |
| CeTZ | 模式図。fletcherの依存 | LGPL-3.0-or-later |
| lilaq | グラフ | MIT |
| fletcher | ノードと矢印の図 | MIT |
| elembic、zero、tiptoe、oxifmt | lilaq・fletcherの依存 | MIT OR Apache-2.0、MIT、MIT、MIT OR Apache-2.0 |

- 版は、同梱する時点の最新とする（2026年12月の時点で、CeTZ 0.5.3、lilaq 0.6.0、fletcher 0.6.0、elembic 1.1.1、zero 0.6.1、tiptoe 0.4.0、oxifmt 1.0.0）。フレームワークの更新で上げる。上げると、版を書いた教材の図は書き換えが必要になる
- 同梱していないパッケージ・版を読み込んだ場合は、`Package @preview/<名前>:<版> is not bundled with OSLAF`と、同梱の版の一覧を表示して失敗とする
- CeTZは、プラグイン（`cetz-core/cetz_core.wasm`）を含む。プラグインはTypstがWebAssemblyの中で実行する
- パッケージは、Typst Universeから取得したものを改変せずに置く。各パッケージのライセンスの文書は、パッケージのディレクトリに含まれる
- ライセンスの扱いは[技術選定](tech-stack.md#決定)に従う

### フォント

| 用途 | フォント | 形式と配置 |
| --- | --- | --- |
| 図の文字 | Noto Sans JP | 可変フォントのTTF（`NotoSansJP-Variable.ttf`）。Google Fontsの配布物（`google/fonts`の`ofl/notosansjp`）。1つのファイルですべての太さを扱う（Typst 0.15は可変フォントに対応する） |
| 図の数式 | STIX Two Math | OTF（`STIXTwoMath-Regular.otf`）。STIX Fontsの配布物（`stipub/stixfonts`のv2.13 b171） |
| 本文の数式 | STIX Two Math | WOFF2（`STIXTwoMath-Regular.woff2`）。図と同じ配布物。フレームワークのCSSの`@font-face`で読み込む |

- フォントは、フレームワークに同梱する（`src/internal/typst/fonts/`）。ライセンスの文書（`*-OFL.txt`）も置く
- TypstはWOFF2を読めないため、図にはOTFを同梱する。本文と図で、同じ版のフォントを使う
- `@fontsource/stix-two-math`は使わない。CSSの`unicode-range`がラテン文字の範囲のみで、積分記号などの数式の記号に適用されないため。また、図と同じ配布物から取れば、npmの依存を増やさずに済む
- いずれもSIL OFL 1.1。図の文字はグリフのパスとして生成物に含まれる

### キャッシュ

変換の結果は`node_modules/.cache/oslaf/typst/`に保存し、次の値のハッシュが同じなら再利用する。

- 変換の種類（図、インラインの数式、ディスプレイ数式）とソース
- フレームワークの変換処理のファイル（前文、SVG・MathMLの加工と検査を含む）の内容
- typst.tsの版
- 同梱のパッケージとフォントの内容

### 失敗

変換に失敗した場合は、MDXのパスと、図のソースのパスまたは数式の行、Typstのエラーメッセージ（位置を含む）を表示してビルドを失敗させる。図の誤りは`<図のソースのパス>: <メッセージ> (line <行>, column <列>)`（行と列は前文を除いた図のソースのもの）、数式の誤りは`<MDXのパス>: <メッセージ> (math at line <行>)`（行は数式の開始の行）の形とする。1つのMDXの誤りは、まとめて表示する。次の場合も失敗とする。

- 時間の上限を超えた、または子プロセスが異常終了した
- 存在しないフォントを指定した（Typstの警告`unknown font family`）。ビルドの環境によって見た目が変わらないようにするため
- 変換の結果が、[図のSVGの検査](#図のsvgの検査)または[数式のMathMLの検査](#数式のmathmlの検査)に反する

ほかのTypstの警告は、MDXのパスを付けて表示し、ビルドは続ける。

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
| 図の配置 | 図のみの段落の図（`.typ`の図、画像）が本文の幅の中央に表示され、文字の段落は中央揃えにならない。文中の図とリンクで包んだ画像を含む段落には、`oslaf-figure-paragraph`クラスが付かない |
| 数式 | インラインの数式とディスプレイ数式が、Typstの記法からMathMLの`math`要素（ディスプレイ数式は`display="block"`）に変換され、`math`要素のフォントがSTIX Two Mathとなる。外部への通信を遮断しても、フォントが読み込まれる |
| 数式 | 揃え（`&`）を含むディスプレイ数式で、揃えの位置が行の間で揃う |
| 数式のMathMLの検査 | 数式の中の`#html.elem("script")`と`#link("javascript:...")`が、MDXのパスと行を付けた誤りでビルドを失敗させる。表の要素・属性のみの数式は成功する |
| 図の変換 | CeTZ・lilaq・fletcherの図が、インラインのSVGとして表示され、黒と透明度付きの黒がテーマの前景色に追従する |
| 変換の制限 | 同梱していないパッケージ・版の読み込み、`read()`によるワークスペースの外のファイルの読み取り、存在しないフォントの指定、60秒を超える変換（無限ループ）が、それぞれ誤りでビルドを失敗させる。無限ループの後も、ほかの図の変換が続く |
| 変換の制限 | Linuxで、システムにのみあるフォントを指定した図が、存在しないフォントの誤りで失敗する |
| 画像の表示 | `examples/subject`の`/math/trig/graph/`の画像（`wave.png`）が、ダークテーマで背景色`#FAFAFA`・余白8px・角丸`--radius`の台紙付きで表示され、画像の表示の大きさ（余白を除く）が両テーマで同じ（240×80px）となる。ライトテーマでは背景が透明・余白0となる |
| 画像の表示 | ダークテーマで、`.typ`の図（`.oslaf-figure`）の背景が透明・余白0のままとなる |
| 画像の表示 | ダークテーマで、本文の幅を画像と余白の和より狭くすると（テストでは本文の要素の幅を200pxにする）、画像が余白8pxを保ったまま縮小され、余白を含めて本文の幅を超えない |
| ビルド時の検証 | 正しい教材のサンプルで、ビルドが成功する |
| ビルド時の検証 | 検証の表の各条件について、該当する誤りを1つだけ含むサンプルで、ファイルと理由を表示してビルドが失敗する。本文の条件は、少なくとも次の例で確認する：単一選択で`correct`が2つ、`initial`が正解の順序と同じ、`initial`の位置の重複と欠落、`Prompt`がない、`Explanation`が2つ、項目が1つ、最後のページが説明、`lessons`が空 |
