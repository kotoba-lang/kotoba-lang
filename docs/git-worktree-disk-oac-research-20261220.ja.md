# Git / Worktree ディスクと検索の実測、OaC 統合研究（AWAI-4552）

観測日: 2026-12-20（21mbp、Apple M1 Max 10 コア・32 GiB RAM）

この文書は、マルチエージェント開発で発生した Git / worktree のディスク・検索負荷を、実測レシート、限界、再現手順とともに記録します。数値は 2026-12-20 に取得した受領 JSON と補助ログに基づき、未計測値は `unknown`、設計上の見込みは `hypothesis` と明記します。

## 1. 21mbp の破綻モード（観測）

- `~/github` 配下に約 400+ のリポジトリ / worktree（`network-awai` 112、`cloud-itonami` 145、`wt` 30、`workspaces/*`）と、Extreme SSD 上の `worktrees` 86 件があり、索引対象は約 174 万〜179 万パスでした。
- 内部 APFS `/` の使用率は 95〜97%（空き 29〜46 GiB）、Spotlight は `/` と Extreme SSD の両方で無効、Extreme SSD の空きは約 626〜639 GiB でした。
- worktree ごとに作業ツリーと `node_modules` / ビルド出力が重複し、並列 Codex が 36〜39 本の `/usr/bin/find`（10〜35 分超）を起動して load average を 320〜474 まで押し上げました。
- 適用後は、暴走した `/usr/bin/find` が 0 本になり、load average は約 25〜58 に低下しました。残る負荷は Orca UI、`rustc`、`node` など別要因です。

## 2. Arm A（SQLite FTS5）と Arm B v2（`awaifs-wal`）の実測 A/B

対象は 4 所有 Org、`wt`、`workspaces/*`、`orca/workspaces`、Extreme SSD の `worktrees` です。ハードウェアは Apple M1 Max（10 コア、32 GiB RAM）、索引ストアは Extreme SSD 上に置きました。

### 途中経過と 100% 完了

- Arm A（`sqlite-fts5`）は 174,270 ファイル時点で 4.14 GiB、所要約 110 分でした。完了見込みは線形推計で 34.2 GiB / 約 15 時間ですが、これは**実測完了値ではありません**。
- Arm B v2 は 195,551 ファイル時点で 240.0 MB（Arm A 比 17.7 倍小さい）でした。
- AWAI-4552 の完了サマリーでは、2026-12-20 17:27 JST（`pendingContentCount=0`）に 1,773,506 パス / 1,126,138 ファイルを 50.9 分（3,055.6 秒）で完了し、ディスク合計 433.4 MiB（snapshot 453.6 MB + WAL 0.86 MB）、SHA-256 重複排除 4.38 倍（257,016 ユニークフィルタ / `dedupHits: 678,500` / FilterSlab 327.39 MB）、RSS 159.2 MB、`tornWalTruncatedBytes=0` と報告しています。
- 同じログの完了行は 17:20:32 JST に `indexed=1122006 pending=0 elapsedMs=3055608` を記録しています。完了サマリーの 1,126,138 と 4,132 件差があるため、両者を同一測定として混ぜず、バンドルでは別フィールドに保存しています。固定 snapshot のヘッダは 1,767,738 エントリ / 256,948 ユニークフィルタで、再計測と差分の原因確認は未解決です。
- 100% 完了時点の比較は、片側が線形推計です。Arm B の 433.4 MiB は Arm A 推計より約 79 倍小さく、50.9 分は約 18 倍短時間という計算になりますが、同じ 100% 条件で SQLite を完了させた実測ではありません。

### 実運用クエリと再起動

