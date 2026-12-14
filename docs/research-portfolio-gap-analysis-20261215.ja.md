# `awai.network` / `kotoba-lang.org` Research Portfolio ギャップ分析 & OaC / OSDK オントロジー設計レポート（2026-12-15）

- **観測基準日**: `2026-12-15`
- **対象サイト**: `awai.network`（`network-awai`）・`kotoba-lang.org`（`kotoba-lang`）
- **正本 S-form SSOT**: [`lang/research-portfolio-ontology.kotoba`](../lang/research-portfolio-ontology.kotoba)（`kotoba/oac/v1`, 174 宣言, DAG-CBOR `109,248` bytes, CIDv1 `bafyreihje6bevfbffwyj347jwzgntuanv6bfbmpqaa27gczqn6qpwrhoxu`）
- **OSDK 評価器 & 決定論的スナップショット**: [`docs/research-portfolio-osdk/compute.mts`](research-portfolio-osdk/compute.mts) / [`docs/research-portfolio-osdk/computed.json`](research-portfolio-osdk/computed.json)
- **適合性検査**: [`scripts/check-research-portfolio-oac.bb`](../scripts/check-research-portfolio-oac.bb) / [`lang/research-portfolio-conformance/manifest.kotoba`](../lang/research-portfolio-conformance/manifest.kotoba)
- **スコープ**: 所有 GitHub 組織（`kotoba-lang`, `network-awai`, `cloud-itonami`, `com-junkawasaki`）および Kotoba Labs Linear（`AWAI`, `KOTOBA`, `JUN`）のみ。`Data != Authority`・ADR-0011（Android OS VM 前提）厳守。

---

## 1. エグゼクティブ・サマリー

2026-12-15 時点の一次観測にもとづき、`awai.network` と `kotoba-lang.org` の研究ポートフォリオを **12 ピラー（戦略重み合計 1,000 bp）・全 44 テーマ（各サイト 22 テーマ）** として正規化し、純粋 Kotoba S-form OaC と Palantir OSDK 整合 TypeScript モデルで 1:1 機械検証した。

| サイト | `/research/` 索引 | テーマ総数 | 十分 (`sufficient`) | 不十分 (`insufficient`) | 欠落 (`missing`) | 公開ページ数 | 旧前提ドリフト (`ADR-0011`) | 成熟度 (`maturityBp`) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **`awai.network`** | あり（稼働中） | 22 | **4** | **9** | **9** | 13 | **1** | **2,432** (24.32%) |
| **`kotoba-lang.org`** | **なし（404）** | 22 | **5** | **9** | **8** | 5 | 0 | **3,250** (32.50%) |
| **全体合計 / 平均** | 1 / 2 サイト | **44** | **9** | **18** | **17** | **18** | **1** | **2,841** (28.41%) |

### 構造的ボトルネック（3 大発見）

1. **公開・発見性ボトルネック（`kotoba-lang.org/research/` 404）**: `kotoba-lang.org` には `/research/` インデックスが存在せず、リポジトリ内に完成済みの強力な 2026-12 研究（Fast Sandbox Wave 1-2 実測、OaC v1、OSDK TS 静的型検証、Symbol Index、Inc/RIPO/Kana、AIUEOS OaC）が Web から到達不能である。
2. **サイト間断絶（12 本の Cross-Site Bridge 中 9 本が `disconnected`, `linked=0`）**: `kotoba-lang` 側の一次実測（例: `KOTOBA-1041` Fast Sandbox の `KRS1` 268 B / warm turn `0.872 ms` / Cuttlefish `254.169 ms`、T1-T8/CSF 2.0、`kotoba/oac/v1`）が `awai.network` 側の `/research/{runtime,languages,security,consensus,agents}/` スタブに一切接続されていない。逆に `awai.network` の敗北開示ベンチマーク規約（`/research/benchmarks/`）が `kotoba-lang.org` の失格済みベンチマーク JSON に適用されていない。
3. **信頼性ドリフト（ADR-0011 違反とベンチマーク失格）**: `awai.network/network/{readiness,anatomy,os}/` が 2026-10-24 レビュー時の旧 NixOS / arm64 Linux VM 前提のまま残留（`:retired-premise-drift`）し、`kotoba-lang.org` 公開ベンチマーク（`compile-wasm-latest.json` `load1=39.79`、`domains-latest.json` `qualified: false`・2026-08-29 停滞）が quiet-host ゲートを失格した状態にある。

