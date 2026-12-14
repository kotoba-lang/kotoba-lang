# Kotoba / Amu / AIUEOS Stack Maturity OSDK モデル (`kotoba.stack-maturity-osdk/v1`)

- **追跡 Linear Issue**: `KOTOBA-1045`, `KOTOBA-987`, `KOTOBA-988`, `KOTOBA-989`, `KOTOBA-990`, `KOTOBA-991`, `KOTOBA-1036`, `KOTOBA-296`
- **Handan TOC Scope**: `codex:KOTOBA-1045`
- **実装形式**: 純粋 `.mts`（ゼロ `.sh`・ゼロ `.mjs`・ゼロ外部依存、Node 22/26 ネイティブ TypeScript 実行対応）

## 1. 目的と 2 軸分離の原則

本ディレクトリは、**Kotoba（言語）**・**Amu（セルフホストコンパイラ）**・**AIUEOS（セルフホスト OS）** の成熟度を、各領域 9 種の比較ベースラインと 8 次元（厳密合計 **1,000 bp**）で定量評価する Palantir OSDK 整合モデルを定義する。

以下の 2 指標を**厳格に分離**して算出する（1 スコアへ混同しない）。主指標は [`docs/system-dynamics/kotoba-lang-maturity.md`](../system-dynamics/kotoba-lang-maturity.md) に準拠した **重み付き幾何平均（Weighted Geometric Mean）** とし、強い仕様・安全性軸が弱い標準ライブラリ・LSP・実機・採用ボトルネックを隠蔽しない設計とする（重み付き算術平均は補助指標のみ・AM-GM 不等式 `GeoMean <= ArithMean` をテストで検証、`score === 0` の生値は保持したまま `zeroDimensions` に明示し log-sum 内部のみ `Math.max(score, 1)` を使用）：

1. **`Engineering Readiness`（目標 `>= 90`、幾何平均）**: PR・CI・KVM 検証で自律改善可能な工学次元（各領域 `800 bp`）の重み付き幾何平均スコア。
2. **`Full World-Class Maturity`（全 `1,000 bp`、幾何平均 / `L0–L5`・`TRL 1–9`）**: 上記に加え、**`requiresOwner: true` の物理実機ブート（AMD Ryzen 7 7735HS P5）**・**外部人間ユーザー検証（`D6 >= 3` 名）**・**外部本番 SLO** を含む総合幾何平均スコア。

## 2. 3 領域・8 次元ルーブリック（各 1,000 bp）と比較対象（各 9 種）

| 領域 | 対象 | 比較ベースライン（9 種） | 工学次元 (`800 bp`) | オーナー / 外部ゲート (`200 bp`) |
|---|---|---|---|---|
| `language` | **Kotoba** | Rust, Go, TypeScript, OCaml, Clojure, Zig, Lean 4, Unison, Koka | 仕様・型/Effect/Capability・標準ライブラリ/I-O・LSP/診断・適合性/クロスプラットフォーム・パッケージ/ロック | D6 外部ユーザー検証 (`>= 3` 名) / 外部エコシステム・本番 SLO |
| `compiler` | **Amu** | Clang/LLVM, rustc, Go gc, Zig compiler, OCaml ocamlopt, CompCert, Cranelift, QBE, TinyCC | セルフホスト F1=F2=F3・マルチ ISA・最適化/性能・ELF64/PIC/ABI・検証/来歴・診断/KSL2 | 7735HS 実機ブート署名 (`requiresOwner`) / 独立リリース SLO |
| `os` | **AIUEOS** | Linux, Android AOSP / LineageOS 24, ChromeOS, FreeBSD, Fuchsia/Zircon, seL4, SerenityOS, Redox OS, xv6 | C-Free カーネル/W^X・SMP/Binder/Syscall・検証ブート/Grant・ドライバ (※)・ランタイム/LineageOS 24 互換・`awai-vm-android` KVM オラクル | 7735HS 実機 P5 ゲート (`hardwareGateScore`, KOTOBA-296) / 外部フリート OTA・本番 SLO |

> ※ **KOTOBA-296 混同防止不変条件（Fail-Closed）**: `strictHardwareVerified === false` の場合、`hardwareGateScore > 0`・`hardwareValidationSignoff > 0`・`hardwareDrivers > 15` はすべて即座にエラー（`KOTOBA_296_HARDWARE_CONFLATION`）として拒否される。

## 3. Wave 1–3 統合 Before / After 実測値（`node docs/stack-maturity-osdk/compute.mts`）

`#954` 再校正初期値と、4 リポジトリ横断の Wave 1–3 マージ済み証拠を統合した現在値（2026-12-15 時点）の比較を示す。**`kotoba-lang/kotoba#1414`（MQ 位置 3）・`#1415`（MQ 位置 4）はライブ確認時点で `OPEN / MERGEABLE in kotoba MQ` のため、`main` マージ済みとして計上していない**（ゼロ水増し・KOTOBA-296 厳守）。

