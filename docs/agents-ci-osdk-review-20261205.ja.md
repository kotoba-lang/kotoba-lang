# kotoba-lang の CI と AGENTS.md 規則の OSDK レビュー（2026-12-05、KOTOBA-1019）

Jun（owner）の依頼「古い CI やルール AGENTS.md を osdk で見直して」（KOTOBA-1013 の session から）に応える文書。
規則と CI job を ontology（object・link・action）として並べ、それぞれを今のコードと CI 履歴に照らした。

この文書は報告で、規則は一つも変えていない。認可、同意、credential、security、破壊的操作、deploy、
他人の repository、CI/JVM 方針、architecture 契約にかかわる変更は、下の「owner が決める項目」にまとめた。

## 0. 前提と測定の範囲

- 対象: `kotoba-lang/kotoba-lang` の `AGENTS.md`（origin/main `60e5310`、179 行）と
  `.github/workflows/native-site-linux.yml`。KOTOBA-1017 で追加中の `native-oracle-twins.yml` は対象外。
- 規則の出どころ: workspace の `github/AGENTS.md`、global の `~/.claude/CLAUDE.md`、
  `com-junkawasaki/root/AGENTS.md`（origin/main `18eaa82`）、
  `com-junkawasaki/west-manifest/docs/process-cycle/rules.json`（origin/HEAD）。
- CI 履歴: `gh run list --workflow native-site-linux.yml --limit 60`（2026-12-05 取得）。
  2026-11-05 から 2026-12-05 までの 55 run と、各 run の job と step。失敗 job の
  `--log-failed` から `FAIL_*` code を拾った。stage ごとの時間は artifact `native-site-linux-full` の
  `timing.json` と `builder-timing.json` から読んだ。成功 4 run（47468140114、47461865638、46992539981、
  46622819426）と失敗 2 run（47461674074、46991557934）。それより古い artifact は保持期限（7 日）切れで、`unknown`。
- 数値の取得コマンドは KOTOBA-1019 の comment に記録した。

## 1. OSDK の当てはめ方と、`pr-governance-osdk` skill がどこまで使えるか

KOTOBA-1012 と KOTOBA-1016 の研究（`docs/ontology-placement-kotoba-mithril-inc-20261205.ja.md`、
`docs/ontology-semantic-kinetic-dynamic-research-20261205.ja.md`）は、OSDK の object・link・action を、
Inc/RIPO の関係 base の上にかぶせる一つの view として扱う。この文書も同じ枠で書く。
規則と CI job の関係（supersedes、depends-on、enforced-by）が base の関係にあたり、下の表はその view になる。

使う型（skill と interceptor の既存の schema に合わせ、新しい型は作らない）:

| OSDK 型 | ここでの意味 | 既存の対応物 |
|---|---|---|
| Object `PolicyRule` | AGENTS.md・CLAUDE.md・rules.json の規則 1 項 | `workspaces/shared/osdk-command-interceptor/ontology.mts` の `PolicyRule`（`ruleId`、`category`、`enforcementMode` は audit・advise・enforce、`defaultVerdict`） |
| Object `CiJob` | workflow の job と matrix 要素 | なし（この文書の表で代用） |
| Object `OwnerDecision` | 日付つきの owner 決定と Linear key | `PrDecisionGate`（`decidedBy` は owner*、`decisionNote`）に近い |
| Link `supersedes` / `dependsOn` / `enforcedBy` | 規則どうし、規則と CI の関係 | skill の LinkType の考え方 |
| Action `enforce` | hook、CI job、code gate、文章のみ | interceptor の `InterceptionDecision` |

`pr-governance-osdk` skill の適用範囲:

- **使える部分**: 判断の権限の分類。`PrDecisionGate` の authority（`owner-required` と
  `agent-remediable-after-ci`）を、この文書の提案の振り分けにそのまま使った（§4）。
  `ScopeExclusionPolicy` は、workspace AGENTS.md の「他人のリポジトリ」規則（`github/AGENTS.md:222`）を
  code で強制する実装として、表の enforcement 欄に載せた。