> **Embench 比較の境界注記（`AGENTS.md` 準拠）**: 2026-10-15 の Apple M4 Embench 観測（19 移植ワークロードで `0.80× C` / `0.7999× C`）は、1 つの探索的コンパイラスナップショット・1 ワークロードあたり 1 サンプル・監査済みアルゴリズム置換を含む観測値であり、リリースツールチェーン資格や普遍的速度順位ではない（監査記録: https://kotoba-lang.org/blog/embench-c-parity-20261015/）。現行 main Round 85 の通常ベースラインは `2.954× C` であり、この限界を常に併記する。

---

## 2. 12 ピラー別ポートフォリオ成熟度（`computed.json` 準拠）

`maturityBp`（`0..10000`）は `sufficient=10000`, `insufficient`（`e2=3500`, `e1=2000`, `e0=1000`; `retiredPremiseDrift=true` は上限 `1500`）, `missing=0` の決定論的整数平均として算出される。

| コード | ピラー名 | 戦略重み (bp) | 構成 (Awai / Kotoba) | 十分 | 不十分 | 欠落 | `maturityBp` |
|---|---|---:|---|---:|---:|---:|---:|
| **P01** | Storage, Encrypted Filesystems & IPLD Data Layouts | 95 | 3 (2 / 1) | 3 | 0 | 0 | **10,000** |
| **P04** | Ontology-as-Code, OSDK Static Typing & Formal Calculi | 90 | 4 (0 / 4) | 2 | 2 | 0 | **6,375** |
| **P02** | Benchmark Methodology, Reproducibility & Research Portal | 85 | 3 (1 / 2) | 1 | 2 | 0 | **4,833** |
| **P03** | Distributed Runtime, Fast Sandboxes & Browser Execution | 95 | 4 (1 / 3) | 1 | 2 | 1 | **3,500** |
| **P06** | Capability Security, Post-Quantum Cryptography & Supply Chain | 95 | 4 (2 / 2) | 1 | 1 | 2 | **2,750** |
| **P09** | Agents, MCP dApps, Human-AI Governance & AI-Native PL | 90 | 6 (3 / 3) | 1 | 2 | 3 | **2,167** |
| **P07** | Selfhost OS (AIUEOS), Android OS Virtualization & Hardware Trust | 90 | 3 (2 / 1) | 0 | 2 | 1 | **1,667** |
| **P10** | Foundation Models (Basho/Hokusai), Block Diffusion & Distributed Inference | 75 | 3 (2 / 1) | 0 | 2 | 1 | **1,333** |
| **P08** | Consensus, Distributed Primitives & Privacy Overlay Transport | 75 | 3 (2 / 1) | 0 | 2 | 1 | **1,000** |
| **P11** | Physical AI (Giemon/Awai Glass) & Edge Energy/Resource Economics | 55 | 2 (2 / 0) | 0 | 1 | 1 | **1,000** |
| **P12** | Network Economy, Well-Becoming Dynamics, 99% Language Reach & Epistemics | 60 | 4 (4 / 0) | 0 | 1 | 3 | **500** |
| **P05** | Languages, Compiler Optimization, Formal Semantics & Memory Safety | 95 | 5 (1 / 4) | 0 | 1 | 4 | **200** |
| **合計** | **12 ピラー** | **1,000** | **44 (22 / 22)** | **9** | **18** | **17** | **2,841** |

ストレージ層（P01: `10,000 bp`）とオントロジー/型基盤（P04: `6,375 bp`）が突出して強い一方、言語・コンパイラ最適化・形式意味論・メモリ安全性（P05: `200 bp`）と経済・社会・多言語・認識論基盤（P12: `500 bp`）に最大の構造的空白がある。

---

## 3. `awai.network` 研究ポートフォリオ詳細（22 テーマ）

### 3.1 十分（Sufficient: 4 テーマ）

