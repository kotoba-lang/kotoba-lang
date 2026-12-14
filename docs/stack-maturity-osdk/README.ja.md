# Kotoba / Amu / AIUEOS Stack Maturity OSDK モデル (`kotoba.stack-maturity-osdk/v1`)

- **追跡 Linear Issue**: `KOTOBA-1045`, `KOTOBA-987`, `KOTOBA-988`, `KOTOBA-989`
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

## 3. オーナー確定 物理リファレンスマシン & Otehon（2026-12-15）

- **物理リファレンスマシン**: **AMD Ryzen 7 7735HS (`x86_64`)**
  - CPU: Rembrandt-R Zen 3+ 8C/16T / GPU: Radeon 680M (Yellow Carp RDNA2)
  - ストレージ: 256 GB **512e** NVMe（14 パーティション A/B GPT）
  - NIC: Realtek `r8169` + Intel `e1000e` / `igc` / セキュアブート: UEFI Secure Boot (`PK` / `KEK` / `db`)
- **Otehon 基準**: **LineageOS 24（`network-awai/awai-os` / Awai OS Meiji）**（仕様・オラクル専用、`runtimeFallbackAllowed: false`）
- **物理 P5 状態**: `physicalP5Verified: false`（`requiresOwnerPhysicalGate: true`）

## 4. ファイル構成と実行コマンド

- [`ontology.mts`](ontology.mts): Palantir OSDK ObjectType / LinkType / ActionType スキーマおよび型定義
- [`maturity-data.mts`](maturity-data.mts): 3 領域 × 8 次元（1,000 bp）・計 30 対象（対象 3 + 比較 27）・TOC/Dijkstra ロードマップ・7735HS 確定仕様
- [`compute.mts`](compute.mts): デュアルスコア計算・TOC ボトルネック・Dijkstra 最短工数経路・リポジトリ整合性検証（`lang/surface-status.edn`, `lang/aiueos-aosp-compat-ontology.kotoba`, `docs/maturity.md`）
- [`maturity.test.mts`](maturity.test.mts): 正例・リポジトリ整合性・Fail-Closed 負例テスト（重み != 1000 bp、スコア範囲外、KOTOBA-296 混同、Dijkstra 非正工数、依存循環）

```text
node docs/stack-maturity-osdk/compute.mts
node docs/stack-maturity-osdk/compute.mts --json
node --test docs/stack-maturity-osdk/maturity.test.mts
```

## 関連ドキュメント

- [Maturity and comparison](../maturity.md)
- [Kotoba LSP setup and diagnostics guide](../tooling/lsp-setup.md)
- [AIUEOS × AOSP / LineageOS 24 互換性 OaC レポート](../aiueos-aosp-lineageos-compat-project-20261214.ja.md)