- **使わない部分**: skill の ledger（`spec-issue-ontology/data/spec-issue-ontology.json`）と、
  `cli.mts` の `upsert-pr` / `record-review` / `decide`。これらは PR の triage と merge の記録用で、
  規則の棚卸しを入れる ObjectType はない。この review の object を ledger に書き込むと schema を
  広げることになり、この task の範囲を超える。ledger と lease gate には触っていない。

## 2. 棚卸し（inventory）

### 2.1 kotoba-lang/kotoba-lang の AGENTS.md

`enforcement` は実際に確かめた手段。「文章のみ」は、CI、hook、code gate のどれも見つからなかったもの。

| id | 出典 | 決定 / key / 日付 | 守るもの | enforcement | link |
|---|---|---|---|---|---|
| R-intro | `AGENTS.md:3-18` | Embench 観測 2026-10-15 | 性能の主張を誇張しない | 文章のみ | — |
| R-registry | `AGENTS.md:20-27` | ADR-kotoba-extension-registry-reference | 拡張の checksum 検証 | 文章のみ（repo 内に検査なし） | — |
| R-q9-whole | `AGENTS.md:31-40` | 2026-10-22 ADR-kotoba-amu-selfhost-only | 部分移植を進捗と呼ばない | `lang/q9-migration.edn`（機械可読の正本。CI では読んでいない） | supersedes: 旧 Q9 contract |
| R-q9-source | `AGENTS.md:41-52` | JUN-579、2026-10-29 / 2026-11-06 | `.kotoba` が正本、`.cljc` は `oracle/` のみ | `lang/surface-equivalence-corpus.edn`（corpus はある。CI では未実行） | supersedes: 2026-10-22 の「CLJK は残さない」 |
| R-q9-closure | `AGENTS.md:53-58` | 2026-10-22 | build/test closure が NBB・KBB・JVM・Node・C に依存しない | 文章のみ | dependsOn: root CDCI |
| R-q9-fallback | `AGENTS.md:59-65` | 2026-10-22 | 黙った fallback をしない。CDCI は Amu selfhost と Kotoba native の gate のみ | 文章のみ（この repo に required check はない。§3.3） | — |
| R-otehon | `AGENTS.md:66-70` | AWAI-160、2026-11-07 | Otehon を native 経路に入れない | 文章のみ | dependsOn: network-awai-apex ADR 0026 D18 |
| R-targets | `AGENTS.md:71-75` | JUN-949、2026-11-07 | 生成 target の tier は必須 gate に入れない | 文章のみ | — |
| R-pure | `AGENTS.md:76-80` | JUN-950、2026-11-07（延期） | pure `.kotoba` への移行 | 延期中 | — |
| R-oracle-local | `AGENTS.md:83-104` | JUN-579 / JUN-588、2026-10-29、11-06、11-07 | oracle は手元で一回限り、証跡つき | 文章のみ | **superseded in part by** R-oracle-ci、R-hosted |
| R-oracle-cljc | `AGENTS.md:105-108` | 2026-11-07 | `.cljc` 対応の処理系はすべて oracle | 文章のみ | — |
| R-oracle-ci | `AGENTS.md:109-115` | 2026-11-07、JUN-290 撤回 2026-11-17 | oracle job を CI に置ける（必須にはしない） | 現状 workflow なし（KOTOBA-1017 で追加中） | supersedes: R-oracle-local の「never in CI」 |
| R-hosted | `AGENTS.md:116-122` | JUN-974、2026-11-19 | hosted tooling は native の検査を置き換えない | 文章のみ | canonical: root `AGENTS.md:107-119` |
| R-stage | `AGENTS.md:123-125` | — | `oracle-stage-cljc.py` は手元用 | 文章のみ | — |
| R-oracle-adr | `AGENTS.md:126-139` | JUN-579、JUN-967〜973 | cljk は標準 cljc に従う | 文章のみ | — |
| R-shared | `AGENTS.md:141-145` | — | 古い receipt を現在の資格の証拠にしない | 文章のみ | — |
| R-site-cljk | `AGENTS.md:147-157` | KOTOBA-160、2026-11-05 | CLJK の site build を比較用に残す | `package.json:13` `site:build:cljk` が残っている | — |
| R-site-native | `AGENTS.md:159-168` | KOTOBA-160、2026-11-05 | 既定 build は macOS ARM64 native。Linux CI は未資格 | `site/native/BUILD.md`、`publish_site.py:44`（main の hosting config と一致を確認） | — |
| R-site-linux | `AGENTS.md:170-179` | KOTOBA-160、2026-11-05 | Linux workflow は診断のみ。Python は bytes の stage と観測のみ | `native-site-linux.yml`（必須 check ではない） | — |

