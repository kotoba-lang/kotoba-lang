# Kotoba / Amu Selfhost Fast Sandbox 設計仕様（`:kotoba.fast-sandbox/v1`）

- **Status:** **提案（`:proposed`）** · 2026-12-14。本設計書は責務・境界・プロトコル・ロードマップの設計提案であり、実装完了・資格化（qualification）・性能保証・本番投入許可のいずれも意味しない。未測定のレイテンシ・スナップショット容量・分岐時間・p95 値はすべて `unknown` と記す。**文書の追加だけを実装移行と数えない。**
- **Tracking:** Linear [`KOTOBA-1041`](https://linear.app/kotobalabs/issue/KOTOBA-1041)
- **Companion Artifacts:**
  - 比較リサーチ: [`docs/fast-sandbox-research-20261214.ja.md`](./fast-sandbox-research-20261214.ja.md)（OpenSandbox vs Cloudflare Sandbox の 10 軸分析・5 層分離モデル・Firecracker 生 RAM ダンプの 4 つの構造的弱点）
  - 正規 S-form オントロジー（`kotoba/oac/v1`）: [`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba)
    - **検証済み正規 DAG-CBOR CIDv1:** `bafyreihl6msmi6kz7bguugwkjqiknxwyiaspu7qdbq64apw63dey6jmsf4`（`44,089` bytes、`101` 宣言、コメント・空白不変性 `true`、`bb scripts/check-ontology-as-code-conformance.bb` ベース検証 `:accept`）

> **証拠タグ凡例（Mandatory Epistemic Legend）**
> - `[事実/正本契約]` — `kotoba-lang/kotoba-lang`・`kotoba-lang/amu`・`cloud-itonami/itonami` の実ファイル・契約・PR で確認済みの現状。
> - `[設計提案/:proposed]` — `:kotoba.fast-sandbox/v1` として新規提案するアーキテクチャ・プロトコル・コンパイラ拡張。未実装・未資格。
> - `[外部公開仕様/入力比較]` — 比較対象（OpenSandbox / Cloudflare Sandbox）の公開仕様に基づく対比。
> - `unknown` — 実機測定していない数値・性能。

---

## §1. 設計目的・非主張（Goals / Non-Goals / Scope Boundary）

### 1.1 設計目的（Goals）

1. **Kotoba / Amu selfhost で「Fast Sandbox 相当の UX（即時起動・構造化チェックポイント休止・異種 ISA 再開・O(1) CoW 分岐・Warm Pool）」を実現する設計を確立する。**
2. **Firecracker 生 RAM ダンプの 4 弱点（ISA 固定・権限再検証不能・数百 MB〜数 GB の肥大化・Bare-metal KVM 必須）を回避**し、[`docs/kotoba-lisp-machine-design.ja.md`](./kotoba-lisp-machine-design.ja.md) §5.1 の Lisp Machine Image 契約と [`docs/adr/ADR-kotoba-cid-handle-cap-runtime.md`](./adr/ADR-kotoba-cid-handle-cap-runtime.md) の 3 識別子分離（`ValueCID` / `Handle` / `Cap`）に整合する **構造化 DAG-CBOR チェックポイント（`KRS1`）** を定義する。
3. **2-Plane + 3-Tier 実行モデル**により、能力安全な Kotoba 計算（Tier 0: Amu selfhost native）と、ブラウザ（WebView 157）・Android アプリ・未信頼外部バイナリ（Tier 1: Awai OS Android 17 Cuttlefish on ベアメタル KVM `gad`）およびベアメタル C-free Enclave（Tier 2: AIUEOS CPL3）を厳格に分離する。
4. **Pure Kotoba S-form オントロジー（`kotoba/oac/v1`）** を制御プレーンの正規 SSOT（[`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba)）とし、Palantir OSDK `.mts`（`RemoteContainerHost` / `AgentSandboxContainer`）への決定論的射影と明示的 `:loss-declaration` を固定する。

### 1.2 非主張・スコープ境界（Non-Goals & Hard Boundaries）

- **実行資格の非主張:** [`docs/stack-architecture.md`](./stack-architecture.md) および [`docs/kotoba-lisp-machine-design.ja.md`](./kotoba-lisp-machine-design.ja.md) §7 の姿勢を継承し、本設計書は **実装完了・selfhost 資格化・C-free 実機完了・性能ベンチマーク達成の証拠を 1 つも追加しない**。
- **`AWAI-60` と Itonami 運用本体の分離:** `AWAI-60`（Kotoba/Amu selfhost ネイティブ kexe 証明）はコンパイラ／ゲスト側の独立マイルストーンであり、Itonami の運用シェル／ランタイム制御と混同しない。
- **Android OS 専用 VM 原則（`ADR-0011`）:** Awai / Itonami の VM 実行プレーンは [`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md) に従い **Android OS（Awai OS / Android 17 Cuttlefish, `awai-vm-android`）＋ベアメタル KVM `gad`（`100.82.98.110`）** のみを前提とし、廃止済みの Linux Lima ゲスト VM（`awai-vm-linux` / Xvfb `:99` / noVNC `:18496`）前提は持ち込まない。
  - `[事実/正本契約]` なお、読み取り専用で確認した [`cloud-itonami/itonami: scripts/awai-vm-sandbox.mts`](https://github.com/cloud-itonami/itonami/blob/main/scripts/awai-vm-sandbox.mts) の現行コメント／既定値には `ADR-0007` 時点の `awai-vm`（Linux `aarch64` Lima/podman）記述が残存している。コードが正本に追従していない現状を隠さず記録し、Tier 1 統合（F4）で `ADR-0011` 準拠へ完全収束させる。
- **Zero `.sh` / Zero `.mjs`:** 運用・プロビジョニング・検証自動化はすべて型付き TypeScript（`.ts`/`.mts`）・Kotoba（`.kotoba`）・Rust・または既存リポジトリのホスト検証ツールで記述し、`.sh` / `.mjs` スクリプトを新設しない。

---

## §2. Dual-Plane + 3-Tier 実行モデル

Kotoba Fast Sandbox は、ワークロードの信頼境界と実行要件に応じて **2 つのプレーン（Plane A / Plane B）と 3 つの Tier（Tier 0 / Tier 1 / Tier 2）** に明確にルーティングする `[設計提案/:proposed]`。

```mermaid
flowchart TB
  Caller["Caller / Manimani Bot / Itonami OSDK Client"] --> OAC["Control Plane<br/>kotoba/oac/v1 S-Form SSOT<br/>+ OSDK VALIDATE_ONLY -> VALIDATE_AND_EXECUTE"]
  OAC --> Policy["5-Way Admission Intersection<br/>+ TOC/Dijkstra Guard (RAM >= 1.0 GiB)"]
  Policy --> Router{"Workload Classification<br/>(Fail-Closed Router)"}

  Router -->|"Plane A: Verified .kotoba / KSL2<br/>Zero-Syscall Agent Turns / OSDK / MCP / LLM"| T0
  Router -->|"Plane B: WebView 157 / Browser / Android /<br/>Foreign Unverified Binaries"| T1
  Router -->|"Bare-Metal C-Free Enclave<br/>x86_64-aiueos-user-v2"| T2

  subgraph PlaneA["Plane A — Primary Selfhost Fast Sandbox"]
    T0["Tier 0: :profile/kotoba-amu-fast-sandbox-v1<br/>Amu Verified Native Resident (Darwin arm64 / Linux x86_64 & aarch64)<br/>FDs 0-4 Only · Warm Pool · KRS1 Safepoints"]
    BR["Amu Out-of-Process Broker<br/>AF_UNIX · CDHash/SO_PEERCRED Pin<br/>Green-Cross Egress · Credential Cards (ADR-0093)"]
    T0 <-->|"KRB1 / FS35 / wire 11 / KRS1 / KHT1 / KMC1"| BR
  end

  subgraph PlaneB["Plane B — Foreign / Browser / OS Bridge (ADR-0011)"]
    T1["Tier 1: :profile/awai-vm-foreign-sandbox-v1<br/>Awai OS (Android 17 Cuttlefish) on Bare-Metal KVM gad (100.82.98.110)<br/>crosvm + Vulkan GPU · WebView 157 · Live Viewer :18497<br/>mounts: [] · --network=none Default"]
  end

  subgraph PlaneC["Tier 2 — Bare-Metal C-Free Enclave"]
    T2["Tier 2: :profile/aiueos-baremetal-sandbox-v1<br/>x86_64-aiueos-user-v2 CPL3 ValueRuntime<br/>RX 0x220000 / RW 0x221000 / AIUP v2 Slot"]
  end

  BR -->|"Structured DAG-CBOR Checkpoint<br/>ValueCID · FS35/KRR1 Journal · Receipts"| CAS["Yataverse CAS (RF>=2)<br/>+ Kotoba Disk Format"]
  T1 -->|"Persistent State (Zero Host Mounts)"| CAS
  T2 -->|"Reboot-Persistent AIUP Slot"| CAS
```

### 2.1 3-Tier ルーティング表 `[設計提案/:proposed]`

| Tier / Profile | 対象ワークロード | 隔離境界・ホスト要件 | チェックポイント方式 | 異種 ISA 再開 | 現行ステータス `[事実/正本契約]` |
|---|---|---|---|---|---|
| **Tier 0 (`:profile/kotoba-amu-fast-sandbox-v1`, Plane A)** | 検査済み `.kotoba` / `KSL2` プログラム、エージェント micro-turn、OSDK/MCP 呼出し、`wire 11` LLM ターン | Ring 1（Amu ゼロ syscall・独立検証器・`W^X`）+ Ring 2（プロセス外ブローカ・`AF_UNIX`・CDHash/exe ピン）。**KVM 不要** | 構造化 DAG-CBOR `SandboxCheckpoint`（`KRS1`） | **可**（`aarch64 <-> x86_64`） | Darwin `arm64` resident v1 は PR [#1904](https://github.com/kotoba-lang/amu/pull/1904)/[#1907](https://github.com/kotoba-lang/amu/pull/1907)/[#1908](https://github.com/kotoba-lang/amu/pull/1908) で基盤実証。Linux resident / Safepoint / `KRS1` は未実装 |
| **Tier 1 (`:profile/awai-vm-foreign-sandbox-v1`, Plane B)** | WebView 157・ブラウザ自動操作・Android アプリ・未検証サードパーティバイナリ・Python/JS 外部ツール | Ring 3（ベアメタル KVM `gad` `100.82.98.110` 上の **Awai OS Android 17 Cuttlefish** / `crosvm` + Vulkan GPU、[`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md)）。`mounts: []`, `hostMountsCount = 0`, `macosWorktreesCreated = 0`, `--network=none` 既定 | セッション外出し状態（Kotoba FS / Yataverse CAS）+ VM 側スナップショット補助（`AWAI-297`） | 不可（VM イメージは ISA 固有。永続データは CAS で可搬） | `gad` 上の Awai OS Cuttlefish + ループバックライブビューア `:18497` は稼働中（[`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md)）。Tier 0 からの `KSB1` 委任ブリッジは未実装 |
| **Tier 2 (`:profile/aiueos-baremetal-sandbox-v1`)** | ベアメタル C-free Enclave 計算（高保証カーネル連携・再起動跨ぎスロット実行） | Ring 3（AIUEOS Ring 0 / CPL3 `ValueRuntime`、[`aiueos-user-v2-goal-abi.md`](https://github.com/kotoba-lang/amu/blob/main/docs/aiueos-user-v2-goal-abi.md)） | 境界付き RW チェックポイント領域（`0x221000` 拡張）+ 512 KiB `AIUP` スロット永続化 | 構造化出力を CAS 経由で Tier 0 へ引継ぎ可 | `x86_64-aiueos-user-v2`（固定 digest・64B Goal 入力・`kernel-load-u32`）まで確認済み。汎用チェックポイント領域は未実装 |

---

## §3. 厳格な 3 識別子分離（`Data != Authority`）と 3 重防御リング

### 3.1 互いに素な型付き CID 体系（Disjoint Typed CIDs）

[`docs/lang/ontology-as-code.md`](./lang/ontology-as-code.md) §4 および [`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba) に従い、Fast Sandbox で扱うすべての内容識別子を **互いに素な CID 種別** に分離する。ある種別の CID を別のスロットへ代入した時点で L1 検証器は `:oac/cid-kind-conflation` で fail-closed 拒否する。

| CID 型キーワード | 指すもの（Immutable Bytes） | 権限を付与するか？ |
|---|---|---|
| `:cid/definition-v2` `[事実/正本契約]` | 検査済み typed KIR・effect row・interface・直接依存（[`lang/code-identity.edn`](../lang/code-identity.edn)） | **No**（コード意味のみ） |
| `:cid/source-lock` `[設計提案/:proposed]` | `KSL2` マルチモジュールロック閉包（モジュール行・ファイル行・DefCID 束縛） | **No** |
| `:cid/admission` `[事実/正本契約]` | 5 方向交差で束縛された実行認可記録（[`lang/typed-eval.edn`](../lang/typed-eval.edn)） | **ホスト強制の入力のみ**（所持だけでは無効） |
| `:cid/value` `[事実/正本契約]` | `kotoba.value.v1` 正規評価結果バイト列（[`lang/value-codec.edn`](../lang/value-codec.edn)） | **No** |
| `:cid/sandbox-checkpoint` `[設計提案/:proposed]` | 構造化 `SandboxCheckpoint`（`world-root × code-env × continuation × journal-head`） | **No**（生 Handle・秘密ゼロ） |
| `:cid/effect-journal` `[設計提案/:proposed]` | `FS35` / `KRR1` / `KLR1` 効果ジャーナルヘッド | **No**（冪等再生の証跡のみ） |
| `:cid/execution-receipt` `[設計提案/:proposed]` | 許可・拒否の全試行に対する因果レシート（`KRO1` / Kototama receipt） | **No** |
| `:cid/credential-card-ref` `[設計提案/:proposed]` | 秘密本体を含まない Credential Card 記述子（`ADR-0093`） | **No**（ホスト鍵ストア参照のみ） |

### 3.2 `ValueCID`・`Handle`・`Grant` の寿命分離

[`docs/adr/ADR-kotoba-cid-handle-cap-runtime.md`](./adr/ADR-kotoba-cid-handle-cap-runtime.md) `[事実/正本契約]` に従い、3 識別子の寿命を厳密に分離する:

- **`ValueCID`（永続・大域・不変）:** Yataverse CAS / Kotoba FS に格納され、チェックポイントとプロセス境界を跨ぐ唯一の値識別子。
- **`Handle`（実行ローカル・単調増加・非再利用）:** 1 実行あたり最大 **4,096 ライブハンドル**（ハンドル `0` は無効）。解放済み論理番号は再利用せず ABA 置換攻撃を防止する。**チェックポイントへは絶対に永続化しない**（Pause 時に `cid-of(handle)` で `ValueCID` へ外出しし、Resume 時に新しい単調 `Handle` 表へ再水和する）。
- **`Grant` / `AdmissionCID`（揮発・呼出時再検証）:** 5 方向交差 `statically-possible ∩ requested ∩ delegated-grant ∩ local-policy ∩ runtime-available` により **`CreateSandbox`・`ExecuteTurn`・`ResumeSession`・`ForkSession` の都度再計算**する。本番ワイルドカードスコープは禁止。

### 3.3 3 重防御リング（Defense-in-Depth Rings）

| リング | 実装機構 | 検証済み現状 `[事実/正本契約]` vs 提案拡張 `[設計提案/:proposed]` |
|---|---|---|
| **Ring 1: プロセス内（In-Process Verified Machine Code）** | Amu セルフホスト生成のゼロ syscall 機械語、独立ターゲット検証器、境界検査付き固定領域読取（`kernel-load-u32` / `KOTOBA-999` 系）、`W^X`（`RW -> RX` ページ切替）、有界 `fuel` / `cells` / `bytes` / `frames`（[`lang/limits.edn`](../lang/limits.edn)） | `[事実/正本契約]` Amu コンパイラ・verifier・燃料モデル・境界読取は稼働中。<br>`[設計提案/:proposed]` 協調的 Safepoint 検査と `.kotoba.safepoints` メタデータ検証を Ring 1 に追加 |
| **Ring 2: プロセス外ブローカ（Out-of-Process Resident Broker）** | プライベート無名 `AF_UNIX` ストリームペアと **FDs 0–4 のみ** の最小記述子セット。**Darwin:** `LOCAL_PEERTOKEN` + 2 回の `csops_audittoken`（PID + pidversion 一致、`CS_VALID` 必須、埋め込み 40 桁 hex CDHash ピン一致、[`darwin-resident-provider-transport.md`](https://github.com/kotoba-lang/amu/blob/main/docs/darwin-resident-provider-transport.md)）。**Linux:** `SO_PEERCRED` + `/proc/pid/exe` SHA-256 + `seccomp-bpf` + Landlock + cgroups v2。**Green-Cross (`ADR-2608130100`):** 既定 `egress-off`、明示レビュー済み FQDN/method 許可表のみ。**Credential Cards (`ADR-0093`):** ホスト所有バッファ上でのみ資格情報を注入しゲストアリーナへ一切渡さない | `[事実/正本契約]` Darwin `arm64` resident broker（FDs 0–4、`LOCAL_PEERTOKEN` + `csops_audittoken` + CDHash ピン、`KPT1` / `KLG1` / `KRC1` / `KRO1` / `FS35` / `KRR1`）は PR [#1904](https://github.com/kotoba-lang/amu/pull/1904)/[#1907](https://github.com/kotoba-lang/amu/pull/1907)/[#1908](https://github.com/kotoba-lang/amu/pull/1908) で実装済み。<br>`[設計提案/:proposed]` Linux `x86_64`/`aarch64` 同等ブローカと `KRS1`/`KHT1`/`KMC1`/`KSB1` チャネルを拡張 |
| **Ring 3: ハードウェア / ハイパーバイザ隔離（Hardware Enclave）** | **Tier 1:** ベアメタル KVM `gad`（`100.82.98.110`）上の **Awai OS（Android 17 Cuttlefish / `crosvm` + Vulkan）**、`mounts: []`、`--network=none` 既定。<br>**Tier 2:** AIUEOS Ring 0 / CPL3（`x86_64-aiueos-user-v2`、RX `0x220000` / RW `0x221000`） | `[事実/正本契約]` `gad` KVM + Awai OS Cuttlefish および AIUEOS CPL3 `user-v2` は独立経路として確認済み。<br>`[設計提案/:proposed]` Tier 0 からの有界委任（`KSB1`）と統一レシート連結を設計 |

---

## §4. 構造化チェックポイント・一時停止・異種 ISA 再開・O(1) Fork プロトコル（`:kotoba.fast-sandbox.checkpoint/v1`）

本節は Firecracker 生 RAM ダンプに代わる **Kotoba 固有の異種 ISA 可搬チェックポイント仕様** を定義する `[設計提案/:proposed]`。

### 4.1 `SandboxCheckpoint` 正規 DAG-CBOR スキーマ

チェックポイントは [`lang/pure-form.ipldsch`](../lang/pure-form.ipldsch) および厳密 DAG-CBOR（`CIDv1`, `codec: dag-cbor`, `multihash: sha2-256`）で符号化される不変ブロックであり、**生メモリアドレス・生ハンドル番号・秘密情報・ホストオブジェクトを一切含まない**（`:host-object false`）。

```clojure
;; :kotoba.fast-sandbox.checkpoint/v1 論理レコード構造（概念図・DAG-CBOR 符号化）
{:schema-version        "kotoba.fast-sandbox.checkpoint/v1"
 :world-root            (cid :cid/value "<Kotobase / セッション世界ルート ValueCID>")
 :code-env              {:source-lock-cid     (cid :cid/source-lock "<KSL2 CID>")
                         :root-definition-cid (cid :cid/definition-v2 "<payload-v2 DefCID>")
                         :bound-definitions   {"main" (cid :cid/definition-v2 "...")}}
 :continuation          {:safepoint-id        42
                         :frames              [{:def-cid     (cid :cid/definition-v2 "...")
                                                :safepoint   42
                                                :locals      [{:slot 0 :kind :i64 :value 1024}
                                                              {:slot 1 :kind :value-cid
                                                               :value (cid :cid/value "...")}]}]
                         :handle-projection   [{:logical-index 0 :value-cid (cid :cid/value "...")}]
                         :remaining-budgets   {:fuel   418
                                               :cells  65536
                                               :bytes  1048576
                                               :frames 60}}
 :journal-head          (cid :cid/effect-journal "<FS35 + KRR1/KLR1 確定台帳ヘッド>")
 :open-leases           [{:lease-kind         :wire-11-llm
                          :credential-card    (cid :cid/credential-card-ref "...")
                          :scope-digest       "<秘密を含まないスコープ要約>"
                          :expires-unix-sec   1797254400}]
 :parent-checkpoint-cid (cid :cid/sandbox-checkpoint "<親チェックポイント CID または省略>")
 :origin-isa            :aarch64-darwin}
```

### 4.2 一時停止フロー（Pause — 提案 `KRS1`）

```mermaid
sequenceDiagram
  autonumber
  participant Ctrl as Trusted Controller
  participant Brk as Amu Resident Broker
  participant Guest as Amu Verified Guest (Tier 0)
  participant CAS as FS35 / Yataverse CAS

  Ctrl->>Brk: KRC1 PauseSession (session_id, turn_id)
  Brk->>Guest: KRS1 Checkpoint Signal (private broker FD 4)
  Note over Guest: 次の関数入口 fuel 検査で<br/>協調的 Safepoint 到達（直進コード追加分岐ゼロ）
  Guest->>Guest: 型付き継続フレームを巻き戻し<br/>全ライブ Handle を cid-of(handle) で ValueCID 化
  Guest->>Brk: KRS1 Serialized Continuation Frame (生ポインタ/秘密ゼロ)
  Brk->>Brk: 検証: 未知型・生 Handle・秘密混入を fail-closed 拒否
  Brk->>CAS: FS35 + WAL 原子コミット & DAG-CBOR ブロック格納
  CAS-->>Brk: SandboxCheckpointCID (:cid/sandbox-checkpoint)
  Brk->>Guest: プロセス解放（Handle 表破棄・Warm Pool 返却または終了）
  Brk-->>Ctrl: KRO1 Checkpoint Committed + EffectReceipt
```

### 4.3 異種 ISA 再開フロー（Cross-ISA Resume: `aarch64 <-> x86_64`）

Mac mini（`aarch64-darwin`）で Pause したセッションをベアメタル KVM ノード `gad`（`x86_64-linux`）上で再開する（または逆方向へ移送する）際、ブローカは以下 **5 段階を厳格順序で実行** する。いずれか 1 段階でも検証に失敗した場合は **fail-closed（即拒否・因果レシート記録）** とする:

1. **`AdmissionCID` の 5 方向再評価と失効検査（Authority Gate）:**
   - `AdmissionCID = intersect(Delegation, LocalPolicy, ArtifactDecl, RevocationState, ResourceLimits)` を再開時点で再計算する。
   - 休止中に失効（`RevokeGrant`）した Capability、期限切れの `KLG1`/`KRC1`、変更された Green-Cross Egress ポリシーは **再開前に即座に拒否** する（Firecracker 生 RAM では不可能な強制点）。
2. **ターゲット ISA 向けネイティブ機械語の解決・署名検証（Code Hydration）:**
   - `SandboxCheckpoint.:code-env` の `KSL2` ロックと `DefCID` をターゲット ISA（`aarch64` または `x86_64`）の署名済みバイナリキャッシュへ解決する（未キャッシュ時はピン留め済み `amu-cli` で `--staging-root` 上に再現ビルドし、`VerifyOutputSet` と CDHash / `/proc/pid/exe` SHA-256 を検証）。
3. **不変値の再水和（Fresh Monotonic Handle Hydration）:**
   - `:continuation.:handle-projection` と `:world-root` が参照する全 `ValueCID` を Yataverse CAS からダイジェスト検証付きで取得し、**新しい単調増加 `Handle` 表（1 から採番、上限 4,096、旧プロセス番号と完全非連続）** へインストールする。
4. **Safepoint 復元スタブへのジャンプ（Typed Frame Reconstruction）:**
   - ターゲット ISA 検証器が認証した `.kotoba.safepoints` テーブルを参照し、`:safepoint-id` に対応する型付きレジスタ／スタックスロットへスカラー値と新 `Handle` を配置し、`:remaining-budgets`（`fuel` / `cells` / `bytes` / `frames`）を復元して再開する。**`fuel` は再開で補充されない**（非補充不変条件）。
5. **`FS35` / `KRR1` 効果ジャーナルの整合（Zero Duplicate External Calls）:**
   - `:journal-head` に記録された確定済み（`:committed`）`KLR1` ターンは、既存の [`native-llm-wire-v1.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-llm-wire-v1.md) `KRR1` 回復経路と同様に **外部プロバイダを再呼出せず厳密な結果バイト列を 1 回だけ再生** する。
   - コミット未確定（`:unknown`）または破損レコードが存在するターンは **必ず fail-closed で停止し、自動再実行（auto-replay）を厳禁** する。

### 4.4 O(1) Copy-on-Write 分岐フロー（Speculative Fork）

AI Agent が複数案を並列試行する（例: パッチ候補 A/B/C の投機実行）ための `ForkSession` は、生メモリのページコピーではなく **不変 DAG 参照の O(1) 分岐** として定義する:

1. **共有されるもの（O(1) 不変参照）:** 親と子は同一の `SandboxCheckpointCID`・`world-root`（Kotoba Disk Format / Yataverse CAS の CoW ルート）・署名済み `DefCID` バイナリを共有する（データコピーなし）。
2. **必ず分離・新規発行されるもの:**
   - 新規 `SessionId` および新規単調 `Handle` 名前空間（`1..4096`）。
   - **隔離された子 `FS35` / `KRR1` ターン ID 名前空間（`:turn-namespace-id`）:** 兄弟の投機ブランチ同士が冪等キー（`session_id × turn_id`）を衝突させたり、一方の確定済みファイル変更が他方へ漏洩することを構造的に防ぐ。
   - **明示的な新規 `Grant` / `AdmissionCID`:** 親セッションが持っていた `CredentialCardGrant` を子ブランチへ暗黙継承しない（例えば投機ブランチには読み取り専用・`egress-off` の縮小権限だけを与えることが可能）。

---

## §5. Amu セルフホスト・コンパイラ＆常駐ランタイム拡張設計

### 5.1 検証済み Amu 常駐ベースライン `[事実/正本契約]`

読み取り専用で確認した [`kotoba-lang/amu`](https://github.com/kotoba-lang/amu) の一次文書（[`native-llm-wire-v1.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-llm-wire-v1.md)、[`darwin-resident-provider-transport.md`](https://github.com/kotoba-lang/amu/blob/main/docs/darwin-resident-provider-transport.md)、[`native-public-entry.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-public-entry.md)）および PR [#1904](https://github.com/kotoba-lang/amu/pull/1904) / [#1907](https://github.com/kotoba-lang/amu/pull/1907) / [#1908](https://github.com/kotoba-lang/amu/pull/1908) により、以下の土台が Darwin `arm64` 上ですでに存在することが確認できている:

- **プロセス分離と最小 FD 構造:** ランチャー＋ホストブローカ（`amu-cli`）と署名済み常駐ゲスト（`resident`、`amu-program-resident-v1`）を分離。ゲストは **FDs 0–4 のみ** を継承（FD 0: `wire 41` 入力、FD 1: stdout -> ランチャー FD 2、FD 2: stderr -> ランチャー FD 2、FD 3: セッション限定 `0700` `FS35` ディレクトリ、FD 4: プライベートブローカ `AF_UNIX` ソケット）。
- **カーネル実体検証:** `KPT1` フィクスチャタプル登録（SHA-256 + 40 桁 hex CDHash ピン）、`LOCAL_PEERTOKEN` + 2 回の `csops_audittoken` による `CS_VALID`・PID/pidversion・ライブ CDHash 照合、非共有 `--staging-root` 上でのピン留め再ビルド検証。
- **有界世代と永続冪等台帳:** 単一ターン上限 **5 秒**、コントローラ無通信上限 **60 秒**、1 世代上限 **192 コントローラレコード**・**5 分総時間**、状態ルートあたり最大 **2,048 ペア** の永続 `KRR1` 台帳、`KLG1` グラント・`KRC1` コントローラレコード・`KRO1` 応答レコード。

### 5.2 ワイヤプロトコル対応表（現行 vs 提案）

| プロトコル / Wire | 状態 | 役割・契約境界 |
|---|---|---|
| `wire 11`（`KLM1` / `KLR1`） | `[事実/正本契約]` 現行（Darwin `arm64`） | 同期 LLM テキスト生成（`KLM1` 最大 131,648 B / `KLR1` 最大 66,112 B、`max_tokens` 1–4096、`AMU-LLM-REQUIREMENT-V1` 署名束縛） |
| `wire 19–23`（Ops Catalog） | `[事実/正本契約]` 現行（[`ADR 0198`](https://github.com/kotoba-lang/amu/blob/main/docs/adr/0198-t83-ops-capability-catalog-wire-ids-19-23.md)） | コンポーネント ops capability カタログ（`ADR-t83`） |
| `FS35`（FD 3） | `[事実/正本契約]` 現行（Darwin `arm64` resident） | セッション限定 `0700` ディレクトリ（リンク非追跡）への状態永続化および `KRR1` 回復ペイロード読取 |
| `wire 41`（FD 0） | `[事実/正本契約]` 現行（Darwin `arm64` resident） | `KRI1` / `KRR1` 長さ付きフレームの常駐入力チャネル |
| `KEXE_LEASE_TRANSPORT=i64-v2` | `[事実/正本契約]` 現行（[`docs/native-lease-transport.md`](./native-lease-transport.md)） | 同期単項 `i64` リーストランスポート（FD 3 要求 / FD 4 応答、最大 4,096 呼出・5 秒・96B フレーム） |
| **`KRS1`（Checkpoint / Pause / Resume）** | `[設計提案/:proposed]` | 協調的 Safepoint 通知、型付き継続フレーム送出、異種 ISA 復元フレーム投入、`:cid/sandbox-checkpoint` 発行 |
| **`KHT1`（Green-Cross HTTP Broker）** | `[設計提案/:proposed]` | 既定 `egress-off` のもとで審査済み FQDN/HTTP メソッドのみを許可し、ホスト側で Credential Card（`ADR-0093`）ヘッダを注入する HTTP 仲介 |
| **`KMC1`（MCP / OSDK Tool Broker）** | `[設計提案/:proposed]` | ゲストから型付き MCP ツール呼出しおよび Palantir OSDK Query/Action（`VALIDATE_ONLY -> VALIDATE_AND_EXECUTE`）を要求するブローカ |
| **`KSB1`（Bounded Child Sandbox Delegation）** | `[設計提案/:proposed]` | Tier 0 から縮小権限の Tier 0 子フォークまたは Tier 1（Awai OS Cuttlefish on `gad`）タスクへ有界委任するプロトコル |

### 5.3 Amu コンパイラ・シードへの具体的拡張点 `[設計提案/:proposed]`

検証済みの [`kotoba-lang/amu/seed/`](https://github.com/kotoba-lang/amu/tree/main/seed) 構成に対し、必要な最小限の変更点をファイル単位で固定する:

| Amu シードファイル（存在確認済み） | 拡張内容 `[設計提案/:proposed]` | 設計制約・不変条件 |
|---|---|---|
| [`seed/30-lower.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/30-lower.kotoba) | 既存の関数入口 `fuel` 検査（[`docs/lang/fuel-model.md`](./lang/fuel-model.md) §2）へ **協調的 Safepoint 検査を相乗り（piggyback）** させる。ホストがチェックポイント要求フラグを立てた際のみ遅い経路（unwind stub）へ分岐し、直進コード（straight-line code）には追加分岐を増やさない | 通常の純粋関数呼出の燃料課金ルール（関数入口 1 単位）と `payload-v2` DefCID を一切変更しない |
| [`seed/41-a64gen.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/41-a64gen.kotoba) & [`seed/70-x86_64-linux.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/70-x86_64-linux.kotoba) | 不変メタデータセクション **`.kotoba.safepoints`** を出力する。各 Safepoint ID に対してライブレジスタ／スタックスロットの型タグ（`i64`, `f64`, `ValueHandle`, `RegionRef`）を記述し、独立ターゲット検証器が機械語とセクションの整合性を検査する | 未検証の任意アドレスジャンプを禁止。復元スタブは検証済み Safepoint ID テーブル経由のみ許可 |
| [`seed/60-proj.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/60-proj.kotoba)（`pj-c4`） | マルチモジュール `KSL2` ロックプロジェクトの lowering に `AMU-LLM-REQUIREMENT-V1` 等の capability 要件伝播を統合する（[`native-llm-wire-v1.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-llm-wire-v1.md) に記された「Darwin project lowering requires its own integration」の解消） | 単一ソース `KSL1` と同一の要件ダイジェスト・署名検証規則を維持 |
| [`seed/macos-cli-resident.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/macos-cli-resident.kotoba) & [`seed/macos-cli-resident-provider.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/macos-cli-resident-provider.kotoba) | Linux `x86_64` / `aarch64` 向け常駐ランチャー・ブローカパリティ（`SO_PEERCRED` + `/proc/pid/exe` SHA-256 + `seccomp-bpf` + Landlock + cgroups v2）を追加し、`gad`（`x86_64`）と Mac mini（`aarch64`）両方で同一の `KRC1`/`KRO1`/`KRS1` を運用可能にする | Darwin 側の既存 `LOCAL_PEERTOKEN` + `csops_audittoken` 契約を無変更で維持 |

---

## §6. Warm Resident Pool（`FastSandboxPool`）と TOC+Dijkstra 制御

OpenSandbox の `Pool` 概念を Kotoba の無権限原則と結合し、**ゼロ権限ウォームプール（`FastSandboxPool`）** を設計する `[設計提案/:proposed]`。

### 6.1 ゼロ権限ウォームスロット（`Cap = ∅`）

1. **事前ウォーミング（Pre-Warm）:** プール内の常駐プロセスは、検証済み `W^X` バイナリと空の単調 `Handle` 表（`high-water-mark = 0`）を持った状態で待機するが、**起動時点の権限は厳密に空集合（`Cap = ∅`、オープン済み `FS35` セッションなし、`KLG1`/`KRC1` 未装着）** である。
2. **高速専門化（Specialize）:** `CreateSandbox` / `ResumeSession` / `ForkSession` 到着時、ブローカが空きスロットを選択し、(a) 5 方向交差済み `AdmissionCID` の束縛、(b) セッション専用 `0700` `FS35` ディレクトリの FD 3 装着、(c) `SandboxCheckpointCID` の再水和（該当時）を直列実行する。専門化レイテンシの実測値は現時点で `unknown`（ゲート G2 で測定）。
3. **世代上限・TTL 回収（Deterministic Eviction）:** Amu 常駐の世代上限（192 レコードまたは 5 分総時間 `[事実/正本契約]`）に達したプロセス、またはホスト拒否（`KRB1` kind 4）を経験したプロセスは再利用せず即座に終了・回収し、フレッシュな 128-bit 生成 ID で補充する。

### 6.2 TOC+Dijkstra 容量ゲートと異種 ISA 決定論的フォールバック

- **Splash Qwen4 統一メモリ保護:** `@itonami/series-app/work-control` OSDK および [`awai-vm-sandbox.mts`](https://github.com/cloud-itonami/itonami/blob/main/scripts/awai-vm-sandbox.mts) の既存ガード（`MIN_RECLAIMABLE_RAM_GIB = 1.0`, `MIN_FREE_STORAGE_GIB = 30` `[事実/正本契約]`）を Tier 0 プール入場条件にも適用し、16 GiB Mac mini 上のローカル推論プール（Splash Qwen4-35B-A3B）や `gad` の `/dev/shm` を圧迫しない。
- **異種 ISA ルーティング（`aarch64 <-> x86_64`）:** Mac mini 側の回収可能 RAM が 1.0 GiB を下回るかキューが飽和した場合、TOC+Dijkstra ルータは **`SandboxCheckpointCID` を Yataverse CAS 経由でベアメタル `gad`（`x86_64-linux`、89 GiB RAM）へ移送し、異種 ISA 再開（§4.3）** で処理を継続できる。これにより「特定ノードの枯渇＝エージェント停止」を防ぎつつ、無断のクラウドフォールバック（Green-Cross 違反）を完全に排除する。

---

## §7. `kotoba/oac/v1` S-Form オントロジーと Palantir OSDK 射影

### 7.1 正規 SSOT: `lang/fast-sandbox-ontology.kotoba`

[`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba) は [`docs/lang/ontology-as-code.md`](./lang/ontology-as-code.md)（`kotoba/oac/v1`）および [`lang/pure-form.ipldsch`](../lang/pure-form.ipldsch) に 100% 準拠する純粋 Kotoba S 式オントロジーである。

- **検証済み正規 DAG-CBOR 証跡（2026-12-14 実測 `[事実/正本契約]`）:**
  - モジュール名: `kotoba.fast-sandbox.ontology`
  - **DAG-CBOR CIDv1:** `bafyreihl6msmi6kz7bguugwkjqiknxwyiaspu7qdbq64apw63dey6jmsf4`
  - 正規 DAG-CBOR バイト長: `44,089` bytes
  - 宣言数: `101`（互いに素な型付き CID 5 種、Class 11 種、Property 58 種、Relation 11 種、Action 8 種、Fail-Closed Invariant 7 種、OSDK `.mts` Projection 1 種）
  - コメント・空白不変性: `true`
  - 既存 `lang/ontology-as-code.kotoba` および `payload-v2` DefCID への破壊的変更: **ゼロ**

### 7.2 8 つの OSDK ObjectType 入力と Kotoba S-Form クラス対応表

2026-12-14 比較入力で検討された 8 つの OSDK ObjectType を、Kotoba の `Data != Authority`・Incidence・Content-Addressing 原則に沿って 11 クラスへ精錬マッピングした:

| 入力 OSDK ObjectType 概念 | Kotoba `kotoba/oac/v1` Class (`lang/fast-sandbox-ontology.kotoba`) | Identity Kind（型付き CID / Keyword） | `cloud-itonami/itonami` OSDK 射影先 |
|---|---|---|---|
| `Sandbox` | `:fast-sandbox/Sandbox` + `:fast-sandbox/ExecutionPlane` | `:kotoba/Keyword` | `AgentSandboxContainer` + `RemoteContainerHost`（[`ADR-0007`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0007-agent-session-remote-vm-containers.md)） |
| `SandboxSession` | `:fast-sandbox/SandboxSession` | `:kotoba/Keyword`（`:turn-namespace-id` 保持） | `SyachiSession` <-> `AgentSandboxContainer` リンク |
| `SandboxSnapshot` | `:fast-sandbox/SandboxCheckpoint` | `:cid/sandbox-checkpoint` | OSDK Checkpoint ビュー（単一ヘッド射影） |
| `SandboxImage` | `:fast-sandbox/SandboxImage` | `:cid/source-lock`（+ `DefCID`） | `AgentSandboxContainer.imageRef`（`KSL2` 束縛） |
| `SandboxProcess` | `:fast-sandbox/SandboxProcess` | `:kotoba/Keyword`（揮発・非永続） | 実行時テレメトリ（チェックポイント非保存） |
| `SandboxPolicy` | `:fast-sandbox/SandboxPolicy` | `:cid/admission` | Green-Cross / `networkPolicy` / リソース上限 |
| `SandboxCredential` | `:fast-sandbox/CredentialCardGrant` | `:cid/credential-card-ref`（秘密本体なし） | Credential Card 参照（`ADR-0093`、生秘密禁止） |
| `SandboxArtifact` | `:fast-sandbox/SandboxArtifact` | `:cid/value` | Yataverse CAS 出力オブジェクト |
| （Kotoba 固有追加） | `:fast-sandbox/EffectJournalEntry` / `:fast-sandbox/EffectReceipt` | `:cid/effect-journal` / `:cid/execution-receipt` | 冪等再生台帳・因果監査レシート |

### 7.3 8 つの Kinetic Action と `:loss-declaration`

- **8 つの Action（全件 `:authority-source :host-grant-intersection`・`:receipt-required true`・`:modes #{:validate-only :validate-and-execute}` 必須）:**
  - `:fast-sandbox/CreateSandbox`, `:fast-sandbox/ExecuteTurn`, `:fast-sandbox/PauseSession`, `:fast-sandbox/ResumeSession`, `:fast-sandbox/ForkSession`, `:fast-sandbox/AdmitGrant`, `:fast-sandbox/RevokeGrant`, `:fast-sandbox/DestroySandbox`
- **決定論的 OSDK `.mts` 射影（`:fast-sandbox/osdk-mts-projection`）の明示的損失宣言（`:loss-declaration`）:**
  1. n 項 Incidence の `:roles` 対称性が有向 2 項 OSDK LinkType へ平坦化される。
  2. 不変 DAG（`SandboxCheckpoint` / `EffectJournalEntry` の分岐履歴）が単一ヘッドポインタの ObjectType ビューへ縮約される。
  3. 互いに素な型付き CID 種別（`:cid/sandbox-checkpoint`, `:cid/admission`, `:cid/source-lock`, `:cid/credential-card-ref`）は TypeScript 側ではブランド文字列として射影され、実際のバイトダイジェスト検証・CID 種別検査は Kotoba/Amu ホスト側が強制する。
  4. 5 方向ホストグラント交差・Green-Cross Egress 遮断・Darwin/Linux カーネル実体検証は生成 TypeScript クライアント型の外側の TCB に留まる。

---

## §8. 段階的実装ロードマップ（F0–F4）と反証可能ゲート（G1–G5）

### 8.1 段階的ロードマップ（F0–F4） `[設計提案/:proposed]`

| フェーズ | スコープ・主要成果物 | 主担当リポジトリ | 前提・現状 |
|---|---|---|---|
| **F0（現在地・確認済みベースライン）** | Darwin `arm64` resident v1（Amu PR [#1904](https://github.com/kotoba-lang/amu/pull/1904)/[#1907](https://github.com/kotoba-lang/amu/pull/1907)/[#1908](https://github.com/kotoba-lang/amu/pull/1908)）、AIUEOS `user-v2` CPL3、Awai OS Cuttlefish on `gad`（`ADR-0011`）、本設計書＆`lang/fast-sandbox-ontology.kotoba`（`KOTOBA-1041`） | `kotoba-lang/kotoba-lang`, `kotoba-lang/amu`, `cloud-itonami/itonami` | `[事実/正本契約]` 既存ベースライン＋本設計 PR で F0 完了 |
| **F1（Linux 常駐パリティ + `KSL2` `pj-c4`）** | `seed/macos-cli-resident*.kotoba` の Linux `x86_64`/`aarch64` パリティ（`SO_PEERCRED` + `/proc/pid/exe` SHA-256 + `seccomp-bpf`/Landlock）、`seed/60-proj.kotoba`（`pj-c4`）への `KSL2` capability 要件統合 | `kotoba-lang/amu` | 未着手（F0 完了後に着手） |
| **F2（Amu Safepoint + `KRS1` 異種 ISA 再開）** | `seed/30-lower.kotoba` の fuel 相乗り Safepoint、`seed/41-a64gen.kotoba` / `seed/70-x86_64-linux.kotoba` の `.kotoba.safepoints` 出力と独立検証器チェック、`KRS1` Pause/Resume 実装（`x86_64 <-> aarch64`） | `kotoba-lang/amu`, `kotoba-lang/kototama` | 未着手（F1 が前提） |
| **F3（`FastSandboxPool` + O(1) CoW Fork + `KHT1`/`KMC1`）** | ゼロ権限ウォームプール、O(1) CoW `ForkSession`（隔離子 `FS35`/`KRR1` 名前空間）、Green-Cross `KHT1` HTTP ブローカ、`KMC1` MCP/OSDK ブローカ、TOC+Dijkstra RAM ガード統合 | `kotoba-lang/amu`, `cloud-itonami/itonami` | 未着手（F2 が前提） |
| **F4（Tier 1 Awai OS Cuttlefish/`gad` ブリッジ + Tier 2 AIUEOS CPL3）** | Tier 0 からの `KSB1` 有界委任による `gad` 上 Awai OS Android 17 Cuttlefish / WebView 157 連携（`awai-vm-sandbox.mts` の `ADR-0011` 完全収束）、AIUEOS CPL3 RW チェックポイント領域＋512 KiB `AIUP` 再起動継続、OSDK `.mts` 自動射影パイプライン | `cloud-itonami/itonami`, `kotoba-lang/amu`, `network-awai/*` | 未着手（F3 が前提） |

### 8.2 反証可能資格化ゲート（Falsifiable Gates G1–G5）

すべてのゲートは「実際にコンパイル・署名・実行したネイティブ成果物と負例（拒否経路）とレシート」で合否を判定する（[`docs/adr/ADR-native-execution-domains.md`](./adr/ADR-native-execution-domains.md)）。全レイテンシ・容量は測定完了まで **`unknown`** を維持する。

| ゲート | 検証内容（正例＋必須負例） | 合格条件 | 現時点の計測値 |
|---|---|---|---|
| **G1: Linux Resident & Peer-Identity Parity（F1）** | `gad`（`x86_64-linux`）上で `KSL2` マルチモジュール常駐を実行し、`SO_PEERCRED` + `/proc/pid/exe` SHA-256 + `seccomp-bpf` + FDs 0–4 を検証。負例: 改ざんバイナリ・権限外 FD 継承・未許可 syscall が即座に fail-closed 拒否 | 正例全通過 + 負例全拒否 + 因果レシート一致 | `unknown`（未実装） |
| **G2: Cross-ISA Resume & Zero-Duplicate `KRR1` Replay（F2）** | `x86_64-linux`（`gad`）で途中実行 -> `KRS1` Pause -> `SandboxCheckpointCID` を Yataverse CAS 経由で `aarch64-darwin`（Mac mini）へ移送 -> Resume -> 完了（および逆方向）。負例: `KLR1` 確定済みターンに対する外部プロバイダ呼出回数が **厳密に 0 回**、`:unknown` ターンは自動再実行せず fail-closed | 両方向で同一の最終 `ValueCID`、プロバイダ重複呼出 0 件、fuel 残量厳密一致 | Pause/Resume ms: `unknown` |
| **G3: Fail-Closed Capability Revocation on Resume & Fork（F2–F3）** | 有効な `CredentialCardGrant` で Pause した後、`RevokeGrant` を実行して `ResumeSession` および `ForkSession` を試行。あわせてチェックポイント DAG へ生 Handle 番号やダミー秘密を混入させた改ざんブロックを投入 | 失効済みグラントでの Resume/Fork は 100% 拒否（`EffectReceipt` 記録）、改ざんチェックポイントは L0/L1 で拒否 | `unknown`（未実装） |
| **G4: O(1) CoW Fork Isolation & Warm Pool Stability（F3）** | 1 つの `SandboxCheckpointCID` から複数子セッションを並列 Fork。兄弟ブランチが同一の論理ステップを実行しても `FS35`/`KRR1` ターン名前空間が衝突しないこと、192 世代上限到達時にリークなくプロセス回収されること、Splash RAM ガード（`>= 1.0 GiB`）超過時に `gad` へ安全退避することを確認 | 兄弟間状態汚染 0 件、世代リーク 0 件、メモリ圧迫時の決定論的退避確認 | Fork ms / 追加バイト数: `unknown` |
| **G5: Dual-Plane Boundary & OSDK Round-Trip（F4）** | Tier 0 から `KSB1` で Tier 1（`gad` 上の Awai OS Android 17 Cuttlefish / WebView 157、`mounts: []`, `--network=none`）へブラウザタスクを委任し、結果 `SandboxArtifact`（`ValueCID`）を回収。`lang/fast-sandbox-ontology.kotoba` から射影した OSDK `.mts` が `tsc --strict` 0 エラーかつ `VALIDATE_ONLY -> VALIDATE_AND_EXECUTE` 整合を通過 | `hostMountsCount === 0`, `macosWorktreesCreated === 0`, `egress-off` 強制、OSDK `tsc --strict` 0 エラー | E2E ms: `unknown` |

---

## §9. 参照・契約リンク（全パス検証済み）

- 比較リサーチ（本設計の対文書）: [`docs/fast-sandbox-research-20261214.ja.md`](./fast-sandbox-research-20261214.ja.md)
- 正規 S-form オントロジー: [`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba)（DAG-CBOR CIDv1: `bafyreihl6msmi6kz7bguugwkjqiknxwyiaspu7qdbq64apw63dey6jmsf4`）
- Kotoba 側正本:
  - [`docs/lang/ontology-as-code.md`](./lang/ontology-as-code.md) / [`lang/ontology-as-code.kotoba`](../lang/ontology-as-code.kotoba) / [`lang/pure-form.ipldsch`](../lang/pure-form.ipldsch)
  - [`docs/kotoba-lisp-machine-design.ja.md`](./kotoba-lisp-machine-design.ja.md) / [`docs/stack-architecture-target-neutral.ja.md`](./stack-architecture-target-neutral.ja.md)
  - [`docs/adr/ADR-kotoba-cid-handle-cap-runtime.md`](./adr/ADR-kotoba-cid-handle-cap-runtime.md) / [`docs/adr/ADR-native-execution-domains.md`](./adr/ADR-native-execution-domains.md) / [`docs/adr/ADR-kotoba-amu-selfhost-only.md`](./adr/ADR-kotoba-amu-selfhost-only.md)
  - [`docs/lang/fuel-model.md`](./lang/fuel-model.md) / [`lang/limits.edn`](../lang/limits.edn) / [`docs/native-lease-transport.md`](./native-lease-transport.md) / [`docs/lang/incidence.md`](./lang/incidence.md)
- Amu 側一次契約（`kotoba-lang/amu`）:
  - [`docs/native-llm-wire-v1.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-llm-wire-v1.md)
  - [`docs/darwin-resident-provider-transport.md`](https://github.com/kotoba-lang/amu/blob/main/docs/darwin-resident-provider-transport.md)
  - [`docs/native-public-entry.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-public-entry.md)
  - [`docs/aiueos-user-v2-goal-abi.md`](https://github.com/kotoba-lang/amu/blob/main/docs/aiueos-user-v2-goal-abi.md)
  - [`docs/adr/0198-t83-ops-capability-catalog-wire-ids-19-23.md`](https://github.com/kotoba-lang/amu/blob/main/docs/adr/0198-t83-ops-capability-catalog-wire-ids-19-23.md)
  - [`seed/30-lower.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/30-lower.kotoba) / [`seed/41-a64gen.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/41-a64gen.kotoba) / [`seed/60-proj.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/60-proj.kotoba) / [`seed/70-x86_64-linux.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/70-x86_64-linux.kotoba) / [`seed/macos-cli-resident.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/macos-cli-resident.kotoba) / [`seed/macos-cli-resident-provider.kotoba`](https://github.com/kotoba-lang/amu/blob/main/seed/macos-cli-resident-provider.kotoba)
- Itonami / Awai 側一次契約（`cloud-itonami/itonami`）:
  - [`docs/adr/ADR-0002-green-cross-security-and-credential-cards.md`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0002-green-cross-security-and-credential-cards.md)
  - [`docs/adr/ADR-0007-agent-session-remote-vm-containers.md`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0007-agent-session-remote-vm-containers.md)
  - [`docs/adr/ADR-0011-android-os-only-vm-execution-plane.md`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md)
  - [`scripts/awai-vm-sandbox.mts`](https://github.com/cloud-itonami/itonami/blob/main/scripts/awai-vm-sandbox.mts)