- Arm B のウォーム再起動は 296,926 ファイルから 103,962 ユニークフィルタで 2.86 倍の重複排除を示しました。再起動は Arm A の 34,515.72 ms / 2,038.1 MB RSS に対し、Arm B が 1,409.88 ms / 803.0 MB RSS でした（24.5 倍短時間、RSS 2.5 倍削減）。
- `find_scoped_path` は Arm A の server 2,244.3 ms（単発プローブは server 4,210.1 ms / client 8,674 ms）に対し、Arm B が 57.69 ms でした（38.9 倍短時間）。
- 4 Org の `grep_rare_symbol` は、Arm A が 15 秒タイムアウトと 3 秒 ping タイムアウトで停止しました。Arm B は server 586.12 ms / CLI 288.07 ms で、raw `rg` に対する取りこぼし 0、80/80 並列バーストでエラー 0、FSEvents の `grepAddedMs` は 129.59 ms でした。
- POSIX シムの実測は `find` 86.3 ms（93 件）、`rg` 138.9 ms 対 raw `rg` 337.5 ms でした。
- 100% 索引後の `evaluateDnsRouteCutover` は、単一 Org 477.6 ms 対 raw `rg` 872.4 ms（1.8 倍）、4 Org 2,616.6 ms 対 raw `rg` 8,640.6 ms（3.3 倍）でした。

### クリーン 0%→100% ビルド（`com-junkawasaki`）

12,239 パス / 9,362 ファイルを空の索引から構築した結果、Arm A は 266.025 秒（35.8 files/s、228.72 MB）、Arm B v2 は 25.0 秒（460 files/s、14.57 MB）でした（10.6 倍短時間、15.7 倍小容量）。16×5 並列バーストの p50 は Arm A 215.48 ms 対 Arm B 47.92 ms（4.5 倍短時間）、FSEvents の作成→grep は Arm A 202.88 ms 対 Arm B 16.06 ms（12.6 倍短時間）でした。

### フィルタとメモリ、OSDK 判断

- Zero-Map intrusive `Int32Array` リンクリスト（280,013 ディレクトリ中 `largeDirMaps` は 2,498 件のみ）と Zero-Set FIFO により、RSS は v1 の 705 MB から v2 の 81〜450 MB 定常（最新 263.2 MB）へ低下しました。
- `evaluateDesignDecision` の候補は、v1 3-byte Bloom の 302 件（偽陽性 249）から、v2 の 3+4-byte 2× フィルタ（64〜8192 B、1 MiB 上限、`STATE_OVERSIZED` パススルー）で 35 件（oversized 33 + 偽陽性 2 = 0.02%、SQLite FTS5 は 83 件）になり、偽陰性は 0 でした。
- 正本 OSDK `DesignDecision`（`design-default@2026-12-18.2`）は `opt:arm-b-awaifs-wal` を 149 / 160、`opt:arm-a-sqlite-fts5` を 94 / 160 と評価し、`inputsDigest` は `8baa767a0c4e5144ec9ab47c5f51a8efa3798d8a04d9b9ba9e192c9e5d46af31` です。

## 3. 4 層の強制適用（AWAI-4564）

1. **L1 シェル**: `~/.local/bin/{awai-search,find,rg}` の POSIX シムと、正本 `west-manifest` の `shell-profile-policy.mts` が `/etc/zprofile` の `path_helper` と `brew shellenv` の後に `$HOME/.local/bin` を `PATH[0]` に置き、`AWAI_SEARCH_BACKEND=awaifs-wal` と `AWAI_SEARCH_SOCK` を export します。
2. **L2 Codex**: `~/.local/bin/mcodex` の `enforce_awai_search_env`、`~/.codex/config.toml` の `[shell_environment_policy.set]`、GUI の `launchctl setenv` を併用し、`trusted_hash` は変更しません。
3. **L3 interceptor**: `osdk-command-interceptor` の `daemon.mts` と `osdk-hook.sh` が `claude` / `codex` / `antigravity` を書き換え、`fast-operation-hook.mts`（AWAI-4545）が動作します。
4. **L4 Itonami**: `cloud-itonami/itonami` の `HostMonitor` OSDK Actions（`restart-awai-searchd`、`verify-awai-search-enforcement`）、Rust の `agent_cli` / `agent_launch` / `ptyd` 環境、正本 `.mts` ポリシー展開で強制します。