### 2.2 CI job

| id | 定義 | 起動条件 | 必須か | 30 日の結果（job 単位） | 実行時間（中央値 / 最大） |
|---|---|---|---|---|---|
| CI-release | `native-site-linux.yml:26-72`、`profile: release-source` | PR の `site/**`、`lang/**`、`docs/learn/amu/**` などと手動 | 否 | 成功 48、失敗 2、cancel 1 | 成功 0.6 分 / 1.2 分 |
| CI-current | 同 `:26-129`、`profile: current-source` | 同上 | 否 | 成功 21、失敗 27、cancel 3 | 成功 14.9 分 / 71.2 分、失敗 23.4 分 / 83.0 分 |

`main` の branch protection は `required_status_checks.contexts: []`、`enforcement_level: off`、
ruleset はない（2026-12-05 の `gh api` で確認）。PR #918 は CI-current が失敗したまま
2026-12-05T02:31:50Z に merge された。

### 2.3 共有の規則（kotoba-lang から参照しているもの）

| id | 出典 | 決定 | enforcement |
|---|---|---|---|
| S-cdci | root `AGENTS.md:91-105` | JUN-290 撤回 2026-11-17、JUN-974 2026-11-19 | amu では ruleset `JUN-759`（root `:101`）。kotoba-lang にはない |
| S-lang-table | root `AGENTS.md:107-119` | JUN-974 | 文章のみ |
| S-delivery | `~/.claude/CLAUDE.md:20-22` | global | 文章のみ |
| S-linear | `github/AGENTS.md:22-66` | 2026-11-14 ほか | `agent-session` hook（token の記録のみ） |
| S-other-repos | `github/AGENTS.md:222-236` | 2026-11-06 | skill の `ScopeExclusionPolicy`（`runtime.mts`）。PR 操作の時だけ |
| S-process | `github/AGENTS.md:257-272`、`rules.json` | JUN-1309 | 週次の process cycle（agent が回す） |
| H-gftd-mithril | interceptor `rules.mts`、`rule:forbid-gftd-mithril` | — | PreToolUse hook。path の部分一致で拒否 |
| H-force-push | interceptor `rules.mts`、`rule:forbid-git-force-main` | — | PreToolUse hook。`--force`、`--force-with-lease`、`-f`、`origin main` への push を拒否 |
| H-private-tmp | interceptor `rules.mts`、`rule:forbid-private-tmp` | — | PreToolUse hook |

## 3. 所見（findings）

### 3.1 古い、上書きされた、新しい owner 決定と矛盾する規則

**F1. 「CI では決して動かさない」が、同じ節の後の決定と食い違う。**
`AGENTS.md:92-96` は oracle が「never appears in CI … The CDCI ban on JVM/nbb is unchanged」と言う。
同じ節の `AGENTS.md:109-115` は、2026-11-07 に oracle job の CI を認め、JUN-290 の禁止は
2026-11-17 に撤回されたと書く。`:103-104` も「never in CI」を繰り返す。読む順で結論が逆になる。
後の項が「relaxes the wording above」と断っているので意味は決まるが、上の 3 か所は今の状態を表していない。
root の規則（`AGENTS.md:103`「JVM と nbb の CDCI 禁止は撤回」）とも食い違う。

