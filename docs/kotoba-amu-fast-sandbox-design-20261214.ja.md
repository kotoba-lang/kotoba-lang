# Kotoba / Amu Selfhost Fast Sandbox 設計仕様（`:kotoba.fast-sandbox/v1`）

- **Status:** **Wave 1 実装・G1–G5 ゲート実測完了（F0–F4 基盤実証済み / Tier 2 & 凍結シード内 Safepoint は `future`）** · 2026-12-14。本設計書は `:kotoba.fast-sandbox/v1` の規範設計と、Track A（[`kotoba-lang#949`](https://github.com/kotoba-lang/kotoba-lang/pull/949)）・Track B（[`amu#1924`](https://github.com/kotoba-lang/amu/pull/1924)）・Track C（[`itonami#78`](https://github.com/cloud-itonami/itonami/pull/78)）の `main` マージ済み一次証跡を統合したものである。直接実測した項目のみを一次レシート・サンプル数 `n`・ハードウェア明記で記録し、未実装項目（Tier 2 AIUEOS 汎用 RW スロット、凍結 `seed/FULL-MANIFEST` 内コンパイラ挿入 `.kotoba.safepoints`）は `future`、ベンダー横断同一ハードウェア p95 比較は `unknown` のまま維持する。
- **Tracking:** Linear [`KOTOBA-1041`](https://linear.app/kotobalabs/issue/KOTOBA-1041)（配下: `KOTOBA-1042` / `KOTOBA-1043` / `KOTOBA-1044`）
- **Companion Artifacts:**
  - 統合実測証跡（F0–F4 / G1–G5）: [`docs/evidence/fast-sandbox-20261214/README.md`](./evidence/fast-sandbox-20261214/README.md) · 機械可読バンドル [`consolidated-receipt.json`](./evidence/fast-sandbox-20261214/consolidated-receipt.json) · [`SHA256SUMS.txt`](./evidence/fast-sandbox-20261214/SHA256SUMS.txt)
  - 比較リサーチ: [`docs/fast-sandbox-research-20261214.ja.md`](./fast-sandbox-research-20261214.ja.md)（OpenSandbox vs Cloudflare Sandbox の 10 軸分析・5 層分離モデル・Firecracker 生 RAM ダンプの 4 つの構造的弱点）
  - 正規 S-form オントロジー（`kotoba/oac/v1`）: [`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba)
    - **検証済み正規 DAG-CBOR CIDv1:** `bafyreihl6msmi6kz7bguugwkjqiknxwyiaspu7qdbq64apw63dey6jmsf4`（`44,089` bytes、`101` 宣言、SHA-256 `c8cf2adf7dc93ef9975f4cd671f869f709853c0b0b75a873e833caab9ea81603`、コメント・空白不変性 `true`、`bb scripts/check-ontology-as-code-conformance.bb` `19/19 PASS`、`bb scripts/check-fast-sandbox-conformance.bb` `18/18 PASS`）

> **証拠タグ凡例（Mandatory Epistemic Legend）**
> - `[事実/正本契約]` — `kotoba-lang/kotoba-lang`・`kotoba-lang/amu`・`cloud-itonami/itonami` の実ファイル・契約・PR で確認済みの現状。
> - `[実測証跡/G1–G5 PASS]` — Wave 1 PR（`kotoba-lang#949`, `amu#1924`, `itonami#78`）で実際にビルド・実行・CI 通過し、[`docs/evidence/fast-sandbox-20261214/consolidated-receipt.json`](./evidence/fast-sandbox-20261214/consolidated-receipt.json) に固定された一次実測値。
> - `[設計提案/:proposed]` / `future` — 将来フェーズ向け設計提案・未実装拡張（Tier 2 AIUEOS 汎用 RW スロット、凍結 `seed/FULL-MANIFEST` 内コンパイラ挿入 `.kotoba.safepoints` 等）。
> - `[外部公開仕様/入力比較]` — 比較対象（OpenSandbox / Cloudflare Sandbox）の公開仕様に基づく対比。
> - `unknown` — 同一条件・実機で未測定の数値（例: ベンダー横断同一ハードウェア・同一イメージ p95 ベンチマーク）。

---

## §1. 設計目的・非主張（Goals / Non-Goals / Scope Boundary）

### 1.1 設計目的（Goals）

1. **Kotoba / Amu selfhost で「Fast Sandbox 相当の UX（即時起動・構造化チェックポイント休止・異種 ISA 再開・O(1) CoW 分岐・Warm Pool）」を実現する設計を確立する。**
2. **Firecracker 生 RAM ダンプの 4 弱点（ISA 固定・権限再検証不能・数百 MB〜数 GB の肥大化・Bare-metal KVM 必須）を回避**し、[`docs/kotoba-lisp-machine-design.ja.md`](./kotoba-lisp-machine-design.ja.md) §5.1 の Lisp Machine Image 契約と [`docs/adr/ADR-kotoba-cid-handle-cap-runtime.md`](./adr/ADR-kotoba-cid-handle-cap-runtime.md) の 3 識別子分離（`ValueCID` / `Handle` / `Cap`）に整合する **構造化 DAG-CBOR チェックポイント（`KRS1`）** を定義する。
3. **2-Plane + 3-Tier 実行モデル**により、能力安全な Kotoba 計算（Tier 0: Amu selfhost native）と、ブラウザ（WebView 157）・Android アプリ・未信頼外部バイナリ（Tier 1: Awai OS Android 17 Cuttlefish on ベアメタル KVM `gad`）およびベアメタル C-free Enclave（Tier 2: AIUEOS CPL3）を厳格に分離する。
4. **Pure Kotoba S-form オントロジー（`kotoba/oac/v1`）** を制御プレーンの正規 SSOT（[`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba)）とし、Palantir OSDK `.mts`（`RemoteContainerHost` / `AgentSandboxContainer`）への決定論的射影と明示的 `:loss-declaration` を固定する。

### 1.2 非主張・スコープ境界（Non-Goals & Hard Boundaries）

- **資格境界の誠実な分離:** [`docs/stack-architecture.md`](./stack-architecture.md) および [`docs/kotoba-lisp-machine-design.ja.md`](./kotoba-lisp-machine-design.ja.md) §7 の姿勢を継承し、Wave 1 で実測・合格した範囲（Track A `kotoba-lang#949` の Amu ネイティブコア＋OaC 適合性、Track B `amu#1924` の G1 Linux 常駐隔離＋G2 双方向 `KRS1` 異種 ISA 再開、Track C `itonami#78` の G3–G5 OSDK 射影・Warm Pool・実機 `gad` Android 17 `KSB1` 委任）と、未実装の将来作業（Tier 2 AIUEOS 汎用 RW チェックポイントスロット、凍結 `seed/FULL-MANIFEST` 内のコンパイラ挿入 `.kotoba.safepoints`）および未測定比較（ベンダー横断同一ハードウェア p95 ベンチマーク = `unknown`）を厳格に区別する。
- **`AWAI-60` と Itonami 運用本体の分離:** `AWAI-60`（Kotoba/Amu selfhost ネイティブ kexe 証明）はコンパイラ／ゲスト側の独立マイルストーンであり、Itonami の運用シェル／ランタイム制御と混同しない。
- **Android OS 専用 VM 原則（`ADR-0011`）:** Awai / Itonami の VM 実行プレーンは [`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md) に従い **Android OS（Awai OS / Android 17 Cuttlefish, `awai-vm-android`）＋ベアメタル KVM `gad`（`100.82.98.110`）** のみを前提とし、廃止済みの Linux Lima ゲスト VM（`awai-vm-linux` / Xvfb `:99` / noVNC `:18496`）前提は持ち込まない。
  - `[実測証跡/G1–G5 PASS]` Track C（[`cloud-itonami/itonami#78`](https://github.com/cloud-itonami/itonami/pull/78)）の G5 実機ゲートで、廃止済み Linux VM 経路の fail-closed 拒否（`retiredLinuxVmRefusedFailClosed: true`）と、`gad` 上 Android 17 Cuttlefish / WebView `157.0.8103.78` への `KSB1` 委任（`hostMountsCount: 0`, `macosWorktreesCreated: 0`, `networkPolicy: egress-off`）を検証済み。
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
| **Tier 0 (`:profile/kotoba-amu-fast-sandbox-v1`, Plane A)** | 検査済み `.kotoba` / `KSL2` プログラム、エージェント micro-turn、OSDK/MCP 呼出し、`wire 11` LLM ターン | Ring 1（Amu ゼロ syscall・独立検証器・`W^X`）+ Ring 2（プロセス外ブローカ・`AF_UNIX`・CDHash/exe ピン）。**KVM 不要** | 構造化 DAG-CBOR `SandboxCheckpoint`（`KRS1`, 実測 `268` B） | **可**（`aarch64 <-> x86_64` 実測 `5/5` 両方向一致） | `[実測証跡/G1–G5 PASS]` Darwin `arm64` resident v1（`amu#1904/#1907/#1908`）に加え、Track A（[`kotoba-lang#949`](https://github.com/kotoba-lang/kotoba-lang/pull/949), `fast_sandbox.kotoba` `138` assertions）および Track B（[`amu#1924`](https://github.com/kotoba-lang/amu/pull/1924), G1 Linux `x86_64` 常駐隔離 PASS + G2 双方向 `KRS1` 異種 ISA 再開 PASS）が `main` 統合済み。凍結 `seed/FULL-MANIFEST` 内コンパイラ挿入 `.kotoba.safepoints` は `future` |
| **Tier 1 (`:profile/awai-vm-foreign-sandbox-v1`, Plane B)** | WebView 157・ブラウザ自動操作・Android アプリ・未検証サードパーティバイナリ・Python/JS 外部ツール | Ring 3（ベアメタル KVM `gad` `100.82.98.110` 上の **Awai OS Android 17 Cuttlefish** / `crosvm` + Vulkan GPU、[`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md)）。`mounts: []`, `hostMountsCount = 0`, `macosWorktreesCreated = 0`, `--network=none` 既定 | セッション外出し状態（Kotoba FS / Yataverse CAS）+ VM 側スナップショット補助（`AWAI-297`） | 不可（VM イメージは ISA 固有。永続データは CAS で可搬） | `[実測証跡/G1–G5 PASS]` `gad` 上の Awai OS Android 17 Cuttlefish（SDK `37`, WebView `157.0.8103.78`）に対する `KSB1` 実機委任（`254.169 ms`, `475` B artifact, OSDK `VALIDATE_ONLY -> VALIDATE_AND_EXECUTE`）が Track C（[`itonami#78`](https://github.com/cloud-itonami/itonami/pull/78)）G5 で PASS |
| **Tier 2 (`:profile/aiueos-baremetal-sandbox-v1`)** | ベアメタル C-free Enclave 計算（高保証カーネル連携・再起動跨ぎスロット実行） | Ring 3（AIUEOS Ring 0 / CPL3 `ValueRuntime`、[`aiueos-user-v2-goal-abi.md`](https://github.com/kotoba-lang/amu/blob/main/docs/aiueos-user-v2-goal-abi.md)） | 境界付き RW チェックポイント領域（`0x221000` 拡張）+ 512 KiB `AIUP` スロット永続化 | 構造化出力を CAS 経由で Tier 0 へ引継ぎ可 | `[事実/正本契約]` `x86_64-aiueos-user-v2`（固定 digest・64B Goal 入力・`kernel-load-u32`）まで確認済み。汎用 RW チェックポイント領域・512 KiB `AIUP` スロット統合は **`future`** |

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
| **Ring 1: プロセス内（In-Process Verified Machine Code）** | Amu セルフホスト生成のゼロ syscall 機械語、独立ターゲット検証器、境界検査付き固定領域読取（`kernel-load-u32` / `KOTOBA-999` 系）、`W^X`（`RW -> RX` ページ切替）、有界 `fuel` / `cells` / `bytes` / `frames`（[`lang/limits.edn`](../lang/limits.edn)） | `[実測証跡/G1–G5 PASS]` Amu コンパイラ・verifier・燃料モデルに加え、Track B（[`amu#1924`](https://github.com/kotoba-lang/amu/pull/1924)）の追加ランタイム（`seed/runtime/fast-sandbox-wire.kotoba` + `seed/tests/fast-sandbox-resident.kotoba`）で F2 `KRS1` Safepoint (`safepoint_id: 5`, `268` B) を両 ISA で実証。<br>`[future]` 凍結 `seed/FULL-MANIFEST` 内コンパイラ挿入 `.kotoba.safepoints` メタデータ検証は将来フェーズ |
| **Ring 2: プロセス外ブローカ（Out-of-Process Resident Broker）** | プライベート無名 `AF_UNIX` ストリームペアと **FDs 0–4 のみ** の最小記述子セット。**Darwin:** `LOCAL_PEERTOKEN` + 2 回の `csops_audittoken`（PID + pidversion 一致、`CS_VALID` 必須、埋め込み 40 桁 hex CDHash ピン一致、[`darwin-resident-provider-transport.md`](https://github.com/kotoba-lang/amu/blob/main/docs/darwin-resident-provider-transport.md)）。**Linux:** `SO_PEERCRED` + `/proc/pid/exe` SHA-256 + `seccomp-bpf` + Landlock + cgroups v2。**Green-Cross (`ADR-2608130100`):** 既定 `egress-off`、明示レビュー済み FQDN/method 許可表のみ。**Credential Cards (`ADR-0093`):** ホスト所有バッファ上でのみ資格情報を注入しゲストアリーナへ一切渡さない | `[実測証跡/G1–G5 PASS]` Darwin `arm64` resident（`amu#1904/#1907/#1908`）に加え、Track B（[`amu#1924`](https://github.com/kotoba-lang/amu/pull/1924), G1 PASS）で `gad` `x86_64-linux` 常駐隔離（`SO_PEERCRED`, `/proc/pid/exe` SHA-256, `open_fds: [0,1,2,3]`, `NoNewPrivs: 1`, `Seccomp: 2`, `4/4` 負例拒否）および Track C（[`itonami#78`](https://github.com/cloud-itonami/itonami/pull/78), G3 PASS）で `100/100` 失効・生 Handle・秘密 fail-closed を実証 |
| **Ring 3: ハードウェア / ハイパーバイザ隔離（Hardware Enclave）** | **Tier 1:** ベアメタル KVM `gad`（`100.82.98.110`）上の **Awai OS（Android 17 Cuttlefish / `crosvm` + Vulkan）**、`mounts: []`、`--network=none` 既定。<br>**Tier 2:** AIUEOS Ring 0 / CPL3（`x86_64-aiueos-user-v2`、RX `0x220000` / RW `0x221000`） | `[実測証跡/G1–G5 PASS]` Track C（[`itonami#78`](https://github.com/cloud-itonami/itonami/pull/78), G5 PASS）で Tier 0 から `gad` Android 17 Cuttlefish への有界 `KSB1` 委任と統一レシート連結を実機検証済み。<br>`[future]` Tier 2 AIUEOS 汎用 RW チェックポイントスロット統合は将来フェーズ |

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
| **`KRS1`（Checkpoint / Pause / Resume）** | `[実測証跡/G1–G5 PASS]` Track B（[`amu#1924`](https://github.com/kotoba-lang/amu/pull/1924), G2 PASS） | 協調的 Safepoint (`safepoint_id: 5`)、型付き継続フレーム送出（`268` B）、異種 ISA 復元フレーム投入（`gad x86_64-linux <-> 21mbp aarch64-macos`, `5/5` 両方向一致・`18/18` 負例拒否） |
| **`KHT1`（Green-Cross HTTP Broker）** | `[設計提案/:proposed]` / 制御プレーン整合 | 既定 `egress-off` のもとで審査済み FQDN/HTTP メソッドのみを許可し、ホスト側で Credential Card（`ADR-0093`）ヘッダを注入する HTTP 仲介 |
| **`KMC1`（MCP / OSDK Tool Broker）** | `[実測証跡/G1–G5 PASS]` Track C（[`itonami#78`](https://github.com/cloud-itonami/itonami/pull/78)） | ゲストから型付き MCP ツール呼出しおよび Palantir OSDK Query/Action（`VALIDATE_ONLY -> VALIDATE_AND_EXECUTE`, `78 ObjectTypes / 59 LinkTypes / 107 ActionTypes` 整合）を要求するブローカ |
| **`KSB1`（Bounded Child Sandbox Delegation）** | `[実測証跡/G1–G5 PASS]` Track C（[`itonami#78`](https://github.com/cloud-itonami/itonami/pull/78), G5 PASS） | Tier 0 から縮小権限の Tier 0 子フォークまたは Tier 1（`gad` 上 Awai OS Android 17 Cuttlefish / WebView `157.0.8103.78`, `254.169 ms`）タスクへ有界委任するプロトコル |

### 5.3 Amu コンパイラ・シードへの具体的拡張点（Wave 1 追加実証 vs 凍結シード `future`）

Track B（[`kotoba-lang/amu#1924`](https://github.com/kotoba-lang/amu/pull/1924)）では、既存の凍結済み `seed/FULL-MANIFEST`（`F1=F2` ピン）および Darwin 常駐ピンを無変更に保ちつつ、追加ランタイム `seed/runtime/fast-sandbox-wire.kotoba`・`seed/tests/fast-sandbox-resident.kotoba`・`scripts/seed/check-fast-sandbox-cross-isa.py` で F1 Linux 常駐隔離（G1）および F2 双方向 `KRS1` 異種 ISA 再開（G2）を実証した `[実測証跡/G1–G5 PASS]`。凍結シード内のコンパイラ自動挿入 `.kotoba.safepoints` 統合は引き続き `future` として以下に保持する:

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
2. **高速専門化（Specialize）:** `CreateSandbox` / `ResumeSession` / `ForkSession` 到着時、ブローカが空きスロットを選択し、(a) 5 方向交差済み `AdmissionCID` の束縛、(b) セッション専用 `0700` `FS35` ディレクトリの FD 3 装着、(c) `SandboxCheckpointCID` の再水和（該当時）を直列実行する。`[実測証跡/G1–G5 PASS]` Track C（[`itonami#78`](https://github.com/cloud-itonami/itonami/pull/78), G4）における `FastSandboxPool` 制御プレーン実測は `createLatency` `p50 0.0339 ms` / `p95 0.0408 ms`（`n=25`）、`pauseLatency` `p50 0.0387 ms` / `p95 0.0448 ms`（`n=25`）、`forkLatency` `p50 0.0447 ms` / `p95 0.0586 ms`（`n=50`）、`revocationCheckLatency` `p50 0.0743 ms` / `p95 0.1464 ms`（`n=25`, G3）。また Track B（[`amu#1924`](https://github.com/kotoba-lang/amu/pull/1924), G1–G2）の Amu 実プロセス実測は `gad` Linux 常駐ウォームターン `p50 0.872 ms` / `p95 1.265 ms`（`n=10`）、Linux コールド起動 `p50 1.403 ms` / `p95 2.154 ms`（`n=5`）、Darwin `21mbp` コールド起動 `p50 2.97 ms` / `p95 112.425 ms`（`n=5`, 初回 codesign `139.762 ms`・2 回目以降 `2.687–3.077 ms`）。
3. **世代上限・TTL 回収（Deterministic Eviction）:** Amu 常駐の世代上限（192 レコードまたは 5 分総時間 `[事実/正本契約]`）に達したプロセス、またはホスト拒否（`KRB1` kind 4）を経験したプロセスは再利用せず即座に終了・回収し、フレッシュな 128-bit 生成 ID で補充する。

### 6.2 TOC+Dijkstra 容量ゲートと異種 ISA 決定論的フォールバック

- **Splash Qwen4 統一メモリ保護:** `@itonami/series-app/work-control` OSDK および [`awai-vm-sandbox.mts`](https://github.com/cloud-itonami/itonami/blob/main/scripts/awai-vm-sandbox.mts) の既存ガード（`MIN_RECLAIMABLE_RAM_GIB = 1.0`, `MIN_FREE_STORAGE_GIB = 30` `[事実/正本契約]`）を Tier 0 プール入場条件にも適用し、16 GiB Mac mini 上のローカル推論プール（Splash Qwen4-35B-A3B）や `gad` の `/dev/shm` を圧迫しない。
- **異種 ISA ルーティング（`aarch64 <-> x86_64`）:** Mac mini 側の回収可能 RAM が 1.0 GiB を下回るかキューが飽和した場合、TOC+Dijkstra ルータは **`SandboxCheckpointCID` を Yataverse CAS 経由でベアメタル `gad`（`x86_64-linux`、89 GiB RAM）へ移送し、異種 ISA 再開（§4.3）** で処理を継続できる。これにより「特定ノードの枯渇＝エージェント停止」を防ぎつつ、無断のクラウドフォールバック（Green-Cross 違反）を完全に排除する。

---

## §7. `kotoba/oac/v1` S-Form オントロジーと Palantir OSDK 射影

### 7.1 正規 SSOT: `lang/fast-sandbox-ontology.kotoba`

[`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba) は [`docs/lang/ontology-as-code.md`](./lang/ontology-as-code.md)（`kotoba/oac/v1`）および [`lang/pure-form.ipldsch`](../lang/pure-form.ipldsch) に 100% 準拠する純粋 Kotoba S 式オントロジーである。

- **検証済み正規 DAG-CBOR 証跡（2026-12-14 実測 `[事実/正本契約]`・`[実測証跡/G1–G5 PASS]`）:**
  - モジュール名: `kotoba.fast-sandbox.ontology`
  - ソース SHA-256: `c8cf2adf7dc93ef9975f4cd671f869f709853c0b0b75a873e833caab9ea81603`
  - **DAG-CBOR CIDv1:** `bafyreihl6msmi6kz7bguugwkjqiknxwyiaspu7qdbq64apw63dey6jmsf4`
  - 正規 DAG-CBOR バイト長: `44,089` bytes
  - 宣言数: `101`（互いに素な型付き CID 5 種、Class 11 種、Property 58 種、Relation 11 種、Action 8 種、Fail-Closed Invariant 7 種、OSDK `.mts` Projection 1 種）
  - コメント・空白不変性: `true`
  - 適合性ゲート: `bb scripts/check-ontology-as-code-conformance.bb check` `19/19 PASS`、`bb scripts/check-fast-sandbox-conformance.bb check` `18/18 PASS`（Track A [`kotoba-lang#949`](https://github.com/kotoba-lang/kotoba-lang/pull/949), 正例 `2`・負例 `9` フィクスチャ）、`scripts/native_check.py` `6/6` Amu suites `ok/0`（`fast_sandbox_test.kotoba` `138` assertions）
  - OSDK `.mts` 射影整合（Track C [`itonami#78`](https://github.com/cloud-itonami/itonami/pull/78)）: `driftDetected: false`、生成出力 SHA-256 `318ba8d4c763524cde81434b0473f003c9ac80ee6b6f3eef176eb323af98edd1`、Itonami 全 OSDK 整合 `78 ObjectTypes / 59 LinkTypes / 107 ActionTypes`（TS + Rust）、`tsc --noEmit` 0 errors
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

### 8.1 段階的ロードマップ（F0–F4）実績と残余 `future` スコープ

統合一次レシート: [`docs/evidence/fast-sandbox-20261214/README.md`](./evidence/fast-sandbox-20261214/README.md) · [`consolidated-receipt.json`](./evidence/fast-sandbox-20261214/consolidated-receipt.json)

| フェーズ | スコープ・主要成果物 | 主担当リポジトリ / PR / Merge SHA | ステータス（2026-12-14） |
|---|---|---|---|
| **F0（設計＆OaC ベースライン）** | Darwin `arm64` resident v1（`amu#1904/#1907/#1908`）、AIUEOS `user-v2` CPL3、Awai OS Cuttlefish on `gad`（`ADR-0011`）、本設計書＆`lang/fast-sandbox-ontology.kotoba`（`KOTOBA-1041`） | `kotoba-lang/kotoba-lang` [#946](https://github.com/kotoba-lang/kotoba-lang/pull/946) (`59d2a76f73aa6b656300e7e5b80a0c44c05ca209`) | **PASS**（CI `4/4` green） |
| **Track A（Amu Native Core & OaC Conformance）** | `native/src/kotoba/lang/fast_sandbox.kotoba`、`native/test/kotoba/lang/fast_sandbox_test.kotoba`（`138` assertions）、`scripts/check-fast-sandbox-conformance.bb`、`11` フィクスチャ（正例 `2`・負例 `9`）（`KOTOBA-1042`） | `kotoba-lang/kotoba-lang` [#949](https://github.com/kotoba-lang/kotoba-lang/pull/949) (`bab40e59b4c716cfe35fe4448f061bf054d317d4`) | **PASS**（Amu `6/6 ok/0`, OaC `19/19`, FS `18/18`, CI `4/4`） |
| **F1（Linux 常駐パリティ・G1）** | `gad` `x86_64-linux` 静的 ELF 常駐ランタイム・`SO_PEERCRED` + `/proc/pid/exe` SHA-256 + `NoNewPrivs=1` + `Seccomp=2` + FDs `[0,1,2,3]` + `4/4` 負例拒否（`KOTOBA-1043`） | `kotoba-lang/amu` [#1924](https://github.com/kotoba-lang/amu/pull/1924) (`6eb6ccc07709f8d3c95a6bfcecba23ba7c9c4890`) | **PASS**（G1 PASS · `selfhost-native` `26/26` & `mac-selfhost-aiueos` 通過） |
| **F2（`KRS1` Safepoint & 異種 ISA 再開・G2）** | 追加ランタイム（`seed/runtime/fast-sandbox-wire.kotoba` + `seed/tests/fast-sandbox-resident.kotoba`）による双方向 `KRS1` Pause/Resume（`gad x86_64-linux <-> 21mbp aarch64-macos`, `268` B, `5/5` 両方向一致, `18/18` 負例拒否）（`KOTOBA-1043`） | `kotoba-lang/amu` [#1924](https://github.com/kotoba-lang/amu/pull/1924) (`6eb6ccc07709f8d3c95a6bfcecba23ba7c9c4890`) | **PASS**（Wave 1 追加ランタイムで G2 PASS。凍結 `seed/FULL-MANIFEST` 内コンパイラ挿入 `.kotoba.safepoints` は **`future`**） |
| **F3（`FastSandboxPool` + O(1) CoW Fork + OSDK 射影・G3–G4）** | OaC -> OSDK `.mts` 射影（0 drift, `78 ObjectTypes / 59 LinkTypes / 107 ActionTypes` TS+Rust）、ゼロ権限ウォームプール、O(1) CoW `ForkSession`（衝突 `0`・漏洩 `0`）、失効/生 Handle/秘密 `100/100` fail-closed、Splash RAM ガード `gad` 退避（`KOTOBA-1044`） | `cloud-itonami/itonami` [#78](https://github.com/cloud-itonami/itonami/pull/78) (`e06773d777c588e551c5ef66e50968fe05ddb2d4`) | **PASS**（G3/G4 PASS · Vitest `146/146` files / `862/862` tests · `ci:osdk-gate` `9/9`） |
| **F4（Tier 1 Awai OS Cuttlefish/`gad` `KSB1` ブリッジ・G5 + Tier 2 AIUEOS）** | Tier 0 -> `KSB1` -> 実機 `gad` Awai OS Android 17 Cuttlefish / WebView `157.0.8103.78`（`mounts: []`, `egress-off`, `254.169 ms`, OSDK `VALIDATE_ONLY -> VALIDATE_AND_EXECUTE`, `retiredLinuxVmRefusedFailClosed: true`）（`KOTOBA-1044`） | `cloud-itonami/itonami` [#78](https://github.com/cloud-itonami/itonami/pull/78) (`e06773d777c588e551c5ef66e50968fe05ddb2d4`) | **Tier 1 G5 PASS** · **Tier 2 AIUEOS 汎用 RW チェックポイントスロットは `future`** |

### 8.2 反証可能資格化ゲート（Falsifiable Gates G1–G5）実測結果

すべてのゲートは実際にコンパイル・署名・実行したネイティブ成果物・負例拒否・因果レシートで判定済み（詳細 JSON/SHA-256: [`docs/evidence/fast-sandbox-20261214/README.md`](./evidence/fast-sandbox-20261214/README.md)）。

| ゲート | 判定 | 検証内容・一次証跡 | 実測値（サンプル数 `n`・ハードウェア明記） |
|---|---|---|---|
| **G1: Linux Resident & Peer-Identity Parity（F1, `amu#1924`）** | **PASS** | `gad` (`x86_64-linux`, `/dev/shm/amu-fs-2675654`) 静的 ELF `553,472` B (`e5905dc5...`, compile `526.922 ms`)。`SO_PEERCRED` (`pid 2675688, uid 0, gid 0`), `/proc/pid/exe` SHA-256 一致, `open_fds: [0,1,2,3]`, `NoNewPrivs: 1`, `Seccomp: 2`, `Seccomp_filters: 1`, `pong: "PONG\|isa=1"`, `selftest: "selftest:ok"`, `fs35_escape_refused: "escape:refused"`。負例 **`4/4` 拒否**（改ざんバイナリ `237349d9...`・余剰 FD `7`・`amu-sandbox-probe` `exit=120` `SIGSYS`/BPF `-31`・失効グラント／未知ターン `provider_calls: 0`）。`gad` ルート書込 `0` B | `cold_start_x86_64_linux` (`n=5`): `p50 1.403 ms` / `p95 2.154 ms` (`min 1.177`, `max 2.296`)<br>`warm_turn_x86_64_linux_resident` (`n=10`): `p50 0.872 ms` / `p95 1.265 ms` (`min 0.841`, `max 1.584`)<br>`cold_start_aarch64_macos` (`21mbp`, `n=5`): `p50 2.97 ms` / `p95 112.425 ms`（初回 codesign `139.762 ms`, ウォーム `2.687–3.077 ms`） |
| **G2: Cross-ISA Resume & Zero-Duplicate `KRR1` Replay（F2, `amu#1924`）** | **PASS** | `gad` (`x86_64-linux`) ↔ `21mbp` (`macOS-26.4-arm64`, Mach-O `149,568` B `b631d0f2...`, `codesign_strict_verified: true`, compile `255.222 ms`) 両方向 **`5/5` 反復**。`safepoint_id: 5`, ビット完全一致 `value_cid: b384339e...`, `acc: 2681791612323806`, `remaining_fuel: 400`, `journal_head: a71fd6ef...`, `provider_calls_on_resume: 0`。負例 **`18/18` 拒否**（両 ISA 各 `9/9`: 失効・予算水増し・生 Handle・秘密漏洩・不正ダイジェスト・切り詰め・未知ターン） | Checkpoint payload: **`268` B**<br>`krs1_pause_x86_64_linux` (`n=5`): `p50 3.316 ms` / `p95 3.466 ms`<br>`krs1_pause_aarch64_macos` (`n=5`): `p50 3.909 ms` / `p95 4.639 ms`<br>`resume linux->macos` exec (`n=5`): `p50 3.35 ms` / `p95 6.699 ms`（SSH 込 E2E `p50 14.57` / `p95 19.178`）<br>`resume macos->linux` exec (`n=5`): `p50 1.565 ms` / `p95 2.42 ms`（SSH 込 E2E `p50 14.982` / `p95 15.376`） |
| **G3: Fail-Closed Capability Revocation on Resume & Fork（F2–F3, `itonami#78`）** | **PASS** | 失効後 Resume `25/25`、失効後 Fork `25/25`、生 Handle 改ざん `25/25`、秘密混入 `25/25` の **`100/100` fail-closed 拒否**、`receiptCount: 200` | `revocationCheckLatency` (`n=25`): `min 0.0563` / `p50 0.0743` / `p95 0.1464` / `max 0.4864` ms |
| **G4: O(1) CoW Fork Isolation & Warm Pool Stability（F3, `itonami#78`）** | **PASS** | `namespaceCollisions: 0`, `siblingLeakCount: 0`, `generationCeilingRecycled: true`, `splashRamFailoverToGad: true`, `reclaimedSlotsTotal: 26` | `createLatency` (`n=25`): `p50 0.0339` / `p95 0.0408` ms<br>`pauseLatency` (`n=25`): `p50 0.0387` / `p95 0.0448` ms<br>`forkLatency` (`n=50`): `p50 0.0447` / `p95 0.0586` ms（`max 0.0728`） |
| **G5: Dual-Plane Boundary & OSDK Round-Trip（F4, `itonami#78`）** | **PASS** | `gad` (`100.82.98.110`) 実機 Awai OS Android `17` (SDK `37`, `x86_64`, `com.android.webview` `157.0.8103.78`, `shmAvailGiB: 38.08`) へ `KSB1` 委任。`hostMountsCount: 0`, `macosWorktreesCreated: 0`, `networkPolicy: egress-off`, `revokedResumeRefusedFailClosed: true`, `retiredLinuxVmRefusedFailClosed: true`, OSDK 射影 `0` drift / `tsc --noEmit` `0` errors / `VALIDATE_ONLY -> VALIDATE_AND_EXECUTE` committed / `ci:osdk-gate` `9/9` (94.0s, Rust `osdk_bridge` `11/11`) | `ksb1RoundTripMs`: **`254.169` ms**（`n=1`, `gad` 実機 Android 17 Cuttlefish）, `artifact`: `475` B (`sha256:8debff4c...`) |

### 8.3 残余課題・外部既知問題（Honest Remaining Gaps）

1. **Tier 2 AIUEOS 汎用 RW チェックポイントスロット（`future`）:** `x86_64-aiueos-user-v2` の `0x221000` 汎用 RW 拡張と 512 KiB `AIUP` 再起動継続スロットは未実装のまま将来フェーズに残す。
2. **凍結 `seed/FULL-MANIFEST` 内のコンパイラ挿入 `.kotoba.safepoints`（`future`）:** Track B（`amu#1924`）は凍結済み `F1=F2` ピンおよび Darwin 常駐ピンを変更せず、追加ランタイム（`seed/runtime/fast-sandbox-wire.kotoba` + `seed/tests/fast-sandbox-resident.kotoba`）で F2 `KRS1` Safepoint を実証した。`seed/30-lower.kotoba` 等へのコンパイラ自動挿入統合は次期ブートストラップ更新時の `future` 項目とする。
3. **ベンダー横断同一ハードウェア・同一イメージ p95 ベンチマーク（`unknown`）:** OpenSandbox / Cloudflare Sandbox / Kotoba を同一ハードウェア・同一ワークロードで直接対比した p95 実測は未実施のため `unknown` を維持する。
4. **外部 `kotoba-lang/org-babashka-nbb` のスペース含むパス不具合（範囲外）:** `src/nbb/impl/deps.cljs:35-38,46` および `lib/nbb_deps.js:5:165` の未クォート `cproc/execSync` により、`Extreme SSD` のようにスペースを含むパス配下でローカル `kbb`/`nbb` が失敗する既知問題が存在する（Amu ネイティブゲートおよび Babashka `bb` 検証経路には影響しない）。

---

## §9. 参照・契約リンク（全パス検証済み）

- 統合実測証跡バンドル（F0–F4 / G1–G5）: [`docs/evidence/fast-sandbox-20261214/README.md`](./evidence/fast-sandbox-20261214/README.md) / [`consolidated-receipt.json`](./evidence/fast-sandbox-20261214/consolidated-receipt.json) / [`SHA256SUMS.txt`](./evidence/fast-sandbox-20261214/SHA256SUMS.txt)
- Wave 1 完了 PR:
  - F0: [`kotoba-lang/kotoba-lang#946`](https://github.com/kotoba-lang/kotoba-lang/pull/946) (`59d2a76f73aa6b656300e7e5b80a0c44c05ca209`)
  - Track A (`KOTOBA-1042`): [`kotoba-lang/kotoba-lang#949`](https://github.com/kotoba-lang/kotoba-lang/pull/949) (`bab40e59b4c716cfe35fe4448f061bf054d317d4`)
  - Track B (`KOTOBA-1043`): [`kotoba-lang/amu#1924`](https://github.com/kotoba-lang/amu/pull/1924) (`6eb6ccc07709f8d3c95a6bfcecba23ba7c9c4890`)
  - Track C (`KOTOBA-1044`): [`cloud-itonami/itonami#78`](https://github.com/cloud-itonami/itonami/pull/78) (`e06773d777c588e551c5ef66e50968fe05ddb2d4`)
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