| テーマキー | 公開パス | Tier | 観測された主要根拠 | 開示済み敗北・残余限界 |
|---|---|---:|---|---|
| `awai:yataverse-storage` | `/research/yataverse-storage/` | `e4` | 6-Arm ローカル + Backblaze B2 WAN（最大 100k entities / 1.412M datoms / 126.78 MiB）、CARv2 `0x0401` BLAKE3+SHA-256 870 B CLJS/TS/Go 一致、Per-Page Zstd `-79.66%`、Per-Page AEAD 復号率 `0.14%`（4/2,875 pages, opaque rangeScan HTTP 400）、$1.42/mo vs R2 $36.60（`AWAI-4435`, `network-awai-apex#420`） | 100k コールド無フィルタ rangeScan HTTP 422、純 TS Zstd CPU `+0.73..+4.05 ms`、本番 Worker デプロイはオーナー承認待ち（`AWAI-4438`）、第三者監査未実施、書込耐久性マトリクス進行中 |
| `awai:encrypted-storage-awaifs` | `/research/storage/` | `e4` | 10k ファイル / 30k タグ / 29,970 リンク実測（対 SQLite/APFS/Kubo/Ontology SQL/Ayatori）+ CARv2 `0x0401` WNFS レンジ読取（`AWAI-4417`, `network-awai-apex#418`, `awai-fs#49/#50`） | §5 次期設計未検証、製品未組込、第三者暗号監査未実施、複数ユーザー/エージェント共有（`AWAI-2815`）未完了 |
| `awai:benchmark-methodology` | `/research/benchmarks/` | `e3` | 再現性・ウォームアップ・パーセンタイル・敗北開示・秘密情報マスキング規約と JSON/EDN/JSONL 生データ（`network-awai-apex#420`） | 現時点でストレージ/相互運用 3 系列のみ接続。ランタイム・合意・エージェント・推論・OS・経済が未接続 |
| `awai:mcp-dapps` | `/research/mcp-dapps/` | `e3` | 規範 5 部アーキテクチャ（SEP-1865 MCP Apps, Agent Plugins v1.0.0, OSDK 決定論的確認, DID/Wallet ローカルファースト, Fail-Closed 権限）と 5 分類タクソノミー（`AWAI-4143/4389`, `network-awai-apex#417`） | 第三者ホスト相互運用未計測（`AWAI-4426` 外部ホストブリッジ待ち）、ランタイムメトリクス未計測、本文に旧 `Syachi` 名称残存 |

### 3.2 不十分（Insufficient: 9 テーマ）

| テーマキー | 公開パス | Tier | ギャップ診断 |
|---|---|---:|---|
| `awai:distributed-runtime` | `/research/runtime/` | `e1` | 15 件 Wasm 文献比較＋理論 10k エージェントメモリ計算のみ（実測ゼロ）。`kotoba-lang` Fast Sandbox 実測（`KOTOBA-1041`）と完全断絶 |
| `awai:consensus` | `/research/consensus/` | `e0` | 計画スタブ（~381 文字）。`kotoba-lang/inga`（2f+1 QC）・Votor+Reth 系・`awai-bitcoin` があるにもかかわらず比較・実測ゼロ（`JUN-1787` Backlog） |
| `awai:languages` | `/research/languages/` | `e0` | 計画スタブ（~364 文字）。`kotoba-lang.org` の Embench / Amu / OaC 根拠への相互リンクゼロ |
| `awai:security` | `/research/security/` | `e0` | 計画スタブ（~356 文字）。Green-Cross（`ADR-2608130100`）、Credential Cards（`ADR-0093`）、ハイブリッド PQC、`cyber-policy.mts`（`JUN-1826`）、`awai-os` 量子暗号調査（`#405`）が未反映。第三者監査ゼロ |
| `awai:agents` | `/research/agents/` | `e0` | 計画スタブ（~473 文字）。同時実行数・RSS・復元時間・API コスト実測ゼロ。`AWAI-4219` Backlog |
| `awai:economy` | `/research/economy/` 等 | `e1` | `/research/economy/` は 353 文字スタブ。白書 v2 は S0 単一オペレータ CFT で、アテステーション・EN ボンドロック・シビル感度未検証（`AWAI-499`, `AWAI-424`） |
| `awai:models-basho-hokusai` | `/basho/`, `/hokusai/` | `e1` | `/research/` 外に孤立。Qwen3.8-Flash-Next（Basho）・MiniMax-H3（Hokusai）のチェックポイント・評価未公開、日本語ニュアンス/安全性/レイテンシ計測ゼロ |
| `awai:physical-ai-giemon-and-glass` | `/giemon/`, `/network/research/awai-glass/` | `e1` | `/research/` 外に孤立。Giemon Spatial 2B v0.1 は 64 学習 / 16 評価の極小合成パイロット（9/16 正解、2026-09-08）。Awai Glass は価格計画のみで実機検証ゼロ |
| `awai:node-readiness-and-anatomy` | `/network/{readiness,anatomy,os}/` | `e2` | **`:retired-premise-drift`（ADR-0011 違反）**: 2026-10-24 時点の旧 NixOS / arm64 Linux VM 記述が残留。現行の Awai OS Meiji（Android/LineageOS 24）+ `awai-vm-android`（Cuttlefish KVM `gad`）への同期と Cell 復旧・Web Bridge 検収が必要 |

