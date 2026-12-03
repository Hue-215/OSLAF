# リポジトリの設定

GitHubのリポジトリの設定。[Issue #61](https://github.com/Hue-215/OSLAF/issues/61)で決定した。

リポジトリは公開前は非公開とし、個人のアカウントの無料プランで運用する。この条件では、Rulesets（ブランチ保護を含む）とSecret scanningを使えないため、設定を次の時期に分けて適用する。

| 時期 | 設定 |
| --- | --- |
| 公開前（非公開のまま） | [Dependabot](#dependabot)、[アクションの固定](#アクションの固定)（固定の必須化を除く） |
| 固定したワークフローを`develop`に取り込んだ後 | [アクションの固定](#アクションの固定)の必須化 |
| 公開時（[Issue #64](https://github.com/Hue-215/OSLAF/issues/64)の公開の手順） | [ブランチとタグの保護](#ブランチとタグの保護)、[Secret scanningとPush protection](#secret-scanningとpush-protection)、[脆弱性の報告](#脆弱性の報告) |

## ブランチの運用

作業のブランチから`develop`（既定のブランチ）へ、`develop`から`main`へ、それぞれPRで取り込む。取り込みはマージコミットで行う。メンテナーは1人とする。

## ブランチとタグの保護

Rulesetsで設定する。従来のBranch protection rulesは使わない（両方を設定すると両方が適用され、設定の所在が分かれるため）。バイパスの対象は、どのRulesetでもなしとする。管理者をバイパスの対象に含めると、保護が機能しないため。緊急時は、Rulesetを一時的に無効にする。

### ブランチ

`main`と`develop`を、1つのRulesetで保護する。

| 規則 | 設定 | 理由 |
| --- | --- | --- |
| PRを必須にする | 有効。承認の数は0。取り込みの方式はマージコミットのみ | メンテナーは自分のPRを承認できないため。承認なしでも、PRを経由することは強制される |
| ステータスチェックを必須にする | CIの`test`（[CI](testing.md#ci)）。ブランチを最新にすることは求めない | CIが失敗したPRを取り込まないため。最新にすることを求めると、PRのたびに追従が必要になるため |
| 強制pushを禁止する | 有効 | 公開した履歴を改変しないため |
| 削除を禁止する | 有効 | 誤操作でブランチを削除しないため |
| 直線の履歴を必須にする | 無効 | マージコミットで取り込むため |

### タグ

配布に使うタグ（`v*`、[構成](distribution.md#構成)）を、1つのRulesetで保護する。タグの作成は許可し、更新（別のコミットへの付け替え）と削除を禁止する。利用者が取得するタグの内容が変わらないようにするため。

公開に切り替えてからRulesetを作成するまでの間は、保護がない。公開の手順では、公開への切り替えの直後に作成する。

## Secret scanningとPush protection

公開への切り替えの直後に、リポジトリの設定の「Advanced Security」で、Secret scanningとリポジトリ単位のPush protectionを有効にする。有効にした後、既存のコミットから検出されたアラートを確認し、検出された秘密情報は失効させる。

- デプロイの雛形（[自動デプロイ](distribution.md#自動デプロイ)）がCloudflareのAPIトークンを扱い、利用者が雛形を複製して使うため、トークンを含むpushを、その時点で拒否する
- リポジトリ単位のPush protectionが、個人のアカウントの公開リポジトリで無料で使えることは、GitHubの文書で確認できなかった。設定の画面で確認し、使えない場合はユーザー単位のPush protection（アカウントの既定で有効）のみとする
- 公開すると過去のすべてのコミットが公開されるため、公開前に履歴の秘密情報を確認する。この確認は[Issue #63](https://github.com/Hue-215/OSLAF/issues/63)で行う

## 脆弱性の報告

公開への切り替えの直後に、リポジトリの設定の「Advanced Security」で、Private vulnerability reportingを有効にする。報告の方法は`SECURITY.md`に記載する（[Issue #62](https://github.com/Hue-215/OSLAF/issues/62)で決定した）。

- 報告者がGitHubの非公開の画面（「Security」→「Report a vulnerability」）で報告し、修正と公表（Security Advisory）までをGitHub上で行うため
- 非公開のリポジトリでは使えないため、公開時に有効にする

## Dependabot

リポジトリの設定で、Dependabotのアラートとセキュリティの更新を有効にする。バージョンの更新は、`.github/dependabot.yml`で次のとおり設定する。`updates`は、npmとGitHub Actionsの2件とする。

```yaml
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
    cooldown:
      default-days: 7
    groups:
      npm-minor-patch:
        update-types: [minor, patch]
        exclude-patterns: [better-auth, "@biomejs/biome"]
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
    cooldown:
      default-days: 7
    groups:
      actions:
        patterns: ["*"]
```

- npmは、ルートの`package-lock.json`のみを対象とする。`examples/`は、ロックファイルを管理せず（`.gitignore`で除外）、フレームワークを`file:`で参照するため対象外とする
- npmは、minorとpatchを1つのPRにまとめ、majorは依存ごとのPRとする。版を固定した`better-auth`（[ログインの再現](testing.md#ログインの再現)がCookieの内部の形式に依存する）と`@biomejs/biome`は、グループから除外し、依存ごとのPRで変更点を確認してから取り込む
- GitHub Actionsは、すべての更新を1つのPRにまとめる。対象はルートのワークフローのみとし、雛形のワークフローは[雛形のアクションの更新](#雛形のアクションの更新)に従って手動で更新する
- 待機（`cooldown`）は、公開直後に乗っ取られた版を取り込まないためである。ビルドで動く依存は信頼できるものに限る（[自動デプロイ](distribution.md#自動デプロイ)）。待機はバージョンの更新にのみ適用され、セキュリティの更新は待機しない。待機は全体の日数（`default-days`）のみを指定する
- PRの宛先は既定のブランチ（`develop`）とし、`target-branch`を指定しない

### 間接依存の版の指定

上位のパッケージが指定する版の範囲により、Dependabotがセキュリティ更新のPRを作成できない間接依存は、`package.json`の`overrides`で版を指定する。

| 依存 | 指定 | 理由 |
| --- | --- | --- |
| `katex` | `^0.19.1` | remark-mathの依存（micromark-extension-math）が`^0.16`を要求し、脆弱性（プロトタイプ汚染、0.18.2で修正。Dependabotのアラート#1）のある0.16系が入るため（Issue #71）。数式の変換はTypstで行い、KaTeXは使わない（[Issue #77](https://github.com/Hue-215/OSLAF/issues/77)）。直接依存ではないため、版を直接指定する |

- `overrides`は、このリポジトリでの開発とテストにのみ適用され、フレームワークを依存に加えた利用者のプロジェクトと`examples/*`には適用されない。これらには0.16系が残るため、必要に応じて各プロジェクトの`overrides`で指定する
- 上位のパッケージが修正済みの版を要求するようになった時点で、指定を削除する

### 雛形のアクションの更新

雛形のワークフロー（`examples/*/.github/workflows/`）は、Dependabotの対象外とする。`/examples/cloudflare`を対象に加えて実行した際（2026-12-02）、ログに`/examples/cloudflare`の処理が出力されたが、確認されたアクションはルートと共通のものに限られ、雛形のみで使うアクションは確認されなかったため、Dependabotは`/`以外のディレクトリの`.github/workflows/`を読まないと判断した。

- 雛形のみで使うアクション（現在は`actions/upload-artifact`と`actions/download-artifact`）は、新しい版を毎月手動で確認し、[アクションの固定](#アクションの固定)に従って更新する
- Dependabotの更新のPRで、[アクションの固定](#アクションの固定)の確認項目（同じアクションは同じ版）が失敗した場合は、同じPRで雛形を手動で同じ版に統一してから取り込む

## アクションの固定

このリポジトリのワークフロー（`.github/workflows/`）と雛形のワークフロー（`examples/*/.github/workflows/`）では、アクションと再利用ワークフローをコミットのSHAで指定する。タグは、所有者や攻撃者が別のコミットに付け替えられるため。

```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

- 形式は`uses: <所有者>/<リポジトリ>[/<パス>]@<40桁のSHA> # v<メジャー>.<マイナー>.<パッチ>`の1行とし、値を引用符で囲まない。SHAはタグが指すコミットのSHAとし（注釈付きのタグでは、タグのオブジェクトではない）、版はそのリリースのタグと一致させる。メジャーのみのタグ（`v7`など）は、付け替えられるため版に使わない
- ローカルのアクション（`./`）とDockerのイメージ（`docker://`）は使わない。使う場合は、この節を改訂する
- 版は、固定の作業時点で、リリースから7日以上経過した最新の版とする（Dependabotの待機と一致させる）
- すべてのワークフローで、同じアクション（同じリポジトリのアクションは、パスが違っても同じとし、名前の大文字と小文字を区別しない）は同じSHAと版に統一する
- 固定したワークフローを`develop`に取り込んだ後、リポジトリの設定の「Actions」で「Require actions to be pinned to a full-length commit SHA」を有効にする。以降、タグで指定したアクションは実行時に失敗する。必須化の時点で、固定する前の`develop`から作ったブランチは、`develop`を取り込んでからCIを実行する。この設定は、このリポジトリで実行するワークフローのみが対象で、雛形には及ばないため、雛形は確認項目で検査する

## 確認項目

設定ファイルとワークフローの確認項目は、単体テスト（`tests/unit/repository.test.ts`）で確認する。

| 仕様 | 確認項目 |
| --- | --- |
| アクションの固定 | 検査の対象のワークフローが、`.github/workflows/`と、`examples/`の下の`.github/workflows/`を持つすべてのディレクトリのファイルで、`.github/workflows/ci.yml`と`examples/cloudflare/.github/workflows/deploy.yml`を含む |
| アクションの固定 | 各ワークフローで、YAMLとして読んだステップとジョブの`uses`がすべて`<所有者>/<リポジトリ>[/<パス>]@<40桁の16進数>`の形で、行のテキストに`uses: <値> # v<メジャー>.<マイナー>.<パッチ>`の形で書かれ、両者の件数と値が一致する |
| アクションの固定 | すべてのワークフローで、同じアクション（同じリポジトリのアクションは、パスが違っても同じとし、所有者とリポジトリの名前の大文字と小文字を区別しない）が同じSHAと版である |
| Dependabot | `.github/dependabot.yml`の内容が、本書の[Dependabot](#dependabot)のYAMLのブロックと一致する（テストは本書からYAMLを読む） |

次は、外部への通信やGitHubの画面での設定を伴うため、自動テストの対象外とし、手動で確認する。

| 仕様 | 確認項目 | 時期 |
| --- | --- | --- |
| アクションの固定 | 各SHAが、コメントの版のタグが指すコミットのSHA（`gh api repos/<所有者>/<リポジトリ>/commits/<タグ> --jq .sha`）と一致し、その版がリリースから7日以上経過している | 固定の作業時 |
| アクションの固定 | 固定の必須化を有効にした後、`develop`のCIが成功する | 必須化の時 |
| Dependabot | アラートとセキュリティの更新が有効である | 公開前 |
| Dependabot | リポジトリの「Insights」→「Dependency graph」→「Dependabot」で、npmとGitHub Actionsの両方にエラーがない | `.github/dependabot.yml`の変更の後 |
| Dependabot | 最初のGitHub Actionsの更新のPRで、SHAとともに版のコメントが更新される | 最初の更新の時 |
| 雛形のアクションの更新 | 雛形のみで使うアクションが、[アクションの固定](#アクションの固定)の条件を満たす最新の版である | 毎月 |
| ブランチとタグの保護 | Rulesetが表のとおりで、`develop`への直接のpushと、CIが失敗したPRの取り込みが拒否される | 公開時 |
| Secret scanningとPush protection | 両方が有効で、検出されたアラートを確認した | 公開時 |
| 脆弱性の報告 | Private vulnerability reportingが有効で、メンテナー以外のアカウントで「Security」に「Report a vulnerability」が表示される | 公開時 |