| 領域 | 対象 | Before (`#954` 初期値) Eng Geo / Full Geo | After (Wave 1–3 統合) Eng Geo (Arith) | After (Wave 1–3 統合) Full Geo (Arith) | Level / TRL | Zero Dims | Eng Dijkstra (`-> 90+`) | Full Dijkstra (`-> 90+`) |
|---|---|---:|---:|---:|---|---|---|---|
| `language` | **Kotoba** | `52.48` / `37.52` | **`62.36`** (`64.63`) `#10/10` | **`43.07`** (`53.70`) `#10/10` | `L2 / TRL 5` | `none` | `62.36 -> 93.24` (`effort=62`, `reached=true`) | `43.07 -> 92.59` (`effort=162`, `ownerGates=true`) |
| `compiler` | **Amu** | `49.66` / `30.36` | **`63.92`** (`65.88`) `#10/10` | **`37.16`** (`54.50`) `#10/10` | `L2 / TRL 4` | `hardwareValidationSignoff` | `63.92 -> 92.37` (`effort=84`, `reached=true`) | `37.16 -> 92.30` (`effort=164`, `ownerGates=true`) |
| `os` | **AIUEOS** | `25.99` / `16.68` | **`37.96`** (`42.63`) `#9/10` | **`22.58`** (`34.90`) `#9/10` | `L1 / TRL 3` | `hardwareGateScore` | `37.96 -> 52.54` (`effort=34`, `reached=false`) | `22.58 -> 92.20` (`effort=190`, `ownerGates=true`) |

### 反映済み Wave 1–3 マージ証拠（未マージ MQ は明確に分離）

- **Kotoba (`kotoba-lang/kotoba-lang`)**:
  - マージ済み: `#954` (`0c9edd8b`), `#955` (`dffdea61`), `#957` (`ad51ca24`: `tools/kotoba-pkg-registry.mts` `9/9`・CIDv1 整合・負例 13 件・`pkg_lock_verifier.kotoba`), `#958` (`64c2a7aa`: `KotobaseSnapshotBridge`・BLAKE3+Zstd CARv2 `0x0401`), `#959` (`eb2e2215`: `tools/kotoba-fmt-lint.mts` `15/15`・17 `.kotoba` 冪等・`diag_lint_rules.kotoba`・`18/18` ネイティブスイート通過)。
  - 未マージ（未計上）: `kotoba-lang/kotoba#1415`（常駐増分 LSP `0.249 ms`・Amu 優先 CLI ブリッジ `12/12`）は `OPEN / MERGEABLE in kotoba MQ`（位置 4）のため、`diagnosticsToolingLsp` は `48` に留める。
- **Amu (`kotoba-lang/amu`)**:
  - マージ済み: `#1925` (`b8926980`: `aarch64-aiueos-kernel-v1` `ET_REL` + SMP バリア), `#1926` (`eb4c7e91`: AC1–AC4/AC7 修正・`F1 == F2`・ELF64 `.symtab`/DWARF v4 `.debug_line`・`definition-cache-build` `2.11x`・ADR-0410 `20261215`・`14/14`), `#1927` (`f336d1ef`: Lean 4.21.0 3 パッケージ証明 `0 sorry`/`0` カスタム公理・Release-CLI Embench `7/7` バイト一致 `1.158x`/`1.215x` ※M104 ではなくリリース CLI サブセット), `#1928` (`178c0059`: `tools/elf64-et-dyn-emitter.mts` `15/15`・`EM_AARCH64`/`EM_X86_64` `ET_DYN` `.so`・W^X/RELRO/NX・ゼロ `DT_TEXTREL`)。