### 3.3 欠落（Missing: 9 テーマ — `/research/` に専用トラック不在）

1. `awai:distributed-inference-and-training`: Murakumo M4 16GB Splash+DFlash2 推論プール、Android/7735HS 有界分散学習（`AWAI-3503`）、M4 オフロード（`AWAI-462`）、<=24GB 画像モデル（`KOTOBA-1037`）
2. `awai:post-quantum-bitcoin-and-pqc-migration`: `network-awai/awai-bitcoin`（Bitcoin Core v32.1 PQ ハードフォーク RFC/regtest/signet, `AWAI-4422`）およびハイブリッド X25519+ML-KEM-768 / Ed25519+ML-DSA-65 金庫
3. `awai:android-os-virtualization-and-hw-trust`: Awai OS Meiji（7735HS・moto g05）、Cuttlefish KVM `gad`、Robotnix 2 層キャッシュ、ネスト KVM Windows VM（`AWAI-4442`）、Starlink/eSIM（`AWAI-3896`）
4. `awai:overlay-networking-and-privacy-transport`: Quiet-by-design 通信（`app-kekkai`、未着地 Murakumo QUIC、IPNI/Bitswap/Trustless HTTP メタデータ漏洩耐性、Web Bridge セキュリティ）
5. `awai:well-becoming-system-dynamics-and-global-ontology`: 中核ミッション「collective well-becoming」、`app-world-dynamics`/`app-world-observatory`、`AWAI-3618` 9.5 万法令・UN ISIC/COFOG/ISCO/SDG グローバルオントロジーの定量指標
6. `awai:multilingual-99pct-population-reach`: トップページ目標「人口 99% / 約 1,132 言語」（`awai-culture-pack-spec.md` のカバレッジ未検証注記）を裏付ける低資源 MT・文化的忠実度評価
7. `awai:decentralized-identity-and-epistemic-integrity`: `aozora.app`（AT Protocol PDS/AppView/XRPC）、`app-mikurabe` 比較ナラティブ、`app-hyakka` 出典付き主張グラフ、偽情報・シビル・来歴検証
8. `awai:human-ai-decision-governance`: Manimani Bots Decision Queue、HC-Gate（`AWAI-4352`）、Handan/TOC+Dijkstra（`ADR-0012`）、`requiresOwner` 境界最小化、承認疲労の実証 UX 研究
9. `awai:edge-energy-and-resource-economics`: Awai VM（`/network/os/vm/`）における民生ハードウェア参加時のワット当たりトークン・熱・バッテリー劣化・電力コスト経済性

---

## 4. `kotoba-lang.org` 研究ポートフォリオ詳細（22 テーマ）

### 4.1 十分（Sufficient: 5 テーマ）