**F2. root の「C・Python・Fennel の CI oracle は不可」と、kotoba-lang の書き方の差。**
root の表（`AGENTS.md:115`）では、C・Python・Fennel の CI での oracle 使用は「不可（手元のみ）」、
hosted tooling としては「可」。kotoba-lang の `AGENTS.md:100-104` は、この 3 言語を nbb・JVM と同じ
oracle の一覧に入れ、「never in CI」と書く。`:109-112` の CI 例外は「JVM, nbb, Babashka and every other
`.cljc` language」だけで、C と Python は含まない。結論は root と同じだが、言語と場面の組み合わせを
読み取るには 3 か所を突き合わせる必要がある。root が正本だと宣言している（`AGENTS.md:116-117`）ので、
kotoba-lang 側は表への参照だけにできる。

**F3. 「Linux CI の代替はまだない」（`AGENTS.md:163-166`）が、コードより古い。**
CI-current は今、Linux 上で全 site を生成し、`qualify_cloudflare_build.py` で 20 分（1200 秒）の
Cloudflare 予算に対して資格を判定している（`native-site-linux.yml:73-120`、
`qualify_cloudflare_build.py:23-30`、`:215` `PASS_CLOUDFLARE_20M_QUALIFICATION`）。
`site/native/BUILD.md:193-201` もこの予算を書いている。規則の「automated cloud rebuilding … remain unqualified」は
今も正しい（自動 deploy はない）。ただ、`AGENTS.md:170-179` の「bounded native diagnostic … Python only stages bytes」は、
§3.2 F6 のとおり、今の job の中身より狭い。

**F4. process cycle の一覧が `rules.json` と一致しない。**
`github/AGENTS.md:261-267` は 6 規則を並べる。`rules.json` には 7 つ目の
`bot-evidence-outside-worktree`（trial、2026-11-23、AWAI-3858）がある。`:268` が言うとおり `rules.json` が正。
差分として報告する。

### 3.2 コードと一致しない規則（Code first。両側の file:line）

**F5. `.clj` と `.cljs` が `oracle/` の外にある。**
規則（`AGENTS.md:41-44`）: `.clj`、`.cljc`、`.cljs` は `ORACLE.edn` のある project-root の `oracle/` の下だけ。
コード（origin/main `60e5310`）: `oracle/` も `ORACLE.edn` もなく、次の 6 file がある。

- `docs/evidence/disk-format-research-20261201/run_e1_awai.clj`
- `docs/evidence/raw-ipld-metadata-20261201/raw.clj`
- `docs/evidence/raw-ipld-metadata-20261201/virtual_read.clj`
- `docs/evidence/small-file-filesystem-20261201/awai_otehon.clj`
- `docs/evidence/small-file-filesystem-20261201/wnfs_small.cljs`
- `docs/evidence/target-portable-core-20261107/pure-form-schema-check.cljs`

どれも測定の証跡（evidence）で、source ではない。規則が evidence を例外にするのか、file を移すのかは
決まっていない。検査はないので、追加は止まらない。`.cljk` は 182 file（依頼文の 184 は別の revision の数と思われる。`unknown`）。

**F6. Python の役割が「bytes の stage と観測のみ」より広い。**
規則（`AGENTS.md:174-175`）: 「Python only stages bytes and observes the native processes」。
コード: `site/native/` には Python script が 175 本あり、`build_site.py:13-72` は native の出力
fragment を組み立てて `candidate/` に書く。`check_docs.py`、`verify_site.py`、
`compare_native_candidate.py`、`qualify_linux.py`、`qualify_cloudflare_build.py` は合否を決める
（`native-site-linux.yml:87-114`）。2026-11-19 の JUN-974（`AGENTS.md:116-122`）で、Python の hosted tooling は
check・gate 補助・診断を含めて認められた。ただし条件は「native の検査を置き換えない、gate の判定は native の tool が作る」。
今の qualify script は Python が判定しているので、この条件を満たしているかは、この review では判断できない
（`unknown`。native 側に同じ判定があるかの確認が要る）。