## 4. Git / Worktree の 7 手法比較

| 手法 | 重複排除の仕組み | 境界 |
|---|---|---|
| Git native | `--bare`、`worktree`、`alternates`、`commit-graph`、`multi-pack-index`、`fsmonitor`、`sparse-checkout` / Scalar | 作業ツリーの実ファイル重複は残る |
| pnpm | グローバル `.pnpm-store` CAS と APFS `clonefile` reflink / hardlink | ボリューム跨ぎで hardlink/reflink が効かず、inode 走査も残る |
| Nix | `/nix/store`、GC roots、hardlink、Robotnix 2 層キャッシュ | 不変ツールチェーン / closure 向け |
| Bazel | CAS、`--disk_cache`、hermetic action graph | ビルド出力の重複排除向け |
| EdenFS / VFS for Git | FUSE による遅延 checkout | macOS Git worktree の標準経路ではない |
| Jujutsu（jj） | commit-first の作業コピー | 全ファイル重複をなくすものではない |
| Awai | `AwaiFS serve/ask/grep`、CARv2 `0x0401`、O(Δ) WAL、Per-Page Zstd / AEAD、L1–L5 の 5 識別子 | FUSE マウントは未実装 |

Awai は共有不変ベースの `block CID` と worktree ごとの O(Δ) 差分オーバーレイへ移し、CPU / RAM / ストレージのスケーリングを `O(N_worktrees × |Repo|)` から `O(|Δ|)` に寄せる設計です（`hypothesis`）。21mbp 上の worktree 間 APFS reflink による実バイト削減は **未計測（unknown）** です。

## 5. 既存 AwaiFS / Kotoba Disk Format 研究の統合

- KOTOBA-1001 / 1002（`/research/disk-format-filesystem-20261201/`、E1–E4）: E1 選択 CARv2 読取 43.406 ms 対 445.508 ms（10.26×）、E2 warm client index 2.146 ms 対 SQLite 13.878 ms（cold E2EE 40.393 ms）、E3 16 MiB streaming decrypt + CID 31.088 ms（514.67 MiB/s）、E4 OSDK×MCP T1–T7 PASS。
- AWAI-4414（`network-awai/awai-fs/docs/awai-disk-1.md`）: 4,096 B 単位ログコンテナ、保存ごとに 2 回の同期（`F_FULLFSYNC`）。
- AWAI-4416 / 4417（`https://awai.network/research/storage/`、1 万ファイル / 3 万タグ / 29,970 リンク、M1 Max resident）: 名前 substring SQLite 0.746 ms 対 Ontology SQL 3.47 ms 対 Ayatori 13.5 ms 対 APFS `find` 21.3 ms、1 タグ SQLite 0.035 ms 対 Ontology SQL 0.081 ms 対 Ayatori 0.210 ms、1-hop link Ontology SQL 0.009 ms 対 SQLite 0.012 ms 対 Ayatori 0.088 ms、reverse all SQLite 23.1 ms 対 Ontology SQL 40.1 ms 対 Ayatori 295 ms。
- AWAI-4418（`network-awai/awai-fs#43`、1 万ファイル）: 本文検索 11.4 ms 対 `rg` 130 ms（`research/storage` は 119.5 ms）対 `git grep` 147.3 ms 対 `grep -r` 679–694.2 ms、`fork` 0.64 ms。
- AWAI-4435 / 4475（`https://awai.network/research/yataverse-storage/`、10 万エンティティ / 1.412M datoms / 39.51 MiB）: CARv2 `0x0401` Per-Page Zstd -79.6%、local pointLookup 2.62–3.56 ms、L0 edge hit 5.71 ms、cold B2 WAN read amp 1.80%、AEAD decrypts 4 / 2,875 pages、O(Δ) WAL 10/10 crash-resilient。