| テーマキー | 公開状況 | Tier | 観測された主要根拠 | 開示済み敗北・残余限界 |
|---|---|---:|---|---|
| `kotoba:ontology-as-code-v1` | `/ns/kotoba` 等（本番デプロイ待ち） | `e4` | 純粋 Kotoba S-form on IPLD、9 種互いに素な型付き CID、17 不変条件、`:kotoba/spec-markdown` ゼロドリフト生成、Amu ネイティブ適合性（`KOTOBA-985`, PR #945/#951/#952） | Phase 3 claims 切替進行中、Cloudflare Pages 本番デプロイはオーナー明示承認待ち（`KOTOBA-1023 D6`） |
| `kotoba:fast-sandbox-dual-plane` | **未公開**（repo 内） | `e4` | Wave 1-2 実測（`KRS1` 268 B、Linux warm turn `p50 0.872 ms`、x86_64<->arm64 クロス ISA 再開 5/5 一致 + 18/18 負例拒否、CoW Fork `p50 0.0447 ms`、Android 17 Cuttlefish `254.169 ms`、`KOTOBA-1041`, PR #946/#949/#953） | 同一ハードウェアでの OpenSandbox / Cloudflare Sandbox との直接比較 p95 は `unknown`、`kotoba-lang.org` 未公開 |
| `kotoba:disk-format-and-ipld-layouts` | `/research/disk-format-filesystem-20261201/` | `e4` | `kotoba-lang.org` 唯一の `/research/` 公開論文（L1-L5 分離、5 種互いに素 ID、E1-E4 計測）+ PR #947/#948 の Row/Column DAG・Paged CSR・Merkle B+・Prolly・CARv2 実データ比較 | Amu ネイティブセルフホスト適格性評価進行中（Track 2） |
| `kotoba:capability-security-and-csf2` | `/blog/csf2-attack-graphs/` 等 | `e3` | 機械可読 T1-T8 主張（TCB・負例 CID・残余リスク・禁止絶対表現）、NIST CSF 2.0 攻撃ストーリー、`did:webvh`+VC+Biscuit 組織 ID 仕様 | 機械化健全性証明未実施、第三者ペネトレーションテスト未実施、`kotoba-client-runtime.js` 独立レビュー未了（`KOTOBA-159`） |
| `kotoba:osdk-ts-static-typing-and-lowering` | **未公開**（repo 内） | `e3` | `tsc --strict --checkJs` & E1-E3 エラー捕捉比較と SHA-256 証拠台帳（PR #943） | 本番 `.kotoba -> .mts` 薄い型付きロワリング + SourceMap 未実装、Web 未公開 |

### 4.2 不十分（Insufficient: 9 テーマ）

| テーマキー | 公開状況 | Tier | ギャップ診断 |
|---|---|---:|---|
| `kotoba:research-portal-and-discoverability` | **404** | `e0` | `/research/` 索引ページ不在。6 件以上の 2026-12 研究ドキュメント・オントロジーが Web 未公開 |
| `kotoba:compiler-and-runtime-benchmarks` | `/benchmarks/*.json` | `e2` | **失格・陳腐化**: `compile-wasm-latest.json` が quiet-host 失格（`load1=39.79`）、`domains-latest.json` は `qualified: false`（`load1=13.87->12.38`, 2026-08-29, I/O・並行性 `N/A`）、Wasm >128 関数スケール破綻（`KOTOBA-987`）、Embench main Round 85 `2.954× C`、Wasm 時代再ラベル（`KOTOBA-465`）未了 |
| `kotoba:aiueos-aosp-selfhost-os` | `/aiueos/` | `e2` | 150 宣言 OaC ギャップモデルと 7735HS リファレンス仕様は堅牢だが、厳密互換 `36/1000 bp`（QEMU/OVMF 診断止まり）。7735HS 実機 P5 起動・動的 ELF64/PIC/PLT/GOT・Bionic/ART/Binder・CTS/VTS 未検証（`KOTOBA-296`） |
| `kotoba:code-identity-and-symbol-index` | 未公開 | `e2` | DefCID 設計と 10 クエリ Hermes パイロット（6,580->数百トークン、ファイル読取 0）はあるが、>100k LOC・マルチ LLM・差分 DefCID コンパイル時間計測が不足 |
| `kotoba:inc-ripo-kana-calculus` | 未公開 | `e1` | Kana は実験的 k-row 5-mode 有限プロファイルのみ。Inc/RIPO の Datalog/SPARQL/Foundry OSDK 比較ワークロード計測が不足 |
| `kotoba:block-diffusion-llm-hybrid` | 未公開 | `e1` | `kotoba-lang/dllm-qwen38`（48/64 層 Gated DeltaNet ハイブリッドへの Fast-dLLM v2 適応）はサイトに記述皆無で収束・品質・GGUF 速度計測未公開 |
| `kotoba:context-debt-and-regenerable-software` | 未公開 | `e1` | 11 論文文献精査および 4 条件（A/B/C/D）統制実験（`KOTOBA-1030/1031`）進行中・未公開 |
| `kotoba:wasm-native-browser-engine` | 未公開 | `e1` | `browser`/`dom-gpu`/`cssom` の Web 互換性カバレッジ・CSSOM 正確性・WebGPU 性能・分離ベンチマーク未公開 |
| `kotoba:inga-torihiki-sahai-distributed-primitives` | 未公開 | `e1` | `inga`（2f+1 QC）・`torihiki`（単一オペレータ devnet）・`sahai` の形式安全性/活性証明および比較ベンチマーク未公開 |

### 4.3 欠落（Missing: 8 テーマ）