**F7. `package.json` の test 経路が KBB に依存している。**
規則（`AGENTS.md:56-58`）: build・test・parity・soak の closure は NBB・KBB などに依存しない。
コード: `package.json:7-10` の `test:captp-cljs`、`test:ocapn-endo`、`test:ocapn-endo-live`、`test:nbb` は `kbb` を呼ぶ。
CI からは呼ばれていない（workflow は `native-site-linux.yml` だけ）。これらが「test closure」なのか、
残った oracle 経路なのかは文書にない。

### 3.3 遅い、不安定、または規則が言うものを強制していない CI

**F8. CI-current の失敗の大半は時間予算で、機能の失敗ではない。**
30 日の失敗 job 30 件（CI-current 27、CI-release 2、matrix 導入前 1）を `FAIL_*` code で分けた（`--log-failed` の grep）。

| 原因 | 件数 | 例 |
|---|---|---|
| `FAIL_STAGE_BUDGET_EXCEEDED locale_generation` | 11 | PR #918（run 47461674074）1016.4 秒 > 900 秒 |
| `FAIL_CLOUDFLARE_20M_TIMEOUT_EXCEEDED` | 4 | run 46639137210 1415.7 秒 > 1200 秒 |
| `FAIL_NATIVE_HOST_BYTE_PARITY` | 5 | run 46636612539 232 file 中 2 件の差 |
| `FAIL_LINUX_NATIVE_PREFLIGHT_OBSERVATION` | 4（job 単位） | 2026-11-05 の立ち上げ時 |
| code なし（取得できず。refusal の一覧だけのもの 1 件を含む） | 6 | `unknown` |

時間予算の失敗は 15 件で、全失敗 30 件の 50%。code の取れた 24 件に限ると 63%。

**F9. 遅さは処理量の増加ではなく、runner の速さの差に見える。**
artifact の stage 時間（秒）:

| run | 結果 | closure_compilation | locale_generation | docs_generation |
|---|---|---|---|---|
| 46622819426 | 成功 | 62 | 600 | 16 |
| 46992539981 | 成功 | 63 | 606 | 17 |
| 47461865638 | 成功 | 63 | 608 | 17 |
| 47468140114 | 成功 | 84 | 864 | 24 |
| 46991557934 | 失敗 | 104 | 1017 | 27 |
| 47461674074 | 失敗 | 103 | 1016 | 27 |

失敗の run では、すべての stage が成功の run の約 1.6〜1.7 倍かかっている（compile 103/63、locale 1016/606、
docs 27/17）。同じ日の同じ内容に近い run（47461674074 と 47461865638）でも差が出た。cgroup の上限（CPU 400%、
memory 8 GiB）は両方で同じで、memory の peak も 1.51 GB で同じ（`environment.json`）。CPU の型番は
記録していないので、runner の機種の差だという推定は確かめていない（`unknown`）。locale_generation の
時間は 600 秒前後と 1016 秒前後の 2 つにはっきり分かれる。JUN-1443 の stopgap（PR #890、600→900 秒、
2026-11-27）は速い runner には十分だが、遅い runner の 1016 秒には届かない。

**F10. CI は何も止めていない。**
`main` に required check はなく（§2.2）、CI-current が赤でも merge できる。現に PR #918 は赤のまま merge された。
30 日の完了 job で CI-current の 53%（27/51）が赤なので、赤は普通の状態になり、本当の退行
（F8 の `FAIL_NATIVE_HOST_BYTE_PARITY` など）が時間予算の赤に埋もれる。規則（`AGENTS.md:170-179`）は
これを「診断」と呼び、強制を主張していないので、規則違反ではない。ただ、root の
「8 問」（`AGENTS.md:122`、緑を信じる前）の観点では、赤が意味を持たない状態になっている。

