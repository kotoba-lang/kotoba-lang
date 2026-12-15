# Kotoba / Amu / AIUEOS Stack Maturity OSDK モデル (`kotoba.stack-maturity-osdk/v1`)

- **追跡 Linear Issue**: `KOTOBA-1045`, `KOTOBA-1046`, `KOTOBA-987`, `KOTOBA-988`, `KOTOBA-989`, `KOTOBA-990`, `KOTOBA-991`, `KOTOBA-1036`, `KOTOBA-296`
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

## 3. 3 段階推移実測値（`#954` 初期値 -> `#963` Wave 1–3 Pre-MQ -> **Wave 4 Post-MQ**）

`node docs/stack-maturity-osdk/compute.mts` により決定論的に算出した 3 段階推移を示す。すべての計上は 4 リポジトリ（`kotoba-lang`, `amu`, `aiueos`, `kotoba`）の **`main` マージ済みコミットのみ** に基づく（ゼロ水増し・KOTOBA-296 厳守）。

| 領域 | 対象 | `#954` 初期値 Eng / Full Geo | `#963` Wave 1–3 Pre-MQ Eng / Full Geo | **Wave 4 Post-MQ Eng Geo (Arith)** | **Wave 4 Post-MQ Full Geo (Arith)** | Level / TRL | Zero Dims | Eng Dijkstra (`-> 90+`) | Full Dijkstra (`-> 90+`) |
|---|---|---:|---:|---:|---:|---|---|---|---|
| `language` | **Kotoba** | `52.48` / `37.52` | `62.36` / `43.07` | **`65.23`** (`67.13`) `#10/10` | **`44.64`** (`55.70`) `#10/10` | `L2 / TRL 5` | `none` | `65.23 -> 93.24` (`effort=56`, `reached=true`) | `44.64 -> 92.59` (`effort=156`, `ownerGates=true`) |
| `compiler` | **Amu** | `49.66` / `30.36` | `63.92` / `37.16` | **`65.42`** (`67.63`) `#10/10` | **`37.85`** (`55.90`) `#10/10` | `L2 / TRL 4` | `hardwareValidationSignoff` | `65.42 -> 92.74` (`effort=78`, `reached=true`) | `37.85 -> 92.59` (`effort=158`, `ownerGates=true`) |
| `os` | **AIUEOS** | `25.99` / `16.68` | `37.96` / `22.58` | **`44.20`** (`49.63`) `#9/10` | **`25.51`** (`40.50`) `#9/10` | `L1 / TRL 3` | `hardwareGateScore` | `44.20 -> 55.34` (`effort=26`, `reached=false`) | `25.51 -> 92.20` (`effort=176`, `ownerGates=true`) |

### 反映済み Wave 1–4 `main` マージ証拠（`#1411–#1418`, `amu#1929`, `kotoba-lang#967`）

- **Kotoba (`kotoba-lang/kotoba-lang`, `kotoba-lang/kotoba`)**:
  - Wave 1–3 (`#963`): `kotoba-lang#954` (`0c9edd8b`), `#955` (`dffdea61`), `#957` (`ad51ca24`: `tools/kotoba-pkg-registry.mts` `9/9`・CIDv1 整合・負例 13 件・`pkg_lock_verifier.kotoba`), `#958` (`64c2a7aa`: `KotobaseSnapshotBridge`・BLAKE3+Zstd CARv2 `0x0401`), `#959` (`eb2e2215`: `tools/kotoba-fmt-lint.mts` `15/15`・17 `.kotoba` 冪等・`diag_lint_rules.kotoba`・`18/18` ネイティブスイート通過)。
  - **Wave 4 Post-MQ 新規反映**: `kotoba-lang/kotoba#1415` (`6521008b`, `2026-12-14T22:40:02Z`: 常駐増分 stdio LSP `tools/kotoba-lsp-server.mts` 中央値 `0.249 ms`・KBB/JVM フォールバック `0` + ネイティブ Amu 優先 CLI ブリッジ `tools/kotoba-native-cli.mts` `12/12` 通過) -> `diagnosticsToolingLsp: 48 -> 64`。より深いマクロ/型ホバー・リファクタリングおよび IDE マーケットプレイスは未完、`stdlibCoreLibraries: 44` 他すべての次元・D6/外部 SLO は据え置き。