1. `kotoba:formal-semantics-and-mechanized-soundness`: Lean 4 / Coq / K-framework / SMT による Capability/Effect 封じ込め・狭義アフィン検査・KIR->Wasm/Native 意味保存の機械化証明
2. `kotoba:gpu-npu-kernel-compilation`: `KOTOBA-384`（SPIR-V/MSL）を発展させた Tensor IR・自動微分・SIMD/GPU/NPU コード生成・メモリコアレッシング最適化
3. `kotoba:memory-safety-and-safe-rust-parity`: Region / Linear / Ownership / Perceus RC の体系的比較によるゼロ GC Safe Rust パリティ設計
4. `kotoba:ai-native-pl-evaluation`: 「AI のための Lisp マシン」を裏付ける LLM 合成/修復（`pass@k`、トークン効率、権限昇格の静的拒否率）の対 Python/TS/Rust/Clojure 実証ベンチマーク
5. `kotoba:lisp-machine-image-live-coding-and-replay`: `KRS1` チェックポイントを基盤とするライブイメージ永続化・統合 REPL/デバッガ・決定論的エフェクトリプレイ
6. `kotoba:compiler-optimization-and-polyglot-vm`: Embench `2.954× C` 要因の系統的アブレーション（レジスタ割付・エスケープ解析・LICM・自動ベクトル化）、DefCID 差分コンパイル、ポリグロット VM（`KOTOBA-459`）
7. `kotoba:developer-ergonomics-and-empirical-adoption`: 外部オンボーディング（`KOTOBA-154` 20 名目標）、診断品質、LSP 復旧率の実証 PL/HCI 研究
8. `kotoba:pqc-supply-chain-and-crypto-agility`: デフォルト PQC 署名/検証オーバーヘッド、KSL2/DefCID のサプライチェーン攻撃（slopsquatting 等）耐性、暗号アジリティ移行

---

## 5. Cross-Site Bridge マトリクス（全 12 本）

| Bridge ID | 起点テーマ | 接続先テーマ | 方向 | 現状態 | 断絶・課題の要点 |
|---|---|---|---|---|---|
| `bridge/runtime-to-fast-sandbox` | `kotoba:fast-sandbox-dual-plane` | `awai:distributed-runtime` | Kotoba -> Awai | **disconnected** | `KRS1`/Cuttlefish 実測が `/research/runtime/` に未接続 |
| `bridge/languages-to-oac` | `kotoba:ontology-as-code-v1` | `awai:languages` | Kotoba -> Awai | **disconnected** | 364 文字スタブが `kotoba-lang.org` へ未リンク |
| `bridge/storage-to-disk-format` | `awai:yataverse-storage` | `kotoba:disk-format-and-ipld-layouts` | bidirectional | **partial** | CARv2/IPLD を個別計測中。共通ベクタと相互参照が部分止まり |
| `bridge/security-to-capability-csf2` | `kotoba:capability-security-and-csf2` | `awai:security` | bidirectional | **disconnected** | T1-T8/CSF 2.0 と Green-Cross/Credential Cards/PQC が未統合 |
| `bridge/consensus-to-inga` | `kotoba:inga-torihiki-sahai-distributed-primitives` | `awai:consensus` | bidirectional | **disconnected** | `inga` 2f+1 QC 等が 381 文字スタブから未参照 |
| `bridge/android-os-to-aiueos` | `awai:android-os-virtualization-and-hw-trust` | `kotoba:aiueos-aosp-selfhost-os` | Awai -> Kotoba | **partial** | Awai OS Meiji が Otehon オラクルだが Awai 側に専用研究ページなし |
| `bridge/mcp-dapps-to-osdk-ts` | `kotoba:osdk-ts-static-typing-and-lowering` | `awai:mcp-dapps` | Kotoba -> Awai | **partial** | MCP dApps の OSDK 確認設計に対し `.kotoba->.mts` 研究が未公開 |
| `bridge/agents-to-context-debt` | `kotoba:context-debt-and-regenerable-software` | `awai:agents` | Kotoba -> Awai | **disconnected** | Agent スタブが Context Debt・Symbol Index と未接続 |
| `bridge/benchmarks-to-compiler-benchmarks` | `awai:benchmark-methodology` | `kotoba:compiler-and-runtime-benchmarks` | Awai -> Kotoba | **disconnected** | 敗北開示規約が失格済みコンパイラベンチマークへ未適用 |
| `bridge/inference-to-block-diffusion` | `kotoba:block-diffusion-llm-hybrid` | `awai:distributed-inference-and-training` | bidirectional | **disconnected** | `dllm-qwen38` と Murakumo M4 プールが未統合 |
| `bridge/pqc-bitcoin-to-pqc-supply-chain` | `awai:post-quantum-bitcoin-and-pqc-migration` | `kotoba:pqc-supply-chain-and-crypto-agility` | bidirectional | **disconnected** | 双方とも PQC オーバーヘッド実証が欠落 |
| `bridge/human-ai-gov-to-ai-native-pl` | `awai:human-ai-decision-governance` | `kotoba:ai-native-pl-evaluation` | bidirectional | **disconnected** | Manimani/HC-Gate 統治と LLM 言語評価が双方欠落 |