**F11. 起動条件が広く、site に関係しない変更でも重い job が走る。**
`paths` に `lang/**` と `docs/learn/amu/**` がある（`native-site-linux.yml:10-12`）。PR #918
（RIPO relations。変更 4 file のうち site の入力にあたるのは `lang/` の 1 file）でも full build が走った（job 時間 `unknown`、失敗は locale_generation 1016 秒）。`lang/**` のどの file が site の出力を変えるかは調べていない（`unknown`）。CI-current の
`concurrency.cancel-in-progress: false`（`:21-23`）なので、同じ branch に続けて push すると古い run も最後まで走る。
cancel 4 件は手動と思われる（`unknown`）。

### 3.4 文章だけで強制のない規則

§2.1 の 19 行のうち「文章のみ」は 12 件。強制が実際にあるのは、
`publish_site.py:44`（hosting config が main と一致するか）、`site:build:cljk` の存在、
CI-current の時間と parity の判定（ただし必須ではない）だけ。特に次の 3 件は、機械で検査できる形をしている。

- R-q9-source（`.clj*` は `oracle/` だけ）: `git ls-files` で検査できる。F5 の 6 file が見つかる。
- R-q9-closure（closure に KBB などを入れない）: `package.json` の script を検査できる。F7 が見つかる。
- R-q9-source の等価性 corpus（`lang/surface-equivalence-corpus.edn`）: corpus はあるが、どの CI でも走っていない。

### 3.5 この session で起きた hook の問題

- **H-gftd-mithril の誤検知**: path に `mithril` を含むだけで commit が拒否された。PR #9（JUN-1531）で直った
  （別 session、done）。部分一致の規則は、ScopeExclusionPolicy（owner の allowlist で判定）と目的が同じなので、
  hook 側も repository の owner で判定すれば誤検知はなくなる。
- **H-force-push**: `--force-with-lease` と自分の task branch への `-f` も拒否する。global の skill（「Never force-push」）と
  一致しているので、規則どおりの動き。rebase 後の branch の更新は、新しい branch か merge commit で行う、
  と書いておけば、毎回同じ場所で止まらずに済む。
- **`gh` の Keychain prompt**: 規則の問題ではなく環境の問題。`gh` を `</dev/null` と `timeout` つきで呼べば、
  prompt で止まらず失敗として返る（この review では全 `gh` 呼び出しをそうした）。
- **H-private-tmp と Claude Code の scratchpad**: Claude Code の scratchpad は `/private/tmp/claude-501/…` にある。
  `rule:forbid-private-tmp` は `/private/tmp` と `mkdir` などの組み合わせを拒否する。この review の
  `mkdir -p <scratchpad>/art` は止まらなかったので、今の mode は audit か advise と思われる（`unknown`）。
  enforce にすると、Claude Code が指示する scratchpad と衝突する。

## 4. 提案

`PrDecisionGate` の authority で振り分けた。`agent-remediable` は agent が KOTOBA-1019 の後続で進めてよいもの、
`owner-required` は Jun が決めるもの。

### 4.1 agent-remediable（文書と測定）