- **AIUEOS (`kotoba-lang/kotoba-lang`, `kotoba-lang/aiueos`, `kotoba-lang/kotoba`)**:
  - マージ済み: `kotoba-lang#956` (`cb806a61`: `lang/aiueos-aosp-compat-ontology.kotoba` Wave 3 再計算 `strict-compat-bp=52/1000`, `foundation-qemu-bp=263/1000`, `C-free Kotoba ratio=489 bp`), `aiueos#544` (`b1e943b0`: QEMU 11.1.3 `q35` + OVMF + 512e 14-part GPT + QMP 8 PCIe `47/47`), `#545` (`1fbbb12b`: Secure Boot + AVB 2.0 + Green-Cross `ZERO_PRIVATE_KEYS` `54/54`), `#546` (`bbde4036`: 5 ゲート 7735HS P5 準備スイート `61/61`), `#547` (`bae3c442`: Gate F 前実機ギャップ 11/14 解消・76 プロトコル検査 `69/69`・36 サーフェス `28/3/5`), `#548` (`d7aefd4b`: Gate G UI/Shell/WebView ヘッドレス契約 `L7.2`/`L9.1`/`L9.4`・7 ゲート `76/76`・`headlessProtocolContractVerifiedCount=3`, `interactiveCuttlefishGuiVerifiedCount=0`, CID `bafyreifycryt6wfzfm5ek36nwgnzrlkw65mutpojaqp7u4lxhxak2bwbea`), `kotoba#1409` (`fa4cb487`), `kotoba#1410` (`a6fc85e5`: Wave 2C L6–L7 純 Kotoba 互換コア)。
  - 未マージ（未計上）: `kotoba-lang/kotoba#1414`（7735HS 物理仕様・純 Kotoba `x86_64` ハードウェア `.o` コア 4 種）は `OPEN / MERGEABLE in kotoba MQ`（位置 3）のため、`kernelMemoryIsolation` は `44`、`hardwareDrivers` は KOTOBA-296 上限内の `14` に留める。

### 残存 `requiresOwner` ゲート（自律エージェントのみで解除不可）

1. **物理 AMD Ryzen 7 7735HS P5 実機ブート (`KOTOBA-1036` / `KOTOBA-296`)**: `strictHardwareVerified: false`, `hardwareGateScore: 0`, `hardwareValidationSignoff: 0`, `hardwareDrivers: 14 <= 15`。オーナーによる実機 P5 署名レシート受領まで上限維持。
2. **対話型 Cuttlefish GUI 検証 (`0/3`)**: `aiueos#548` Gate G でヘッドレスプロトコル契約は `3/3` 検証済みだが、対話型 Cuttlefish GUI 検証は `interactiveCuttlefishGuiVerifiedCount=0`。
3. **D6 外部人間ユーザー検証 (`>= 3` 名)**: `externalUserValidation: 12`（`docs/user-validation.edn` にて独立外部人間 3 名以上による 4 タスク検証が必要、エージェント代理不可）。
4. **外部本番 SLO / 独立リリース適格化**: `ecosystemProductionSlo: 8`・`releaseEcosystemSlo: 18`（`native-product.json` qualified フラグ `false`）・`externalProductionSlo: 8`。

## 4. オーナー確定 物理リファレンスマシン & Otehon（2026-12-15）

- **物理リファレンスマシン**: **AMD Ryzen 7 7735HS (`x86_64`)**
  - CPU: Rembrandt-R Zen 3+ 8C/16T / GPU: Radeon 680M (Yellow Carp RDNA2)
  - ストレージ: 256 GB **512e** NVMe（14 パーティション A/B GPT）
  - NIC: Realtek `r8169` + Intel `e1000e` / `igc` / セキュアブート: UEFI Secure Boot (`PK` / `KEK` / `db`)
- **Otehon 基準**: **LineageOS 24（`network-awai/awai-os` / Awai OS Meiji）**（仕様・オラクル専用、`runtimeFallbackAllowed: false`）
- **物理 P5 状態**: `physicalP5Verified: false`（`requiresOwnerPhysicalGate: true`）

## 5. ファイル構成と実行コマンド

- [`ontology.mts`](ontology.mts): Palantir OSDK ObjectType / LinkType / ActionType スキーマおよび型定義
- [`maturity-data.mts`](maturity-data.mts): 3 領域 × 8 次元（1,000 bp）・計 30 対象（対象 3 + 比較 27）・TOC/Dijkstra ロードマップ・7735HS 確定仕様
- [`compute.mts`](compute.mts): デュアルスコア計算・TOC ボトルネック・Dijkstra 最短工数経路・リポジトリ整合性検証（`lang/surface-status.edn`, `native/native.json` stdlib 5 スイート + Wave 3 ツーリング 2 スイート, `tools/kotoba-pkg-registry.mts` & `tools/kotoba-fmt-lint.mts` 実在確認, `lang/aiueos-aosp-compat-ontology.kotoba`, `docs/maturity.md`）
- [`maturity.test.mts`](maturity.test.mts): 正例・Wave 1–3 証拠整合性・リポジトリ整合性・Fail-Closed 負例テスト（重み != 1000 bp、スコア範囲外、KOTOBA-296 混同 3 種、Dijkstra 非正工数、依存循環）

```text
node docs/stack-maturity-osdk/compute.mts
node docs/stack-maturity-osdk/compute.mts --json
node --test docs/stack-maturity-osdk/maturity.test.mts
```

## 関連ドキュメント

- [Maturity and comparison](../maturity.md)
- [Kotoba LSP setup and diagnostics guide](../tooling/lsp-setup.md)
- [AIUEOS × AOSP / LineageOS 24 互換性 OaC レポート](../aiueos-aosp-lineageos-compat-project-20261214.ja.md)