---

## 6. OaC / OSDK オントロジー設計と 7 つの Fail-Closed 不変条件

- **型付き CID（互いに素）**: `:cid/research-theme`, `:cid/research-gap`, `:cid/research-snapshot`（コア `:cid/evidence`, `:cid/ontology` 等と完全分離）
- **6 クラス / ObjectTypes**: `ResearchSite`, `ResearchPillar`, `ResearchTheme`, `EvidenceArtifact`, `ResearchGap`, `CrossSiteBridge`
- **6 リレーション / LinkTypes**: `belongs-to-site`, `in-pillar`, `supported-by`, `has-gap`, `bridges-to`, `depends-on-theme`
- **4 アクション（`Data != Authority`）**:
  - `RegisterResearchTheme` / `RecordEvidenceArtifact` / `ProposeResearchPublication`（`VALIDATE_ONLY` + `VALIDATE_AND_EXECUTE`, `host-grant-intersection`, `receiptRequired: true`）
  - `EvaluateSufficiencyAndGaps`（`VALIDATE_ONLY` / `replay`, `pure-no-authority`, `receiptRequired: false`）
- **7 不変条件（S-form `.bb` および OSDK `.mts` の双方で同一強制）**:
  1. `:research/no-unqualified-sufficiency`
  2. `:research/missing-theme-has-no-public-page`
  3. `:research/sufficient-requires-defeats-disclosed`
  4. `:research/no-retired-linux-vm-premise`
  5. `:research/scope-owned-orgs-only`
  6. `:research/dag-acyclic`
  7. `:research/data-is-not-authority`

---

## 7. TOC / Dijkstra 依存重み付き 3-Wave ロードマップ（`computed.json` 確定順位）

自律実行可能な工学ギャップ（18 件）と、`requiresOwner: true` オーナー承認/実機/外部監査ゲート（3 件）を厳格に分離した優先順位を示す。

### 7.1 自律実行可能ギャップ（`engineeringControllable: true`, 18 件）

#### Wave 1: 公開・索引・ベンチマーク再適格化・前提同期（即時着手の最高レバレッジ 6 件）

| 順位 | Gap ID | 対象サイト | 種別 | 工数 | 下流依存数 | TOC レバレッジ | Dijkstra 優先度 |
|---:|---|---|---|---:|---:|---:|---:|
| **#1** | `gap/awai-node-readiness-adr0011-sync` | `awai.network` | `retired-premise-drift` | 5 | 2 | 1,890 | **37,800** |
| **#2** | `gap/awai-languages-security-stub-sync` | `awai.network` | `cross-site-disconnected` | 6 | 3 | 1,765 | **29,417** |
| **#3** | `gap/kotoba-research-index-404` | `kotoba-lang.org` | `publication-missing` | 6 | 1 | 1,535 | **25,583** |
| **#4** | `gap/kotoba-fast-sandbox-head-to-head-and-publish` | `kotoba-lang.org` | `publication-missing` | 8 | 4 | 1,998 | **24,975** |
| **#5** | `gap/kotoba-benchmarks-quiet-host-requalify` | `kotoba-lang.org` | `benchmark-disqualified` | 10 | 4 | 2,324 | **23,240** |
| **#6** | `gap/awai-runtime-connect-fast-sandbox` | `awai.network` | `cross-site-disconnected` | 7 | 0 | 1,010 | **14,429** |

#### Wave 2: 既存計画スタブ・パイロットの実測化（6 件）