- **Amu (`kotoba-lang/amu`, `kotoba-lang/kotoba`)**:
  - Wave 1–3 (`#963`): `amu#1925` (`b8926980`: `aarch64-aiueos-kernel-v1` `ET_REL` + SMP バリア), `#1926` (`eb4c7e91`: AC1–AC4/AC7 修正・`F1 == F2`・ELF64 `.symtab`/DWARF v4 `.debug_line`・`definition-cache-build` `2.11x`・ADR-0410 `20261215`・`14/14`), `#1927` (`f336d1ef`: Lean 4.21.0 3 パッケージ証明 `0 sorry`/`0` カスタム公理・Release-CLI Embench `7/7` バイト一致 `1.158x`/`1.215x` ※M104 ではなくリリース CLI サブセット), `#1928` (`178c0059`: `tools/elf64-et-dyn-emitter.mts` `15/15`・`EM_AARCH64`/`EM_X86_64` `ET_DYN` `.so`・W^X/RELRO/NX・ゼロ `DT_TEXTREL`)。
  - **Wave 4 Post-MQ 新規反映**: `kotoba-lang/kotoba#1418` (`38d703d2`, `2026-12-15T03:02:46Z`: 残存最終 8 件のレガシー `:kotoba-compiler/v1` 来歴オブジェクトを完全廃止し **`110/110`（100% Amu セルフホスト来歴）** 達成) + `kotoba-lang/amu#1929` (`3c9eaa2f`: `aiueos-object` プライベートヘルパ引数上限 8 拡張・`f32-min/max`・シフト監査) -> `selfhostBootstrapRepro: 88 -> 94`; `kotoba-lang/kotoba#1417` (`2ccf113d`, `2026-12-15T02:37:23Z`: Amu コンパイル済み純 Kotoba ELF64 `ET_REL` 4 オブジェクトの実 `KERNEL.ELF` リンク・4 KiB W^X・`gad` KVM + macOS ライブ `CR0.WP=1`/`EFER.NXE=1` QEMU ブート実証) -> `abiLinkingInterop: 56 -> 60`。`hardwareValidationSignoff: 0`（KOTOBA-296）・`releaseEcosystemSlo: 18` は厳格に据え置き。
- **AIUEOS (`kotoba-lang/kotoba-lang`, `kotoba-lang/aiueos`, `kotoba-lang/kotoba`)**:
  - Wave 1–3 (`#963`): `kotoba-lang#956` (`cb806a61`: `strict=52/1000`, `qemu=263/1000`, `C-free=489 bp`), `aiueos#544–#548`（7 ゲート 7735HS P5 準備 & ヘッドレス契約 `76/76`・`headlessProtocolContractVerifiedCount=3`, `interactiveCuttlefishGuiVerifiedCount=0`, CID `bafyreifycryt6wfzfm5ek36nwgnzrlkw65mutpojaqp7u4lxhxak2bwbea`）, `kotoba#1409` (`fa4cb487`), `#1410` (`a6fc85e5`)。
  - **Wave 4 Post-MQ 新規反映**: `kotoba-lang#967` (`63909d71`: Wave 4 OaC 再計算 `:cid/ontology=bafyreibayzeajsmbzrfks7viqjztjio6knrscdskbqflwsr5ckssfvr3wi`, **`strict-compat-bp=69/1000` [+17 bp]**, `remaining-gap-bp=931/1000`, **`foundation-qemu-bp=420/1000` [+157 bp]**, `x86_64=256 bp`/`aarch64=82 bp`, **C-free `Kotoba/(Kotoba+C/asm) = 515 bp > 50%` [`66,502 / 128,894`]**, `os/aiueos/aarch64/` `495 bp` [`1,110` LOC], `physical-p5-verified: false`, `physicalScorePct=0`), `kotoba#1411` (`36cbeeb`: L8–L9 純 Kotoba コア), `#1412` (`28738df2`: L2 MM/sched & L5 Treble VINTF/HAL 純 Kotoba コア), `#1413` (`e75534c7`: Wave 2D `aarch64` カーネルコア `495 bp`), `#1414` (`5d46a079`, `2026-12-14T20:54:20Z`: 7735HS 物理仕様 `physicalScorePct=0` + C-free `x86_64` ハードウェア `.o` コア 4 種 `1,582` LOC), `#1417` (`2ccf113d`: 4 純 Kotoba `.o` の実 `KERNEL.ELF` W^X リンク + `gad` KVM/macOS デュアルホスト QEMU ライブブート), `#1418` (`38d703d2`: `110/110` Amu セルフホスト来歴) -> `kernelMemoryIsolation: 44 -> 58`, `schedIpcSyscallAbi: 34 -> 44`, `securityVerifiedBoot: 56 -> 60`, `runtimeAppCompat: 34 -> 42`, `oracleVerificationCi: 80 -> 84`。**`hardwareDrivers: 14` (`<= 15`), `hardwareGateScore: 0`, `strictHardwareVerified: false`, `externalProductionSlo: 8` は KOTOBA-296 により厳格に据え置き**。

### 残存 `requiresOwner` ゲート（自律エージェントのみで解除不可）

1. **物理 AMD Ryzen 7 7735HS P5 実機ブート (`KOTOBA-1036` / `KOTOBA-296`)**: `strictHardwareVerified: false`, `hardwareGateScore: 0`, `hardwareValidationSignoff: 0`, `hardwareDrivers: 14 <= 15`, `physicalScorePct=0`。オーナーによる実機 P5 署名レシート受領まで上限維持。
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
- [`maturity.test.mts`](maturity.test.mts): 正例・Wave 1–4 証拠整合性・リポジトリ整合性・Fail-Closed 負例テスト（重み != 1000 bp、スコア範囲外、KOTOBA-296 混同 3 種、Dijkstra 非正工数、依存循環）

```text
node docs/stack-maturity-osdk/compute.mts
node docs/stack-maturity-osdk/compute.mts --json
node --test docs/stack-maturity-osdk/maturity.test.mts
```

## 関連ドキュメント

- [Maturity and comparison](../maturity.md)
- [Kotoba LSP setup and diagnostics guide](../tooling/lsp-setup.md)
- [AIUEOS × AOSP / LineageOS 24 互換性 OaC レポート](../aiueos-aosp-lineageos-compat-project-20261214.ja.md)