| # | 提案 | 根拠 | 期待する効果の測り方 |
|---|---|---|---|
| P1 | `AGENTS.md:92-96`、`:103-104` の「never in CI」「ban unchanged」を、今の状態（手元は自由、CI は oracle job か hosted tooling だけ、C・Python・Fennel は oracle job 不可）に書き直し、詳細は root の表に任せる。意味は変えない | F1、F2 | 同じ節の中で後の項に上書きされた記述（`:92-96`、`:103-104` の 2 か所）が 0 になる |
| P2 | `AGENTS.md:163-166` と `:170-179` を、CI-current が今していること（Linux で全 site を生成し、20 分予算で資格判定。deploy はしない）に合わせる | F3、F6 | workflow の各 step（`native-site-linux.yml:37-120`）が規則のどの文に対応するか、表で全部たどれる |
| P3 | `github/AGENTS.md:261-267` の一覧に `bot-evidence-outside-worktree` を足す（`rules.json` が正。次の process cycle の PR で一緒に入れる） | F4 | `rules.json` と一覧の差：1 → 0 |
| P4 | CI の environment 記録（`native-site-linux.yml:37-50`）に CPU 型番（`/proc/cpuinfo` の `model name`）と runner image の version を足す。F9 の推定を確かめるため | F9 | 遅い run と CPU 型番の対応が説明できるか。今は `unknown` |
| P5 | `.clj*` の配置（R-q9-source）と `package.json` の hosted 依存（R-q9-closure）を、native の検査として追加する（Kotoba / Amu native の tool で書く。hosted script で判定しない） | F5、F7、§3.4 | 検出件数：今は F5 の 6 件と F7 の 4 件 |

### 4.2 owner-required（Jun が決める）

| # | 決めること | 選択肢と、それぞれの影響 | 根拠 |
|---|---|---|---|
| D1 | locale_generation の予算（JUN-1443） | (a) 予算を 1100 秒に上げる：遅い runner でも通るが、1200 秒の総予算に余裕がなくなる（compile 103 + docs 27 + 他で超える。run 46639137210 は 1415.7 秒）。(b) runner の型を固定するか大きくする：費用は `unknown`。(c) locale の cache か並列度（今は `--jobs 4`）を上げる：JUN-1443 が挙げた本当の修正 | F8、F9 |
| D2 | CI-current を必須 check にするか | 今は赤の半分（30 件中 15 件）が時間予算で、必須にすると merge が runner の当たり外れで止まる。D1 の後に、時間予算の判定を別 job（非必須）に分け、機能の判定（parity、refusal）だけを必須にする選択肢がある。root `AGENTS.md:101` は、kotoba-lang の CDCI は実行証拠が揃うまで停止のままとしている | F10 |
| D3 | `docs/evidence/` の `.clj`、`.cljs` | (a) evidence を R-q9-source の例外として文書にする。(b) `oracle/` と `ORACLE.edn` を作って移す。(c) 拡張子を変えて保存する。どれも architecture 方針の解釈で、agent は決めない | F5 |
| D4 | `package.json` の `kbb` を使う test script | 残す（oracle と明記）、`oracle/` 側に移す、消す。消すことは破壊的操作なので owner が決める | F7 |
| D5 | qualify 判定を Python がしていることが、JUN-974 の「native の検査を置き換えない」に合うか | 合わないなら、判定を native に移す計画が要る | F6 |
| D6 | global の「deploy step があれば deploy する」（`~/.claude/CLAUDE.md:22`）と、kotoba-lang の site deploy（`package.json:12` `site:deploy`、production の切り替えは別途の承認が要る）の関係 | この repo の docs だけの merge で deploy が要るのか。この review では deploy していない | §2.3 S-delivery |
| D7 | interceptor の `rule:forbid-gftd-mithril` を、path の部分一致から repository owner の判定に変えるか。`rule:forbid-private-tmp` で Claude Code の scratchpad を例外にするか | どちらも security の境界の規則で、agent は変えない | §3.5 |

## 5. 未確認の点

- CI の失敗 4 件は `FAIL_*` code が取れず、原因は `unknown`。
- 2026-12-01 より前の stage 時間は、artifact の保持期限切れで `unknown`。
- runner の CPU 型番は記録がなく、F9 の原因の推定は確かめていない。
- interceptor の hook が今どの mode（audit・advise・enforce）で動いているかは、設定を読んでいない（`unknown`）。
- 費用（runner の型を大きくした時）は見積もっていない。