| 順位 | Gap ID | 対象サイト | 工数 | 下流依存数 | Dijkstra 優先度 | Linear |
|---:|---|---|---:|---:|---:|---|
| **#7** | `gap/awai-agents-empirical-benchmarks` | `awai.network` | 12 | 1 | **10,133** | `AWAI-4219` |
| **#8** | `gap/models-basho-hokusai-and-dllm-evals` | `kotoba-lang.org` | 15 | 2 | **8,227** | `KOTOBA-1037` |
| **#9** | `gap/awai-consensus-and-inga-proofs` | `awai.network` | 14 | 2 | **8,224** | `JUN-1787` |
| **#10** | `gap/kotoba-context-debt-and-symbol-index-scale` | `kotoba-lang.org` | 14 | 1 | **7,000** | `KOTOBA-1030`, `KOTOBA-1031` |
| **#11** | `gap/kotoba-inc-kana-and-browser-benchmarks` | `kotoba-lang.org` | 16 | 0 | **4,563** | `KOTOBA-1013`, `KOTOBA-1038`, `KOTOBA-222`, `KOTOBA-421` |
| **#12** | `gap/awai-economy-sybil-and-attestation-sim` | `awai.network` | 16 | 1 | **3,692** | `AWAI-499`, `AWAI-424` |

#### Wave 3: 欠落基礎研究トラックの立ち上げ（6 件）

| 順位 | Gap ID | 対象サイト | 工数 | 下流依存数 | Dijkstra 優先度 | Linear |
|---:|---|---|---:|---:|---:|---|
| **#13** | `gap/awai-android-vm-and-edge-inference-tracks` | `awai.network` | 20 | 1 | **5,287** | `AWAI-3503`, `AWAI-462`, `AWAI-4442`, `AWAI-3896` |
| **#14** | `gap/kotoba-formal-semantics-and-memory-safety` | `kotoba-lang.org` | 24 | 1 | **5,283** | — |
| **#15** | `gap/kotoba-compiler-opt-and-gpu-npu-track` | `kotoba-lang.org` | 22 | 1 | **4,600** | `KOTOBA-459`, `KOTOBA-384` |
| **#16** | `gap/pqc-bitcoin-vault-and-ksl2-supply-chain` | `awai.network` | 18 | 0 | **4,524** | `AWAI-4422`, `KOTOBA-989` |
| **#17** | `gap/kotoba-lisp-machine-live-image-track` | `kotoba-lang.org` | 18 | 0 | **4,278** | `KOTOBA-1041` |
| **#18** | `gap/awai-overlay-transport-and-epistemic-tracks` | `awai.network` | 22 | 0 | **2,000** | `AWAI-3618` |

### 7.2 オーナー承認・実機・外部監査ゲート（`requiresOwner: true`, 3 件）

| 順位 | Wave | Gap ID | 内容 | Linear |
|---:|---|---|---|---|
| **#1** | `wave-1` | `gap/owner-site-deploy-and-external-audit` | サイト本番デプロイ（`KOTOBA-1023 D6`）・Yataverse 本番 Worker デプロイ（`AWAI-4438`）・第三者暗号/ペネトレーション監査 | `AWAI-4438`, `KOTOBA-1023`, `KOTOBA-159` |
| **#2** | `wave-2` | `gap/kotoba-aiueos-7735hs-p5-hardware-gate` | AMD Ryzen 7 7735HS 実機 P5 起動・動的 ELF64/PIC/PLT/GOT・CTS/VTS 検収（`KOTOBA-296`） | `KOTOBA-1045`, `KOTOBA-296`, `KOTOBA-1036` |
| **#3** | `wave-3` | `gap/human-ai-gov-ai-pl-and-dev-ergonomics` | Manimani Bots/HC-Gate 承認疲労 UX・外部 20 名オンボーディング（`KOTOBA-154`）・AI-Native PL 実証 | `AWAI-4352`, `KOTOBA-154`, `KOTOBA-988` |

---

## 8. 再現可能な検証コマンド

```text
# 既存コア OaC & spec-markdown 適合性チェック
bb scripts/check-ontology-as-code-conformance.bb check

# Research Portfolio OaC 適合性チェック（正例 2 + 負例 10、全 7 不変条件）
bb scripts/check-research-portfolio-oac.bb check

# OSDK 評価・44/44 S-form パリティ・computed.json ゼロドリフト検証
node docs/research-portfolio-osdk/compute.mts --check

# OSDK 単体・負例 Fail-Closed テスト（11/11 PASS）
node --test docs/research-portfolio-osdk/research-portfolio.test.mts
```
