# リポジトリの設定

GitHubのリポジトリの設定。[Issue #61](https://github.com/Hue-215/OSLAF/issues/61)で決定した。

リポジトリは公開前は非公開とし、個人のアカウントの無料プランで運用する。この条件では、Rulesets（ブランチ保護を含む）とSecret scanningを使えないため、設定を次の時期に分けて適用する。

| 時期 | 設定 |
| --- | --- |
| 公開前（非公開のまま） | [Dependabot](#dependabot)、[アクションの固定](#アクションの固定)（固定の必須化を除く） |
| 固定したワークフローを`develop`に取り込んだ後 | [アクションの固定](#アクションの固定)の必須化 |
| 公開時（[Issue #64](https://github.com/Hue-215/OSLAF/issues/64)の公開の手順） | [ブランチとタグの保護](#ブランチとタグの保護)、[Secret scanningとPush protection](#secret-scanningとpush-protection) |

公開時の設定は、#64の公開の手順に含めるよう、#64に記載する。

## ブランチの運用

作業のブランチから`develop`（既定のブランチ）へ、`develop`から`main`へ、それぞれPRで取り込む。取り込みはマージコミットで行う。メンテナーは1人とする。

## ブランチとタグの保護

Rulesetsで設定する。従来のBranch protection rulesは使わない（両方を設定すると両方が適用され、設定の所在が分かれるため）。バイパスの対象は、どのRulesetでもなしとする。管理者を常に対象とすると保護が働かないため。緊急時は、Rulesetを一時的に無効にする。

### ブランチ

`main`と`develop`を、1つのRulesetで保護する。

| 規則 | 設定 | 理由 |
| --- | --- | --- |
| PRを必須にする | 有効。承認の数は0。取り込みの方式はマージコミットのみ | メンテナーは自分のPRを承認できないため。承認なしでも、PRを経由することは強制される |
| ステータスチェックを必須にする | CIの`test`と`docker`（[CI](testing.md#ci)）。ブランチを最新にすることは求めない | CIが失敗したPRを取り込まないため。最新にすることを求めると、PRのたびに追従が必要になるため |
| 強制pushを禁止する | 有効 | 公開した履歴を書き換えないため |
| 削除を禁止する | 有効 | 誤操作でブランチを消さないため |
| 直線の履歴を必須にする | 無効 | マージコミットで取り込むため |

### タグ

配布に使うタグ（`v*`、[構成](distribution.md#構成)）を、1つのRulesetで保護する。タグの作成は許可し、更新（別のコミットへの付け替え）と削除を禁止する。利用者が取得するタグの内容が変わらないようにするため。

公開に切り替えてからRulesetを作成するまでの間は、保護がない。公開の手順では、公開への切り替えの直後に作成する。

## Secret scanningとPush protection

公開への切り替えの直後に、リポジトリの設定の「Advanced Security」で、Secret scanningとリポジトリ単位のPush protectionを有効にする。有効にした後、既存のコミットから検出されたアラートを確認し、検出された秘密情報は失効させる。

- デプロイの雛形（[自動デプロイ](distribution.md#自動デプロイ)）がCloudflareのAPIトークンを扱い、利用者が雛形を複製して使うため、トークンを含むpushをpushの時点で拒否する
- リポジトリ単位のPush protectionが、個人のアカウントの公開リポジトリで無料で使えることは、GitHubの文書で確認できなかった。設定の画面で確認し、使えない場合はユーザー単位のPush protection（アカウントの既定で有効）のみとする
- 公開すると過去のすべてのコミットが見えるため、公開前に履歴の秘密情報を確認する。この確認は[Issue #63](https://github.com/Hue-215/OSLAF/issues/63)で行う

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
    directories: [/, /examples/cloudflare]
    schedule:
      interval: weekly
    cooldown:
      default-days: 7
    groups:
      actions:
        patterns: ["*"]
```

- npmは、ルートの`package-lock.json`のみを対象とする。`examples/`はロックファイルがなく、フレームワークを`file:`で参照するため対象外とする
- npmは、minorとpatchを1つのPRにまとめ、majorは依存ごとのPRとする。版を固定した`better-auth`（[テスト](testing.md)がCookieの内部の形式に依存する）と`@biomejs/biome`は、まとめから除き、依存ごとのPRで変更点を確認してから取り込む
- GitHub Actionsは、すべての更新を1つのPRにまとめる。雛形のワークフローは利用者が複製して使うため、`/examples/cloudflare`も対象とする
- 待機（`cooldown`）は、公開直後に乗っ取られた版を取り込まないためである。ビルドで動く依存は信頼できるものに限る（[自動デプロイ](distribution.md#自動デプロイ)）。待機はバージョンの更新にのみ適用され、セキュリティの更新は待機しない。待機は全体の日数（`default-days`）のみを指定する
- PRの宛先は既定のブランチ（`develop`）とし、`target-branch`を指定しない
- コンテナのイメージ（ワークフローの`container`、Dockerfileの`FROM`）は、Dependabotと固定の対象外とする

### 導入後の確認

GitHubの文書には、GitHub Actionsの対象に`/`を指定する場合のみ記載がある。導入後、最初のGitHub Actionsの更新で、次を確認する。

- `/examples/cloudflare/.github/workflows/`のアクションも更新され、`/`の更新と1つのPRにまとまる
- SHAとともに、版のコメントが更新される

雛形が更新されない場合は、`/examples/cloudflare`を対象から外す。以降、Dependabotの更新のPRで[アクションの固定](#アクションの固定)の確認項目（同じアクションは同じ版）が失敗した場合は、同じPRで雛形を手動で同じ版に統一してから取り込む。

## アクションの固定

このリポジトリのワークフロー（`.github/workflows/`）と雛形のワークフロー（`examples/cloudflare/.github/workflows/`）では、アクションと再利用ワークフローをコミットのSHAで指定する。タグは、所有者や乗っ取った者が別のコミットに付け替えられるため。

```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

- 形式は`<所有者>/<リポジトリ>[/<パス>]@<40桁のSHA> # v<版>`とする。SHAはタグが指すコミットのSHAとし（注釈付きのタグでは、タグのオブジェクトではない）、版はそのリリースのタグと一致させる
- ローカルのアクション（`./`）とDockerのイメージ（`docker://`）は使わない。使う場合は、この節を改める
- 版は、固定の作業時点で、リリースから7日以上経過した最新の版とする（Dependabotの待機と合わせる）
- すべてのワークフローで、同じアクション（同じリポジトリのアクションは、パスが違っても同じとする）は同じSHAと版に統一する。このため、`ci.yml`の`actions/checkout`と`actions/setup-node`は、`v4`から雛形と同じメジャーバージョンに上げる
- 固定したワークフローを`develop`に取り込んだ後、リポジトリの設定の「Actions」で「Require actions to be pinned to a full-length commit SHA」を有効にする。以降、タグで指定したアクションは実行時に失敗する。取り込む前に作ったブランチは、`develop`を取り込んでからCIを実行する。この設定は、このリポジトリで実行するワークフローのみが対象で、雛形には及ばないため、雛形は確認項目で検査する

## 確認項目

設定ファイルとワークフローの確認項目は、単体テスト（`tests/unit/repository.test.ts`）で確認する。

| 仕様 | 確認項目 |
| --- | --- |
| アクションの固定 | 検査の対象のワークフローに、`.github/workflows/ci.yml`と`examples/cloudflare/.github/workflows/deploy.yml`が含まれる |
| アクションの固定 | 各ワークフローで、YAMLとして読んだステップとジョブの`uses`がすべて`<所有者>/<リポジトリ>[/<パス>]@<40桁の16進数>`の形で、行のテキストに`uses: <値> # v<版>`の形で書かれ、両者の件数と値が一致する |
| アクションの固定 | すべてのワークフローで、同じアクション（同じリポジトリのアクションは、パスが違っても同じとする）が同じSHAと版である |
| Dependabot | `.github/dependabot.yml`の内容が、[Dependabot](#dependabot)のYAMLと一致する |

次は、外部への通信やGitHubの画面での設定を伴うため、自動テストの対象外とし、手動で確認する。

| 仕様 | 確認項目 | 時期 |
| --- | --- | --- |
| アクションの固定 | 各SHAが、コメントの版のタグが指すコミットのSHA（`gh api repos/<所有者>/<リポジトリ>/commits/<タグ> --jq .sha`）と一致し、その版がリリースから7日以上経過している | 固定の作業時 |
| アクションの固定 | 固定の必須化を有効にした後、`develop`のCIが成功する | 必須化の時 |
| Dependabot | アラートとセキュリティの更新が有効である | 公開前 |
| Dependabot | [導入後の確認](#導入後の確認)の各項目 | 最初の更新の時 |
| ブランチとタグの保護 | Rulesetが表のとおりで、`develop`への直接のpushと、CIが失敗したPRの取り込みが拒否される | 公開時 |
| Secret scanningとPush protection | 両方が有効で、検出されたアラートを確認した | 公開時 |