## 6. Ontology SQL（Yataverse）と OaC（`kotoba/oac/v1` / Ayatori）の互換性

5 つの互いに素な識別子（file ID、commit / basis、block CID / ValueCID / DefCID、container digest、physical offset）を維持します。`DefCID` はコメントと空白に不変なため、100 worktree 横断で ontology 定義をメモ化できます。`(basis, file_id, blob_cid)` をキーとする worktree / package / file / symbol datom を Ayatori の再帰 Datalog 影響クエリへ渡します。

| エンジン | 役割 | 境界 |
|---|---|---|
| SQLite | 単一ノードの関係表・FTS5 検索 | 単一ライター直列化、trigram WAL 肥大、OLAP に弱い |
| DuckDB | ローカル OLAP 分析 | 永続的なマルチエージェント検索サービスではない |
| Parquet | 列指向の不変分析データ | ファイルシステムや可変索引そのものではない |
| Ayatori | 再帰 Datalog による ontology 影響分析 | 検索索引と物理配置は別層 |
| AwaiFS | serve / ask / grep のローカル API | FUSE マウントは未実装 |
| Awai Disk Format | CARv2 `0x0401`、WAL、暗号化、Per-Page Zstd | 物理コンテナ層 |
| Yataverse Ontology SQL | datom / 型付き ontology クエリ | 分散共有の SLO は未計測 |

## 7. 限界・反証条件

- コンパクション後の `readFileSync(snapshot.awidx)` は一時的な二重バッファで RSS 961 MB まで上がります（streaming loader は計画中）。低い定常 RSS だけを常時値として扱いません。
- 1 MiB 超のファイルは `STATE_OVERSIZED` で raw `rg` に渡ります（完了サマリーで 2,248 件）。無スコープの `~/github` 全体 grep は 15 秒でタイムアウトし、4 Org 指定は 2.62 秒でした。
- 4 Org の `evaluateDnsRouteCutover` で raw `rg` 5 件、`awai-search grep` 4 件の 1 件差を記録しています。除外規則か索引差分かは未解決です。
- SQLite の単一ライター直列化と multi-100k–1M ファイルでの trigram WAL 肥大は、21mbp の実測で確認されました。
- AwaiFS は標準 macOS Git worktree 向けの FUSE マウントが未実装で、第三者セキュリティ監査も未実施です。
- APFS reflink による worktree 間の実バイト削減は未計測（unknown）です。

## 8. 生データ・SHA-256・再現コマンド

公開バンドルは [`docs/benchmarks/awai-search-ab-20261220.json`](benchmarks/awai-search-ab-20261220.json)（`sha256: 18eb80645a29f550cb650690b2ae460c47ecda80e9b752791c81fd59b8d73f70`）です。絶対ユーザーパスは `<HOME>` に置換し、元レシートの SHA-256 とサイズを保持しています。

| 原本 | SHA-256 |
|---|---|
| `bench-arm-a-sqlite-live.json` | `f67bfc92612771e1c1f314d381cb271cb929a418b52f2639abe8938a8842bfe6` |
| `bench-arm-b-awaifs-live.json` | `4fd20887f766668dfc5a4f11606c0015f0e46c3787aba830d42db8d6574cec04` |
| `bench-clean-com-junkawasaki.json` | `97d70377a112f731b0e3a163f4b0286a1a31961e35ba07bf849cc8a126b0aca3` |
| `design-decision-awai-search-ab-2026-12-20.json` | `1793d37db3025336f78d2f715242e7804b66aa5cb4f64db2f07a0871f3b7d242` |

再現コマンド（`com-junkawasaki` / `osdk-command-interceptor` 構成）:

```console
node --test search-index/awaifs-wal.test.mts
node search-index/bench-compare.mts
node search-index/bench-cold-build.mts
node search-index/design-decision-ab.mts
```

再実行はローカルのレシートと索引ストアを書き換えるため、スクリプトを確認してから実行します。
