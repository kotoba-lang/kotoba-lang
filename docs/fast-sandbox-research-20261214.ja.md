# Fast Sandbox 比較リサーチ — Alibaba OpenSandbox vs Cloudflare Sandbox と Kotoba / Amu / Awai OS スタックへの射影

- **Status:** `research`（2026-12-14）。本リサーチは比較調査・設計入力であり、規範仕様（normative spec）・実装完了・性能ベンチマーク・本番資格（production qualification）の主張ではない。未測定のレイテンシ・スナップショット容量・分岐時間・p95 性能はすべて `unknown` と書く。
- **Tracking:** Linear [`KOTOBA-1041`](https://linear.app/kotobalabs/issue/KOTOBA-1041)
- **Companion Design:** [`kotoba-amu-fast-sandbox-design-20261214.ja.md`](./kotoba-amu-fast-sandbox-design-20261214.ja.md)（`:kotoba.fast-sandbox/v1` 設計仕様）および [`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba)（`kotoba/oac/v1` 正規 S 式オントロジー）
- **Measured Evidence Bundle (Wave 1–2, F1–F4 / G1–G5 PASS):** [`docs/evidence/fast-sandbox-20261214/README.md`](./evidence/fast-sandbox-20261214/README.md) · [`consolidated-receipt.json`](./evidence/fast-sandbox-20261214/consolidated-receipt.json)

> **Wave 1–2 実装・実測アップデート（2026-12-14）**  
> 本リサーチで整理した Kotoba Dual-Plane Fast Sandbox（`:kotoba.fast-sandbox/v1`）について、F1–F4 の Wave 1 実装とゲート G1–G5 の実測検証が 3 リポジトリの `main` へマージ完了した（Track A: [`kotoba-lang#949`](https://github.com/kotoba-lang/kotoba-lang/pull/949), Track B: [`amu#1924`](https://github.com/kotoba-lang/amu/pull/1924), Track C: [`itonami#78`](https://github.com/cloud-itonami/itonami/pull/78)）。Kotoba 側の直接実測値（`KRS1` 構造化チェックポイント **`268` B**、`gad` Linux 常駐ウォームターン `p50 0.872 ms`、`gad <-> 21mbp` 双方向異種 ISA 再開 `5/5` 一致・`18/18` 負例拒否、`FastSandboxPool` O(1) CoW Fork `p50 0.0447 ms`、`gad` Android 17 Cuttlefish `KSB1` 実機委任 `254.169 ms`）は統合証跡 [`docs/evidence/fast-sandbox-20261214/README.md`](./evidence/fast-sandbox-20261214/README.md) を参照。なお、**外部製品（OpenSandbox vs Cloudflare Sandbox）との同一ハードウェア・同一イメージ横断 p95 ベンチマークは引き続き未実施（`unknown`）** であり、本リサーチ本文の比較表における `unknown` 標記はそのまま保持する。
- **参照した正本・先行研究:** [`docs/README.md`](./README.md) / [`docs/authority-map.edn`](./authority-map.edn) / [`docs/kotoba-lisp-machine-design.ja.md`](./kotoba-lisp-machine-design.ja.md) / [`docs/stack-architecture-target-neutral.ja.md`](./stack-architecture-target-neutral.ja.md) / [`docs/disk-format-filesystem-research-20261201.md`](./disk-format-filesystem-research-20261201.md) / [`docs/osdk-ts-kotoba-mith-squint-research-20261207.ja.md`](./osdk-ts-kotoba-mith-squint-research-20261207.ja.md) / [`docs/selfhost-native-binary.md`](./selfhost-native-binary.md) / [`docs/native-lease-transport.md`](./native-lease-transport.md)

> **証拠タグ凡例（Mandatory Epistemic Legend）**
> - `[外部公開仕様/入力比較]` — 2026-12-14 時点のユーザー入力比較（Alibaba OpenSandbox vs Cloudflare Sandbox の公開仕様・価格・スター数・機能/コスト試算表）に由来する記述。**Kotoba 側で実測したベンチマークではない。**
> - `[事実/正本契約]` — `kotoba-lang/kotoba-lang` 作業ツリーおよび読み取り専用で確認した `kotoba-lang/amu`・`cloud-itonami/itonami`・`network-awai/network-awai-apex` の一次ファイル・契約・コードに基づく検証済み事実。
> - `[設計提案/:proposed]` — `:kotoba.fast-sandbox/v1` に関する設計提案。実装済み・資格化済み・本番稼働済みとは主張しない。
> - `unknown` — 実機・統一条件下で未測定の数値（コールドスタート ms、チェックポイント/復元 ms、fork オーバーヘッド、クロスプラットフォーム p95 ベンチマーク等）。

> **コンテキスト注記（Scope Reframing）**  
> 本調査の入力となった 2026-12-14 時点の Alibaba OpenSandbox（`opensandbox-group/OpenSandbox`, Apache 2.0, 約 18,400 stars）対 Cloudflare Sandbox（Sandbox SDK 1.0 + Cloudflare Containers + Workers + Durable Objects + Container Snapshot Beta + R2, 約 1,200 stars）の比較は、当初は外部の汎用 AI Agent SaaS コンテキストを対象としていた。本リサーチはその 10 の分析軸・公開価格・損益分岐点試算をすべて保持しつつ、**すべての設計帰結を Kotoba / Amu / AIUEOS / Yataverse / Awai OS / Itonami スタック専用に再定式化**する（外部組織コンテキストは対象外）。なお、`AWAI-60`（Kotoba/Amu selfhost ネイティブ kexe 証明）はコンパイラ/ゲストのマイルストーンとして Itonami 運用シェル本体と厳密に分離し、Awai/Itonami の VM 実行プレーンは [`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md) に従い **Android OS（Awai OS / Android 17 Cuttlefish, `awai-vm-android`）＋ベアメタル KVM `gad`** のみを前提とする（廃止済み Linux Lima ゲスト VM 前提は採用しない）。

---

## §1. 比較の 5 層分離モデル（Abstraction Layers — 層を混ぜない）

[`docs/disk-format-filesystem-research-20261201.md`](./disk-format-filesystem-research-20261201.md) §1 の「層を混ぜて比較しない」原則にならい、AI Agent サンドボックス基盤を **S0–S4 の 5 層** に分離して比較する。例えば「Firecracker の生 RAM スナップショット（S2）」と「Amu の検証済み機械語境界（S1）」を同じ層として混同すると、セキュリティ再検証や異種 ISA 移植性の欠陥を見落とす。

| 層 | 責務（決めること） | OpenSandbox `[外部公開仕様/入力比較]` | Cloudflare Sandbox `[外部公開仕様/入力比較]` | Kotoba / Amu / Awai スタック `[事実/正本契約]`・`[設計提案/:proposed]` |
|---|---|---|---|---|
| **S0: ハードウェア / VM 隔離層** | カーネル・仮想化・物理ホスト境界 | Docker（非 VM）、K8s + gVisor / Kata Containers、Fast Sandbox 用 Bare-metal KVM + **Firecracker MicroVM** | Cloudflare 管理 **MicroVM**（Cloudflare Containers 基盤、ホスト OS 非公開） | **Tier 0** `[設計提案/:proposed]`: 検証済みネイティブ常駐プロセス（KVM 不要）<br>**Tier 1** `[事実/正本契約]`: ベアメタル KVM `gad`（`100.82.98.110`, `/dev/kvm` RW + Vulkan GPU）上の **Awai OS（Android 17 Cuttlefish / `crosvm`）**（[`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md)）<br>**Tier 2** `[事実/正本契約]`: AIUEOS Ring 0 / CPL3（[`aiueos-user-v2-goal-abi.md`](https://github.com/kotoba-lang/amu/blob/main/docs/aiueos-user-v2-goal-abi.md)） |
| **S1: ゲスト実行・コード識別・権限境界** | 実行体のフォーマット・コード同一性・syscall 統制 | OCI / Docker イメージ + ゲスト内デーモン `execd`（任意 Linux バイナリ実行） | OCI コンテナイメージ（Workers / DO 経由の command / code-interpreter API） | `[事実/正本契約]` Amu selfhost 検証済み機械語 + ゼロ syscall + `payload-v2` **`DefCID`**（[`lang/code-identity.edn`](../lang/code-identity.edn)）+ **`AdmissionCID`**（[`lang/typed-eval.edn`](../lang/typed-eval.edn)）+ 有界 fuel/cells/bytes/frames（[`lang/limits.edn`](../lang/limits.edn)） |
| **S2: セッション状態・保存・復元・分岐** | 休止（Pause）・復元（Resume）・CoW 分岐（Fork） | 標準 K8s: PVC / コンテナ状態のみ<br>**Fast Sandbox**: Firecracker **生 RAM + CPU レジスタ** Snapshot を Content-Addressed Store へ保存 | **Container Snapshot（Public Beta）**: **FS のみ**（20 GB 上限・30 日 TTL・RAM/プロセス非復元）+ R2 永続化 | `[設計提案/:proposed]` Kotoba Lisp Machine Image（[`kotoba-lisp-machine-design.ja.md`](./kotoba-lisp-machine-design.ja.md) §5.1 拡張）: **`world-root (ValueCID) × code-env (KSL2/DefCID) × continuation (Safepoint) × effect-journal (FS35/KRR1)`** の構造化 DAG-CBOR チェックポイント |
| **S3: 外部通信・資格情報・副作用調停** | Egress 制御・秘密鍵隔離・冪等実行 | Egress Sidecar（FQDN/CIDR/ポート制御）+ **Credential Vault**（トークン仲介） | 既定ブロック（Default-Deny）+ **Workers Outbound Handler**（JS/TS で HTTP 仲介・ヘッダ注入） | `[事実/正本契約]` **Green-Cross Security（`ADR-2608130100`）**（既定 `egress-off` / `--network=none`）+ **Credential Cards（`ADR-0093`）**（[`ADR-0002`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0002-green-cross-security-and-credential-cards.md)）+ Amu 常駐ブローカ（`FS35` / `KRR1` / `KLM1`–`KLR1`, [`native-llm-wire-v1.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-llm-wire-v1.md)） |
| **S4: 制御プレーン / オントロジー** | ライフサイクル管理・型安全 API・監査証跡 | K8s CRD（`BatchSandbox` / `Pool` / `Agent Sandbox`）+ Lifecycle Server + OpenAPI + `osb` CLI | Cloudflare Workers + **Durable Objects**（単一ライター調停）+ Wrangler | `[事実/正本契約]` + `[設計提案/:proposed]` **`kotoba/oac/v1`** Pure S-form SSOT（[`docs/lang/ontology-as-code.md`](./lang/ontology-as-code.md)、[`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba)）+ Palantir OSDK `.mts` 射影（`RemoteContainerHost` / `AgentSandboxContainer`、[`ADR-0007`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0007-agent-session-remote-vm-containers.md)） |

---

## §2. 基本スペック・配置比較（OpenSandbox vs Cloudflare Sandbox vs Kotoba スタック）

| 比較項目 | Alibaba OpenSandbox `[外部公開仕様/入力比較]` | Cloudflare Sandbox `[外部公開仕様/入力比較]` | Kotoba / Amu / Awai スタック `[事実/正本契約]`・`[設計提案/:proposed]` |
|---|---|---|---|
| **提供形態** | OSS・セルフホスト型（自前 K8s / Docker / KVM に配置） | フルマネージド型（Cloudflare エッジ基盤専有） | `[事実/正本契約]` セルフホスト・所有フリート優先（ベアメタル KVM `gad` + Mac mini 群 + Yataverse CAS） |
| **GitHub スター数（2026-12-14 時点入力）** | 約 18,400 stars（`opensandbox-group/OpenSandbox`） | 約 1,200 stars（Sandbox SDK 1.0） | 該当なし（基盤言語・コンパイラ・OS スタック） |
| **ライセンス** | Apache 2.0（制御面・ランタイム・SDK すべて OSS） | SDK は Apache 2.0、実行基盤（Containers / Workers / DO / Snapshot）はプロプライエタリ | `[事実/正本契約]` Kotoba / Amu セルフホスト完結（[`ADR-kotoba-amu-selfhost-only.md`](./adr/ADR-kotoba-amu-selfhost-only.md)） |
| **実行インフラ** | Docker / Kubernetes（VKE 等）/ gVisor / Kata / Firecracker（Bare-metal KVM） | Cloudflare MicroVM（Containers + Workers + Durable Objects + R2） | `[事実/正本契約]` Tier 0: Amu 検証済みネイティブバイナリ（Darwin `arm64` / Linux `x86_64`・`aarch64`）<br>Tier 1: `gad`（ベアメタル KVM）上の **Awai OS（Android 17 Cuttlefish / `crosvm` + Vulkan）** |
| **Scale-to-Zero** | プール設計・コントローラ設定次第（自前 K8s ノード固定費は残る） | ネイティブ対応（アイドル時自動スリープ・課金停止） | `[設計提案/:proposed]` Tier 0 常駐プールは数 MiB 級プロセス＋休止時は DAG-CBOR ブロックのみ残存（所有ノード限界費用ほぼゼロ） |
| **東京リージョン固定（データ主権）** | 任意（東京リージョン VKE や自前物理機へ完全固定可能） | 不可（Cloudflare グローバル自動配置。Smart Placement 補助のみ） | `[事実/正本契約]` 完全主権配置（所有物理ノード `gad`・Mac mini LAN フリート・Yataverse CAS） |
| **ベンダーロックイン** | 低（K8s / OCI / OpenAPI ベース） | 高（Workers / Durable Objects / Cloudflare Containers / Snapshot Beta に強結合） | なし（IPLD DAG-CBOR + `DefCID` + ターゲット中立契約 [`stack-architecture-target-neutral.ja.md`](./stack-architecture-target-neutral.ja.md)） |
| **インフラ運用負荷** | 高（K8s・ノード保守・Firecracker KVM・Ingress・Egress・Vault を自前運用） | 極低（マネージド。`wrangler deploy` で即稼働） | 中（既存所有フリート + OSDK/TOC 制御 [`awai-vm-sandbox.mts`](https://github.com/cloud-itonami/itonami/blob/main/scripts/awai-vm-sandbox.mts) で自動化。ただし Tier 0 の Linux resident / Safepoint は未実装） |

---

## §3. アーキテクチャと構成図

3 者の制御プレーン・実行プレーン・状態保持・副作用調停の違いを Mermaid 図で対比する。

```mermaid
flowchart TB
  subgraph OS["Alibaba OpenSandbox（外部公開仕様/入力比較）"]
    direction TB
    OS_GW["Ingress Gateway"] --> OS_LC["Lifecycle Server (OpenAPI)"]
    OS_LC --> OS_K8S["K8s Controller<br/>(BatchSandbox / Pool / Agent Sandbox)"]
    OS_LC --> OS_FP["FastPath Controller<br/>(Bare-metal KVM + Firecracker)"]
    OS_K8S --> OS_EX["execd (Guest Daemon)<br/>Shell / Browser / Desktop"]
    OS_FP --> OS_EX
    OS_FP -.->|"生 RAM + CPU レジスタ Snapshot"| OS_CAS["Content-Addressed Store"]
    OS_EX --> OS_EG["Egress Sidecar + Credential Vault"]
  end

  subgraph CF["Cloudflare Sandbox（外部公開仕様/入力比較）"]
    direction TB
    CF_W["Cloudflare Workers"] --> CF_DO["Durable Objects<br/>(単一ライター・Alarms)"]
    CF_DO --> CF_VM["Container MicroVM<br/>(0.0625-4 vCPU / 256MiB-12GiB)"]
    CF_VM -.->|"FS-only Snapshot Beta<br/>(20GB上限 / 30日TTL)"| CF_SNAP["Container Snapshot Store"]
    CF_VM -.->|"永続ファイル"| CF_R2["Cloudflare R2"]
    CF_VM --> CF_OUT["Workers Outbound Handler<br/>(Default-Deny / ヘッダ注入)"]
  end

  subgraph KT["Kotoba / Amu Dual-Plane Fast Sandbox（設計提案/:proposed）"]
    direction TB
    KT_OAC["kotoba/oac/v1 S-Form SSOT<br/>+ Palantir OSDK 射影"] --> KT_BR["Amu Resident Broker<br/>(AF_UNIX / CDHash Pin / Green-Cross / Credential Cards)"]
    KT_BR -->|"Plane A: Tier 0 (Selfhost Native)"| KT_T0["Amu Verified Native Resident<br/>(Zero-Syscall / DefCID / AdmissionCID / Fuel)"]
    KT_BR -->|"Plane B: Tier 1 (Foreign / Browser / Android)"| KT_T1["Awai OS Android 17 Cuttlefish<br/>(gad KVM / crosvm + Vulkan / WebView 157)"]
    KT_T0 -.->|"構造化 DAG-CBOR Checkpoint<br/>(world-root × code-env × continuation × FS35/KRR1)"| KT_YATA["Yataverse CAS (RF>=2)<br/>+ Kotoba Disk Format"]
    KT_T1 -.->|"状態永続化 (mounts: [])"| KT_YATA
  end
```

---

## §4. AI Agent 向け機能比較と Kotoba 2-Plane 分担

以下の機能比較表は、2026-12-14 入力比較の 24 項目を網羅しつつ、Kotoba 側で **Plane A（Tier 0: Amu Selfhost Native）** と **Plane B（Tier 1: Awai OS Android 17 Cuttlefish / KVM `gad`）** のどちらが責務を持つかを明示したものである。

| 機能カテゴリ | 機能項目 | OpenSandbox `[外部公開仕様/入力比較]` | Cloudflare Sandbox `[外部公開仕様/入力比較]` | Kotoba 2-Plane 分担 `[設計提案/:proposed]`・`[事実/正本契約]` |
|---|---|---|---|---|
| **汎用実行** | Shell / Bash 実行 | ○（`execd` 経由） | ○（Container exec） | **Plane B（Tier 1）** — 任意シェル・OS 操作は隔離 VM へ送出。Tier 0 はシェルを持たない（ゼロ syscall） |
| **汎用実行** | Python / Node.js / JS | ○（イメージ内） | ○（イメージ内） | **Plane B（Tier 1）** — 外部言語ランタイムは隔離コンテナ/VM。Kotoba 計算は **Plane A（Tier 0）** |
| **汎用実行** | 任意 Linux バイナリ | ○ | ○ | **Plane B（Tier 1）** — 未検証ネイティブバイナリは Tier 0 拒否（fail-closed） |
| **対話・計算** | Jupyter Kernel / Code Interpreter | ○（公式サポート） | ○（Code Interpreter API） | **Plane A**（Kotoba Typed Eval / Receipt 駆動 REPL, [`kotoba-lisp-machine-design.ja.md`](./kotoba-lisp-machine-design.ja.md) §5.2 提案）＋ **Plane B**（Python 等外部カーネル） |
| **ジョブ制御** | バックグラウンドジョブ | ○ | ○（ただし 6h アイドル上限・DO Alarms 併用が必要） | **Plane A**（構造化チェックポイント休止＋再開）＋ **Plane B**（`gad` KVM 永続セッション） |
| **入出力** | stdout ストリーミング / WebSocket 端末 | ○ | ○ | **Plane A**（`KRO1` / `KRI1` 長さ付きフレーム、FD 2 出力 `[事実/正本契約]`）＋ **Plane B**（ADB/Live Viewer `:18497`） |
| **ファイル・構成** | ファイル R/W・Git | ○ | ○（20 GB ローカル上限＋R2） | **Plane A**（セッション限定 `FS35` スコープ FD 3 `[事実/正本契約]`＋Kotoba FS / Yataverse CAS）＋ **Plane B**（コンテナ内エフェメラル FS、`mounts: []`） |
| **イメージ** | カスタム Docker イメージ | ○ | ○ | **Plane A**（`KSL2` ロック＋`DefCID` 署名バイナリ、Docker 不要）＋ **Plane B**（OCI イメージは `ADR-0007` 経路のみ、主 VM は Android Cuttlefish） |
| **Web / ブラウザ** | Web プレビュー | ○（Ingress Gateway） | ○（Preview URL / Workers 経由） | **Plane B**（ループバックライブビューア `127.0.0.1:18497`, [`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md) `[事実/正本契約]`） |
| **Web / ブラウザ** | Playwright / Chrome 自動操作 | ○（ヘッドレス・フルブラウザ両対応） | ○（コンテナ内 Chrome / Playwright、ただし Snapshot 時はプロファイルから再構築） | **Plane B（Tier 1）** — Awai OS 上の **WebView 157** / Android ブラウザ自動化（[`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md) `[事実/正本契約]`） |
| **デスクトップ GUI** | Linux Desktop（XFCE/Xvfb/x11vnc/noVNC） | ○（公式イメージあり） | △（非推奨・6h 制限/RAM 揮発/遅延面で不向き） | **不採用** — Linux ゲスト VM / Xvfb `:99` / noVNC `:18496` は [`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md) で正式廃止 `[事実/正本契約]` |
| **デスクトップ GUI** | VNC / noVNC / VS Code | ○（noVNC・code-server 対応） | △（簡易用途限定） | **Plane B**: Awai OS ライブフレーム配信（`:18497/frame.png`）。エディタは薄クライアント（kobo / Itonami） |
| **デスクトップ GUI** | Windows Desktop（KVM） | ○（KVM 構成で対応可） | ×（Linux コンテナのみ） | 対象外（Awai OS Android 17 Cuttlefish 単一 VM 方針） |
| **デスクトップ GUI** | macOS Desktop | ×（非対応） | ×（非対応） | 対象外（macOS GUI/Keychain/TCC 検証は禁止、`Itonami.app` は薄クライアント専用 `[事実/正本契約]`） |
| **Agent 統合** | MCP Server | ○（対応） | ○（Workers / SDK 統合） | **Plane A**（提案 `KMC1` ブローカ経由の型付き MCP/OSDK 呼出し）＋ **Plane B** |
| **Agent 統合** | Claude Code / Codex 実行 | ○（公式テンプレート/実績） | ○（CLI コンテナ実行可） | **Plane B**（隔離サンドボックス）＋ **Plane A**（`wire 11` `KLM1`/`KLR1` ネイティブ LLM ターン `[事実/正本契約]`） |
| **計算資源** | GPU ワークロード | ○（K8s GPU ノード接続可） | ×（Sandbox Containers は CPU のみ） | **Plane B**: `gad` Vulkan GPU（`gfxstream_guest_angle` `[事実/正本契約]`）＋ Mac mini M4 統一メモリ（Splash Qwen4 推論プール） |
| **計算資源** | リソース上限（CPU/RAM/Disk） | ○（K8s Requests/Limits・cgroups） | ○（0.0625–4 vCPU, 256 MiB–12 GiB RAM, 20 GB Disk） | **Plane A**: 有界 `fuel`/`cells`/`bytes`/`frames`（[`lang/limits.edn`](../lang/limits.edn) `[事実/正本契約]`）+ 5 秒ターン上限 + 192 世代上限<br>**Plane B**: cgroups / `pidsLimit` / `MIN_RECLAIMABLE_RAM_GIB = 1.0` |

**2-Plane 分担の要点（なぜ 1 層に潰さないか）:**
- OpenSandbox も Cloudflare Sandbox も「すべてを Linux コンテナ／MicroVM の中で動かす」単一モデルである。その結果、単純なツール呼出し・JSON/DAG 変換・ポリシー判定・LLM オーケストレーションのような軽量計算にも OS イメージ起動・カーネルページ管理・不透明プロセス監視のオーバーヘッドを払うことになる。
- Kotoba では、**能力安全なエージェント計算・状態機械・OSDK/MCP/LLM 調停を Plane A（Tier 0: Amu Selfhost Native）** に閉じ込め、**ブラウザ（WebView 157）・Android アプリ・未検証の外部バイナリ実行だけを Plane B（Tier 1: Awai OS Android 17 Cuttlefish on `gad`）** に分離する。これにより、Tier 0 では KVM すら不要な高密度・異種 ISA 可搬の Fast Sandbox が成立する。

---

## §5. セッション保存・休止・復元・分岐の深掘り（最重視軸）

AI Agent の長時間ワークフロー（人間承認待ち・マルチステップ探索・投機的ツール実行のやり直し）では、**「状態をどこまで保存し、どの粒度で安全に再開・分岐できるか」** が最大の差別化要因となる。

### 5.1 4 方式の比較表

| 比較項目 | OpenSandbox 標準 K8s `[外部公開仕様/入力比較]` | OpenSandbox Fast Sandbox `[外部公開仕様/入力比較]` | Cloudflare Sandbox `[外部公開仕様/入力比較]` | Kotoba Structured Image (`:kotoba.fast-sandbox/v1`) `[設計提案/:proposed]` |
|---|---|---|---|---|
| **保存対象** | PVC / コンテナ FS のみ | **Firecracker 生 RAM + CPU レジスタ** + 実行中プロセス + Python 変数 + 開いた Chrome タブ | **Container Snapshot（Public Beta）: FS のみ**（20 GB 上限・30 日 TTL・Beta 期間無料） | **構造化 DAG-CBOR 4 組**: `world-root (ValueCID)` × `code-env (KSL2/DefCID)` × `continuation (Safepoint 型付きフレーム)` × `effect-journal (FS35/KRR1)` |
| **復元時のプロセス・メモリ** | 消滅（再起動） | そのまま復元（同一 ISA・同一 KVM 前提） | 消滅（Python 変数・プロセスは非復元。ブラウザはプロファイルから再構築） | 型付き継続フレームと `ValueCID` 参照を**新しい単調増加 `Handle` 表**へ再水和（生ポインタ非保存） |
| **保存先・重複排除** | K8s StorageClass / PVC | Content-Addressed Store（ページ単位チャンク） | Cloudflare 管理 Snapshot ストア + R2 | **Yataverse CAS（`RF>=2`）** + Kotoba Disk Format（[`docs/disk-format-filesystem-research-20261201.md`](./disk-format-filesystem-research-20261201.md)） |
| **異種 ISA 間の再開（`x86_64 <-> aarch64`）** | 不可（プロセス非保存） | **不可**（CPU レジスタ・ページレイアウトが ISA 固定） | 不可（FS のみ・基盤依存） | **可能（設計目標）**: `DefCID` をターゲット ISA 向け署名機械語へ解決し、型付き Safepoint スタブから再開 |
| **再開・分岐時の権限再検証 / 失効** | コンテナ再起動時に再設定 | **構造的に困難**（生 RAM に開いた FD・トークン・権限状態が埋没） | FS 内のファイルは残るが、Outbound Handler 側で制御可能 | **強制（Fail-Closed）**: 再開・分岐のたびに `AdmissionCID` を 5 方向交差で再計算。失効済み `Grant` / 期限切れ `KLG1`・`KRC1` は即拒否 |
| **O(1) CoW 分岐（Speculative Fork）** | PVC クローン依存（重い） | スナップショット派生可能だがページ共有が KVM/同一 ISA に縛られる | Snapshot からの新規起動（FS コピー・プロセス非継続） | 不変 `SandboxCheckpointCID` 共有 + 新規 `SessionId` + 隔離子 `FS35`/`KRR1` 名前空間による O(1) 論理分岐 |
| **外部副作用の重複防止（Idempotency）** | アプリ責務 | 復元後の再実行で外部 API 二重呼出しリスクあり | アプリ責務（DO 側で設計必要） | `KRR1` ジャーナル連動: 確定済み `KLR1` ターンは外部プロバイダを再呼出せず厳密再生、`unknown` は fail-closed（自動再実行禁止） |
| **実測レイテンシ（Pause / Resume / Fork）** | `unknown` | 公式目安 `<1s–数秒` `[外部公開仕様/入力比較]`（Kotoba 実測: `unknown`） | 公式目安 `1–3s` コールドスタート `[外部公開仕様/入力比較]`（Kotoba 実測: `unknown`） | `unknown`（ゲート G2–G4 測定まで数値主張しない） |

### 5.2 Firecracker 生 RAM ダンプの 4 つの構造的弱点（Kotoba がそのまま模倣しない理由）

OpenSandbox Fast Sandbox の「Firecracker による生 RAM + CPU レジスタのスナップショット」は、既存の任意 Linux バイナリや Python/Chrome をそのまま凍結できる点で強力である。しかし、Kotoba / Amu selfhost ランタイムのチェックポイント機構として生 RAM ダンプをそのまま採用すると、次の **4 つの構造的弱点** が Kotoba の中核契約と正面衝突する。

1. **CPU / ISA・カーネル依存（非移植性）**  
   Firecracker スナップショットは `x86_64` や `aarch64` の物理レジスタ群・ゲストカーネルページテーブル・virtio デバイス状態を生のまま凍結する。Kotoba / Awai の所有フリートは **x86_64 ベアメタル KVM ノード `gad`** と **Apple Silicon (`aarch64`) Mac mini 群** が混在する異種 ISA フリートであるため、生 RAM ダンプでは「Mac mini で休止したエージェントを `gad` で再開する（またはその逆）」ことが原理的にできない。
2. **不透明メモリによる権限再検証不能（Security / Revocation Gap — `Data != Authority` 違反）**  
   生ヒープバイト列の中には、開いたファイル記述子・期限切れ間近のセッショントークン・キャッシュされた認可フラグ・内部ポインタが不透明に混在する。休止中にユーザーが `Grant` を失効（Revoke）したり Credential Card をローテーションしても、不透明なゲスト RAM の中を安全に検査・書き換える手段がない。これは Kotoba の [`ADR-kotoba-cid-handle-cap-runtime.md`](./adr/ADR-kotoba-cid-handle-cap-runtime.md) が厳禁する **「値（`ValueCID`）・実行参照（`Handle`）・権限（`Cap`）の混同」** そのものである。
3. **スナップショット肥大化（数百 MB〜数 GB）と O(1) 分岐の重さ**  
   Linux カーネル・libc・Python インタプリタ・Chrome のダーティページを丸ごとダンプすると、1 セッションでも数百 MiB〜数 GiB に達する。多数のエージェントが投機的探索（Tree-of-Thoughts や並列パッチ検証）のために頻繁にチェックポイント／分岐を行う用途では、ストレージ帯域とページキャッシュ圧迫が支配的になる。対照的に、不変な `ValueCID`（CAS で共有済み）と `DefCID`（コードは共有済み）と数 KiB 級の型付き Safepoint 継続フレームだけを記録する構造化チェックポイントであれば、差分サイズを劇的に圧縮できる（実測サイズは現時点で `unknown`）。
4. **インフラ制約（Bare-metal KVM 必須）**  
   `[外部公開仕様/入力比較]` が明記するとおり、OpenSandbox Fast Sandbox は **ベアメタル KVM が必須** であり、ネステッド KVM のない一般的な仮想化クラウド K8s（Vultr VKE の通常共有 CPU ノード等）では動作しない。Kotoba の Tier 0 は検証済みネイティブユーザー空間プロセス＋プロセス外ブローカで構成されるため、KVM のない macOS Apple Silicon ノードでも同一の構造化チェックポイント／再開／分岐を提供できる。

> **Plane B（Tier 1）の棲み分け:** ブラウザ（WebView 157）や任意バイナリを扱う Plane B については、すでにベアメタル KVM を備える **`gad`（`100.82.98.110`）上の Awai OS（Android 17 Cuttlefish / `crosvm`）** が担当する。ここでも永続状態はコンテナ/VM のホストマウントではなく Kotoba FS / Yataverse CAS へ外出しする（[`ADR-0007`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0007-agent-session-remote-vm-containers.md) / [`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md)）。

---

## §6. セキュリティ・隔離比較

| セキュリティ軸 | OpenSandbox `[外部公開仕様/入力比較]` | Cloudflare Sandbox `[外部公開仕様/入力比較]` | Kotoba / Amu / Awai スタック `[事実/正本契約]`・`[設計提案/:proposed]` |
|---|---|---|---|
| **隔離境界（VM vs 名前空間）** | ⚠️ **要注意**: 標準 K8s / Docker 単体構成はカーネル共有の名前空間隔離であり、**VM 隔離ではない**。マルチテナントや未信頼 AI コードには gVisor / Kata / Firecracker の明示導入が必須 | 全セッションが Cloudflare MicroVM 上で稼働（ハードウェア仮想化境界あり） | **3 重防御リング**:<br>Ring 1: Amu ゼロ syscall 機械語・独立検証器・`W^X`・境界検査付き領域読取<br>Ring 2: プロセス外ブローカ（Darwin `LOCAL_PEERTOKEN` + `csops_audittoken` `CS_VALID` + CDHash ピン `[事実/正本契約]`、Linux `SO_PEERCRED` + `seccomp-bpf`/Landlock `[設計提案/:proposed]`）<br>Ring 3: Tier 1 は `gad` ベアメタル KVM + Awai OS Cuttlefish、Tier 2 は AIUEOS Ring 0/CPL3 |
| **外部通信（Egress）統制** | Egress Sidecar による FQDN / CIDR / ポート allowlist 制御 | 既定ブロック（Default-Deny）+ **Workers Outbound Handler** で全 HTTP/HTTPS を検査・仲介 | **Green-Cross Security（`ADR-2608130100`）**（[`ADR-0002`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0002-green-cross-security-and-credential-cards.md) `[事実/正本契約]`）: 既定 `egress-off`（`--network=none`）、未審査プロバイダ／無黙認フォールバックゼロ。Tier 0 の HTTP/MCP はすべてプロセス外ブローカ（提案 `KHT1`/`KMC1`）経由 |
| **資格情報・秘密の隔離** | Credential Vault によるトークン注入・分離 | Workers Outbound Handler でヘッダ注入（コンテナ内環境変数に出さない運用が可能） | **Credential Cards（`ADR-0093`）**（[`ADR-0002`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0002-green-cross-security-and-credential-cards.md) / [`ADR-0007`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0007-agent-session-remote-vm-containers.md) `[事実/正本契約]`）: ホスト/VM キーストア専有。ゲストメモリ・環境変数・プロンプト・OCI ラベル・OSDK プロパティ・チェックポイント DAG に一切露出禁止 |
| **ホスト FS マウント・作業木保護** | K8s Volume / PVC 設定に依存（設定ミスによるホスト露出リスクあり） | ホスト FS マウント不可（R2 API 経由） | `[事実/正本契約]` `ADR-0007` 契約: `mounts: []`, `hostMountsCount = 0`, `macosWorktreesCreated = 0`。Amu 常駐ゲストは FD 0–4 のみ、`FS35` は単一セッションの `0700` ディレクトリ（シンボリックリンク非追跡）に厳格封鎖（[`native-llm-wire-v1.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-llm-wire-v1.md)） |
| **認可モデル（Data != Authority）** | API トークン / K8s RBAC | Workers / Cloudflare API 認証 | `[事実/正本契約]` 5 方向交差（`statically-possible ∩ requested ∩ delegated-grant ∩ local-policy ∩ runtime-available`）+ 呼出時 fail-closed 失効検査 + 必須因果レシート（[`docs/lang/ontology-as-code.md`](./lang/ontology-as-code.md) §5） |

---

## §7. 性能・リソース上限・長時間ジョブ

### 7.1 公開上限・制約の対比

| 軸 | OpenSandbox `[外部公開仕様/入力比較]` | Cloudflare Sandbox `[外部公開仕様/入力比較]` | Kotoba / Amu 現行契約 `[事実/正本契約]` |
|---|---|---|---|
| **CPU / メモリ上限** | クラスタ・ノード構成依存（上限なし） | 1 サンドボックスあたり `0.0625–4 vCPU`, `256 MiB–12 GiB` RAM | 言語・ターゲット別上限は [`lang/limits.edn`](../lang/limits.edn) が正本。`ADR-0007` デフォルトコンテナ上限は `2 CPU / 768 MiB RAM / 256 pids`（[`awai-vm-sandbox.mts`](https://github.com/cloud-itonami/itonami/blob/main/scripts/awai-vm-sandbox.mts)） |
| **ローカルディスク上限** | PVC / ノードストレージ依存 | `20 GB` ローカルディスク（Snapshot 上限も `20 GB`） | 外部 SSD 格納原則（Mac mini 最低空き `30 GiB`、[`awai-vm-sandbox.mts`](https://github.com/cloud-itonami/itonami/blob/main/scripts/awai-vm-sandbox.mts)）＋ Yataverse CAS |
| **アカウント同時実行上限** | クラスタ規模依存 | 最大 `15,000 vCPU` / `60 TiB` RAM（アカウント全体） | 所有フリート容量＋TOC+Dijkstra 入場制御（`MIN_RECLAIMABLE_RAM_GIB = 1.0`） |
| **コールドスタート / 復元目安** | 公式目安: Fast Sandbox MicroVM 復元 `<1s–数秒` | 公式目安: `1–3s` コールドスタート | **`unknown`**（同一ハードウェア・同一ワークロードでの横断 p95 実測なし） |
| **長時間ジョブ・タイムアウト** | クラスタポリシー次第で無制限稼働可能 | アイドル上限 `6h`。長時間バックグラウンド処理には **Durable Objects Alarms** による起床・再スケジュール設計が必須 | Amu 現行契約: 1 ターン上限 **5 秒**（[`docs/native-lease-transport.md`](./native-lease-transport.md), [`native-llm-wire-v1.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-llm-wire-v1.md)）、コントローラ無通信 **60 秒**、1 世代上限 **192 コントローラレコード** / **5 分総時間**、永続 `KRR1` 台帳上限 **2,048 ペア**（[`native-public-entry.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-public-entry.md)）、非補充型 `fuel`（[`docs/lang/fuel-model.md`](./lang/fuel-model.md)） |

### 7.2 計測の正直さ（Cross-Platform p95 = `unknown`）

- OpenSandbox・Cloudflare Sandbox の公式ドキュメントに記載された起動／復元時間は条件・ワークロード・ハードウェアが異なるため、横断的な p95 ベンチマーク比較は **`unknown`** である。
- Kotoba / Amu 側では、1 ターン 5 秒・1 世代 192 レコードという厳格な有界実行が現行の常駐契約に組み込まれている（[`native-llm-wire-v1.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-llm-wire-v1.md)）。長時間の自律エージェント作業は「1 プロセスを数時間放置する」のではなく、**構造化チェックポイント（`KRS1` 提案）で安全に休止し、承認や次イベント到着時に新しい世代・新しい `AdmissionCID` で再開する** 設計によって、有界安全性と長時間継続性を両立する。

---

## §8. コスト・損益分岐点・所有フリート対比

以下の価格およびシミュレーション数値はすべて **`[外部公開仕様/入力比較]`（2026-12-14 時点）** をそのまま記録したものであり、Kotoba 側の請求実測ではない。

### 8.1 公開単価前提 `[外部公開仕様/入力比較]`

- **Cloudflare Sandbox（Workers Paid プラン基準）:**
  - 基本料: Workers Paid `$5 / 月`
  - CPU: `$0.072 / vCPU-h`（無料枠 `6.25 vCPU-h / 月`）
  - メモリ: `$0.009 / GiB-h`（無料枠 `25 GiB-h / 月`）
  - ディスク: `$0.000252 / GB-h`（無料枠 `200 GB-h / 月`）
  - ネットワーク転送（Egress）: US/EU `$0.025 / GB`（無料枠 `1 TB`）、**日本 `$0.04 / GB`（無料枠 `500 GB`）**、韓国/台湾 `$0.05 / GB`（無料枠 `500 GB`）
  - Container Snapshot: Public Beta 期間中は無料（GA 後の課金体系は未確定・`unknown`）
  - Durable Objects: `$12.50 / 100 万 GB-秒`（無料枠 `400,000 GB-秒`）
- **OpenSandbox + Vultr Shared CPU 参考構成:**
  - 1 vCPU / 2 GB RAM: `$10 / 月`、2 vCPU / 4 GB RAM: `$20 / 月`、4 vCPU / 8 GB RAM: `$40 / 月`
  - VKE コントロールプレーン無料（※標準 VKE ノードは仮想化環境のため、Fast Sandbox の Bare-metal KVM 要件を満たさない点に注意）

### 8.2 月次コストシミュレーションと損益分岐点 `[外部公開仕様/入力比較]`

前提条件: **1 vCPU・2 GiB RAM・10 GB ディスク・平均 CPU 使用率 25%**（高可用性 HA 冗長、Bare-metal KVM ノード追加費、永続ストレージ、監視テレメトリ、運用人件費は**含まない**）。

| 稼働シナリオ | 月間セッション時間 | Cloudflare Sandbox 試算（月額） | OpenSandbox + Vultr 4vCPU/8GB 固定（月額） | 優位側（単純計算） |
|---|---:|---:|---:|---|
| `1 セッション × 100h` | 100 h | **$8.13** | $40.00 | Cloudflare（約 4.9 倍安い） |
| `3 セッション × 100h` | 300 h | **$15.83** | $40.00 | Cloudflare（約 2.5 倍安い） |
| `1 セッション × 730h`（常時 1 本） | 730 h | **$32.39** | $40.00 | Cloudflare（僅差） |
| `3 セッション × 730h`（常時 3 本） | 2,190 h | $88.63 | **$40.00** | OpenSandbox（約 2.2 倍安い） |

- **損益分岐点（平均 CPU 25% 時）:** 約 **927 セッション時間 / 月** を超えると、固定インフラのセルフホスト側が Cloudflare の従量課金を下回り始める。
- **CPU 使用率感度分析（`3 セッション × 730h = 2,190h` 固定）:**
  - 平均 CPU 10%: **$64.98 / 月**
  - 平均 CPU 25%: **$88.63 / 月**
  - 平均 CPU 50%: **$128.05 / 月**
  - 平均 CPU 100%: **$206.89 / 月**

### 8.3 Kotoba / Awai 所有フリートへの帰結

Kotoba / Awai / Itonami スタックには、外部 SaaS スタートアップと根本的に異なる前提条件がある:

1. **既存所有ハードウェアの活用:** ベアメタル KVM 物理ノード **`gad`（`100.82.98.110`、32 スレッド、89 GiB RAM、`/dev/kvm` RW + Vulkan GPU）** と、**8 台の Mac mini 群（`jacob`–`zebulun`）** をすでに保有・運用している。
2. **限界費用の構造:** 所有ハードウェア上で Amu selfhost 常駐サンドボックス（Tier 0）と Awai OS Android 17 Cuttlefish（Tier 1）を動かす場合、CPU・RAM の限界費用はほぼ電力費のみに近づき、927 時間/月の損益分岐点をはるかに超える常時稼働 AI エージェント群でもクラウド従量課金スパイクが発生しない。
3. **保存層の多段化:** チェックポイントや証跡ブロックは **Yataverse CAS（`RF>=2`）** と Kotoba Disk Format に格納し（[`awai-fs-storage-architecture.md`](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-fs-storage-architecture.md), [`awai-storage-architecture.md`](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-storage-architecture.md)）、長期アーカイブのみ R2 / B2 等の外部コールドストレージへ暗号化退避することで、Cloudflare Egress 課金や Container Snapshot Beta の将来課金リスクから独立できる。

---

## §9. SDK・開発体験・オントロジー適合性評価

### 9.1 開発者体験と制御プレーン比較

| 観点 | OpenSandbox `[外部公開仕様/入力比較]` | Cloudflare Sandbox `[外部公開仕様/入力比較]` | Kotoba / OaC / OSDK スタック `[事実/正本契約]`・`[設計提案/:proposed]` |
|---|---|---|---|
| **対応言語 / SDK** | TS/JS, Python, Go, Java, Kotlin, C# + OpenAPI + `osb` CLI + K8s CRD + MCP | TS/JS（Workers / Wrangler / Durable Objects / R2 統合） | 正規 SSOT は Pure Kotoba S-form（`kotoba/oac/v1`, [`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba)）。運用・UI クライアントは Palantir OSDK `.mts` へ決定論的射影（[`docs/osdk-ts-kotoba-mith-squint-research-20261207.ja.md`](./osdk-ts-kotoba-mith-squint-research-20261207.ja.md) Track A） |
| **型検査・契約境界** | OpenAPI スキーマ + K8s CRD バリデーション | TypeScript 型（ランタイム隔離・権限は Workers コード依存） | L0（Pure Form 構文・DAG-CBOR）+ L1（CID 種別分離・`Data != Authority`・有界 Claim）+ `tsc --strict` 静的検証（OSDK 射影先） |
| **VKE / ベアメタル KVM 互換注意点** | `[外部公開仕様/入力比較]` 標準 Vultr VKE 等の仮想化ノードでは Fast Sandbox の Firecracker（Bare-metal KVM 必須）が動作せず、標準 K8s（非 VM 隔離）にフォールバックするとセキュリティ水準が大きく低下する | マネージドのため KVM 構築不要だが、インフラ制御・リージョン固定不可 | Tier 0 は KVM 不要で Apple Silicon / Linux 両方で稼働。Tier 1 の KVM 要件は所有ベアメタル `gad` に明示ピン留めし、非対応ノードでは fail-closed 拒否（サイレントフォールバック禁止） |

### 9.2 重み付き定性評価（Kotoba / Awai スタック基準）

> **注記:** 以下は `[設計提案/定性評価 — ベンチマークではない]` であり、10 点満点のアーキテクチャ適合度スコアは設計上の優先度整理のための定性評価であって実測性能スコアではない。

| 評価軸 | 重み | OpenSandbox（単独導入） | Cloudflare Sandbox（単独導入） | Kotoba Dual-Plane (`:kotoba.fast-sandbox/v1`) `[設計提案/:proposed]` |
|---|---:|---:|---:|---:|
| 1. セッション保存・復元・分岐の安全性（失効・異種 ISA・冪等性） | 25% | 6 / 10（高速だが生 RAM・単一 ISA・権限再検証不可） | 4 / 10（FS のみ・プロセス/RAM 揮発） | **9 / 10**（構造化 DAG-CBOR 継続 + 失効時 fail-closed + `KRR1` 冪等性。ただし未実装） |
| 2. セキュリティ境界（Green-Cross / Credential Cards / 隔離） | 20% | 7 / 10（Firecracker + Vault は強いが K8s 標準は非 VM） | 8 / 10（MicroVM + Outbound Handler は優秀） | **9 / 10**（3 重防御リング + `Data != Authority` + ゼロ syscall。Tier 1 は `gad` KVM） |
| 3. データ主権・ベンダー非依存・所有フリート適合 | 20% | 8 / 10（OSS 自前配置可だが K8s 運用重い） | 2 / 10（東京固定不可・強ベンダーロックイン） | **10 / 10**（`gad` + Mac mini 群 + Yataverse CAS 完全主権） |
| 4. 汎用外部ツール・ブラウザ・OS 互換性（Playwright / Linux / Android） | 15% | **9 / 10**（Linux / Chrome / Desktop / GPU 全対応） | 6 / 10（Linux/Playwright 可、GPU/Desktop 不可） | **8 / 10**（Plane B の Awai OS Android 17 Cuttlefish / WebView 157 + 隔離コンテナで分離対応） |
| 5. 長期コスト・常時稼働 AI エージェント経済性 | 10% | 8 / 10（高稼働時に有利だが KVM ノード管理費あり） | 5 / 10（低稼働時は安いが 927h/月超で逆転） | **9 / 10**（既存所有フリートの限界費用極小） |
| 6. オントロジー / Selfhost 整合性（`kotoba/oac/v1` / Zero-`.sh`/`.mjs`） | 10% | 4 / 10（K8s CRD・Docker・Python/Go 前提） | 5 / 10（TS 親和だが Cloudflare 固有モデル） | **10 / 10**（Pure S-form SSOT + OSDK `.mts` 射影 + Amu selfhost 直結） |
| **加重合計（定性参考値）** | **100%** | **6.95 / 10** | **4.90 / 10** | **9.10 / 10**（設計目標。実装成熟度は現時点 F0） |

---

## §10. 総合結論: Kotoba が借りるもの・借りないもの

[`docs/kotoba-lisp-machine-design.ja.md`](./kotoba-lisp-machine-design.ja.md) §2 の「借りるもの、借りないもの」規律に従い、OpenSandbox と Cloudflare Sandbox から概念的に借りる設計パターンと、明確に拒絶する前提を確定する。

### 10.1 概念的に借りるもの（Borrow Conceptually）

1. **OpenSandbox から借りるもの:**
   - **Fast Sandbox の UX（即時休止・復元・分岐 + Warm Pool）:** セッションを毎回ゼロから立ち上げず、事前ウォーミング済みの無権限常駐プロセスプール（`FastSandboxPool`）からマイクロ秒〜ミリ秒級で専門化する体験。
   - **プロセス外ライフサイクル制御（`execd` の役割分離）:** ゲスト内部に制御権限を置かず、プロセス外ブローカ（Amu 常駐ランチャー/ブローカ）がセッション制御・タイムアウト・強制終了・状態取得を握る構造。
   - **Egress Sidecar + Credential Vault の物理分離:** ネットワーク出口検査と秘密鍵注入をゲスト実行領域の外側へ完全に切り出す構成（Kotoba では Green-Cross + Credential Cards に対応）。
2. **Cloudflare Sandbox から借りるもの:**
   - **Default-Deny Egress + 仲介ハンドラ:** 明示許可された出口以外はすべて拒否し、通信ヘッダ・認証情報を仲介側で注入する原則。
   - **Durable Object 的な単一ライター調停（Single-Writer Actor Coordination）:** 1 セッションに対する同時書込み・状態競合を防ぐ直列化ターン制御（Amu 常駐の単一アクティブターン・排他状態ルートリース `[事実/正本契約]` と自然に一致）。
   - **短命・Scale-to-Zero の隔離感覚:** 待機セッションが物理メモリや権限を握り続けない設計（休止時は不変 DAG-CBOR チェックポイントのみを CAS に保持し、実行権と `Handle` は即時解放）。

### 10.2 借りないもの（Do NOT Borrow）

1. **生 RAM ダンプをチェックポイントの同一性（Identity）にすること:** 異種 ISA 非移植性・権限失効不能・肥大化を招くため、Tier 0 では厳禁。
2. **`node:24` / Docker / OCI コンテナを Selfhost の信頼境界とみなすこと:** Q9 Selfhost 契約（[`ADR-kotoba-amu-selfhost-only.md`](./adr/ADR-kotoba-amu-selfhost-only.md)）に反する。コンテナは Plane B の外部ツール隔離に限定する。
3. **ゲスト可視の環境変数・ファイルへ秘密鍵や API トークンを渡すこと:** Credential Cards（`ADR-0093`）違反。
4. **K8s 名前空間隔離のみを VM 隔離と同一視すること:** 未信頼コードや外部バイナリは必ずハードウェア仮想化境界（`gad` KVM + Awai OS Cuttlefish）へ送る。
5. **クラウド専有ランタイム（Cloudflare Workers/DO/Snapshot）へのロックイン:** 状態正本を DO/D1/KV に置かない既存契約（[`docs/kotoba-lisp-machine-design.ja.md`](./kotoba-lisp-machine-design.ja.md) §2.3 `ADR-2609132007`）を厳守する。
6. **廃止済み Linux Lima ゲスト VM（`awai-vm-linux` / Xvfb `:99` / noVNC `:18496`）前提の再利用:** [`ADR-0011`](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md) に従い、Awai/Itonami の VM 実行プレーンは Android OS（Awai OS / Android 17 Cuttlefish）＋ベアメタル KVM `gad` に統一する。

---

## §11. 参照

### Kotoba / Amu / Awai / Itonami 正本・一次ファイル（検証済み）

- 統合実測証跡バンドル（F0–F4 / G1–G5）: [`docs/evidence/fast-sandbox-20261214/README.md`](./evidence/fast-sandbox-20261214/README.md) / [`consolidated-receipt.json`](./evidence/fast-sandbox-20261214/consolidated-receipt.json)（Track A [`kotoba-lang#949`](https://github.com/kotoba-lang/kotoba-lang/pull/949) · Track B [`amu#1924`](https://github.com/kotoba-lang/amu/pull/1924) · Track C [`itonami#78`](https://github.com/cloud-itonami/itonami/pull/78)）
- 設計本体（本リサーチの対文書）: [`docs/kotoba-amu-fast-sandbox-design-20261214.ja.md`](./kotoba-amu-fast-sandbox-design-20261214.ja.md)
- 正規 S-form オントロジー: [`lang/fast-sandbox-ontology.kotoba`](../lang/fast-sandbox-ontology.kotoba)
- Lisp Machine 統合設計（§5.1 image）: [`docs/kotoba-lisp-machine-design.ja.md`](./kotoba-lisp-machine-design.ja.md)
- ターゲット中立アーキテクチャ: [`docs/stack-architecture-target-neutral.ja.md`](./stack-architecture-target-neutral.ja.md)
- 物理モデルと IPLD: [`docs/lang/physical-model-and-ipld.ja.md`](./lang/physical-model-and-ipld.ja.md)
- 実行時 3 識別子契約（`ValueCID` / `Handle` / `Cap`）: [`docs/adr/ADR-kotoba-cid-handle-cap-runtime.md`](./adr/ADR-kotoba-cid-handle-cap-runtime.md)
- Native 実行領域契約: [`docs/adr/ADR-native-execution-domains.md`](./adr/ADR-native-execution-domains.md)
- Q9 Amu Selfhost-Only 決定: [`docs/adr/ADR-kotoba-amu-selfhost-only.md`](./adr/ADR-kotoba-amu-selfhost-only.md)
- Fuel モデル・上限正本: [`docs/lang/fuel-model.md`](./lang/fuel-model.md) / [`lang/limits.edn`](../lang/limits.edn)
- Native Lease Transport v2: [`docs/native-lease-transport.md`](./native-lease-transport.md)
- Ontology-as-Code 仕様 (`kotoba/oac/v1`): [`docs/lang/ontology-as-code.md`](./lang/ontology-as-code.md)
- Disk Format / Filesystem 比較リサーチ: [`docs/disk-format-filesystem-research-20261201.md`](./disk-format-filesystem-research-20261201.md)
- OSDK-TS 静的型検査比較リサーチ: [`docs/osdk-ts-kotoba-mith-squint-research-20261207.ja.md`](./osdk-ts-kotoba-mith-squint-research-20261207.ja.md)
- Amu 常駐ランタイム・LLM Wire v1・Provider Transport:
  - [`kotoba-lang/amu: docs/native-llm-wire-v1.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-llm-wire-v1.md)
  - [`kotoba-lang/amu: docs/darwin-resident-provider-transport.md`](https://github.com/kotoba-lang/amu/blob/main/docs/darwin-resident-provider-transport.md)
  - [`kotoba-lang/amu: docs/native-public-entry.md`](https://github.com/kotoba-lang/amu/blob/main/docs/native-public-entry.md)
  - [`kotoba-lang/amu: docs/aiueos-user-v2-goal-abi.md`](https://github.com/kotoba-lang/amu/blob/main/docs/aiueos-user-v2-goal-abi.md)
  - [`kotoba-lang/amu: docs/architecture.md`](https://github.com/kotoba-lang/amu/blob/main/docs/architecture.md)
  - [`kotoba-lang/amu: docs/threat-model.md`](https://github.com/kotoba-lang/amu/blob/main/docs/threat-model.md)
- Itonami / Awai VM 実行プレーン契約:
  - [`cloud-itonami/itonami: ADR-0002`（Green-Cross Security & Credential Cards）](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0002-green-cross-security-and-credential-cards.md)
  - [`cloud-itonami/itonami: ADR-0007`（Agent Session Remote VM Containers）](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0007-agent-session-remote-vm-containers.md)
  - [`cloud-itonami/itonami: ADR-0011`（Android OS Only VM Execution Plane）](https://github.com/cloud-itonami/itonami/blob/main/docs/adr/ADR-0011-android-os-only-vm-execution-plane.md)
  - [`cloud-itonami/itonami: scripts/awai-vm-sandbox.mts`](https://github.com/cloud-itonami/itonami/blob/main/scripts/awai-vm-sandbox.mts)
- Awai ストレージ・CAS 設計:
  - [`network-awai/network-awai-apex: docs/awai-fs-storage-architecture.md`](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-fs-storage-architecture.md)
  - [`network-awai/network-awai-apex: docs/awai-storage-architecture.md`](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-storage-architecture.md)
