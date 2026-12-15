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

## 3. 4 段階推移実測値（`#954` 初期値 -> `#963` Wave 1–3 -> `#968` Wave 4 Post-MQ -> **Wave 5**）

`node docs/stack-maturity-osdk/compute.mts` により決定論的に算出した 4 段階推移を示す。すべての計上は 4 リポジトリ（`kotoba-lang`, `amu`, `aiueos`, `kotoba`）の **`main` マージ済みコミットのみ** に基づく（ゼロ水増し・KOTOBA-296 厳守）。

| 領域 | 対象 | `#954` Eng / Full | `#963` W1–3 Eng / Full | `#968` W4 Eng / Full | **Wave 5 Eng Geo (Arith)** | **Wave 5 Full Geo (Arith)** | Level / TRL | Zero Dims | Eng Dijkstra (`-> 90+`) | Full Dijkstra (`-> 90+`) |
|---|---|---:|---:|---:|---:|---:|---|---|---|---|
| `language` | **Kotoba** | `52.48` / `37.52` | `62.36` / `43.07` | `65.23` / `44.64` | **`80.12`** (`80.38`) **`#8/10`** | **`52.63`** (`66.30`) `#10/10` | **`L3 / TRL 6`** | `none` | `80.12 -> 90.52` (`effort=26`, `reached=true`) | `52.63 -> 93.67` (`effort=140`, `ownerGates=true`) |
| `compiler` | **Amu** | `49.66` / `30.36` | `63.92` / `37.16` | `65.42` / `37.85` | **`77.07`** (`77.88`) **`#8/10`** | **`43.15`** (`64.10`) `#10/10` | **`L2 / TRL 5`** | `hardwareValidationSignoff` | `77.07 -> 91.52` (`effort=62`, `reached=true`) | `43.15 -> 93.84` (`effort=152`, `ownerGates=true`) |
| `os` | **AIUEOS** | `25.99` / `16.68` | `37.96` / `22.58` | `44.20` / `25.51` | **`54.26`** (`61.63`) `#9/10` | **`30.05`** (`50.10`) `#9/10` | **`L2 / TRL 4`** | `hardwareGateScore` | `54.26 -> 62.38` (`effort=22`, `reached=false` per KOTOBA-296) | `30.05 -> 93.74` (`effort=166`, `ownerGates=true`) |

### 反映済み Wave 5 `main` マージ証拠（`kotoba-lang#969`, `kotoba#1419`, `amu#1930`, `amu#1931`, `aiueos#549`）

- **Kotoba (`kotoba-lang/kotoba-lang#969` `405c23e4`, `kotoba-lang/kotoba#1419` `0c4f6475`)**:
  - `kotoba-lang#969`: Amu ネイティブ標準庫 3 スイート（`stdlib_bytes_codec` UTF-8/Base64URL/Hex/LEB128/DAG-CBOR、`stdlib_time_chan_conc` fuel-metered 時刻/チャネル/構造化並行、`stdlib_path_json_crypto` 安全パス/JSON+EDN/HMAC-HKDF-SHA256 -> `scripts/native_check.py` **`21/21`** `check=ok run=0`）＋ `tools/kotoba-pkg-registry.mts` 実 `Ed25519` 署名検証・CARv2 pack/unpack・CycloneDX/SLSA SBOM（`31/31`）＋ `tools/kotoba-conformance-runner.mts`（`15/15`）。
  - `kotoba#1419`（`0c4f6475`）: 常駐 LSP v2（`workspace/symbol`, cross-file `definition`/`references`, `completion`, `signatureHelp`, rich `hover`, `prepareRename`/`rename`, `codeAction`, `formatting`, `inlayHint`、中央値 `0.214 ms < 5 ms`）＆ Native Amu 優先 CLI v2（`fmt`/`lint`/`test`/`pkg-verify`、`--kbb` exit 2 拒否、`19/19`）。D6 (`12`) / 外部本番 SLO (`8`) は据え置き。
- **Amu (`kotoba-lang/amu#1930` `f582a11e`, `kotoba-lang/amu#1931` `0620ec1d`, `kotoba-lang/kotoba#1419` `0c4f6475`)**:
  - `amu#1930`（`f582a11e`）: Lean 4.21.0 形式検証を 3 → **6 パッケージ**へ倍増（`sir-i64-sub`, `sir-shift-bitwise`, `sir-dce-cfg` 追加、計 **121 公開 / 157 全定理**、92 例、`0 sorry` / `0` カスタム公理）＋ Dual-ISA Release-CLI Embench 14 カーネル実測（`14/14` バイト一致、`aarch64-macos` M1 Max `1.292468x`、**`x86_64-linux` `gad` `8.703120x` / サイズ `25.06x` のギャップを誠実露出**したため `optimizationCodegenPerf` は `68` に抑止）。
  - `amu#1931`（`0620ec1d`）: Multi-ISA エミッタ（`wasm32` `WebAssembly.instantiate` 実実行・`x86_64-windows` PE32+ SEH・`arm64-ios` Mach-O）、`ET_DYN` `PT_TLS`＋シンボルバージョニング＋DWARF v4/`.eh_frame`（`dwarfdump --verify No errors`）、**`gad` Cuttlefish Android 17 `/system/bin/linker64` 実実行**（`libamu_x64_bionic.so` `dlopen`/`dlsym`/`libc.so` PLT 全通過・W^X `rwxViolations=0`）＋ DefCID 分散キャッシュ（`34/34`）。`hardwareValidationSignoff: 0`（KOTOBA-296）・`releaseEcosystemSlo: 18` は厳格据え置き。
- **AIUEOS (`kotoba-lang/aiueos#549` `db147f59`, `kotoba-lang/kotoba#1419` `0c4f6475`, `kotoba-lang/amu#1931` `0620ec1d`)**:
  - `aiueos#549`（`db147f59`）: **Gate H `gad` Cuttlefish Android 17 実対話 GUI `3/3`（`L7.2`/`L9.1`/`L9.4` 完了 → LineageOS 24 36 表面は `31/0/5`、`interactiveCuttlefishGuiVerifiedCount=3`）** ＋ **Gate I `gad` KVM EDK2 OVMF UEFI Secure Boot 実実行（署名済み通・未署名/1バイト改ざん `Access Denied`、`ZERO_PRIVATE_KEYS`）** ＋ 9-Gate 統合スイート **`87/87` 通過**。
  - `kotoba#1419`（`0c4f6475`）: M2 全 8 純 Kotoba ELF64 `.o`（`166,437` `.text` B・64 エクスポート＋最小 `113` 行 C ハーネス）連結 W^X `KERNEL_M2_7735HS.ELF` の `gad` KVM ＋ macOS QEMU ライブブート（`64/64` チェック ＋ `5/5` 負例捕捉）。**`hardwareDrivers: 14 <= 15`・`hardwareGateScore: 0`・`strictHardwareVerified: false` は KOTOBA-296 により厳格維持**。

### 残存 `requiresOwner` ゲート（自律エージェントのみで解除不可）

1. **物理 AMD Ryzen 7 7735HS P5 実機ブート (`KOTOBA-1036` / `KOTOBA-296`)**: `strictHardwareVerified: false`, `hardwareGateScore: 0`, `hardwareValidationSignoff: 0`, `hardwareDrivers: 14 <= 15`, `physicalScorePct=0`。オーナーによる実機 P5 署名レシート＋第三者 readback 受領まで上限維持（対話型 Cuttlefish GUI ギャップは `aiueos#549` で `3/3` 完了済み）。
2. **D6 外部人間ユーザー検証 (`>= 3` 名)**: `externalUserValidation: 12`（`docs/user-validation.edn` にて独立外部人間 3 名以上による 4 タスク検証が必要、エージェント代理不可）。
3. **外部本番 SLO / 独立リリース適格化**: `ecosystemProductionSlo: 8`・`releaseEcosystemSlo: 18`（`native-product.json` qualified フラグ `false`）・`externalProductionSlo: 8`。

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
- [`compute.mts`](compute.mts): デュアルスコア計算・TOC ボトルネック・Dijkstra 最短工数経路・リポジトリ整合性検証（`lang/surface-status.edn`, `native/native.json` stdlib 8 スイート + ツーリング 2 スイート, `tools/kotoba-pkg-registry.mts` & `tools/kotoba-fmt-lint.mts` & `tools/kotoba-conformance-runner.mts` 実在確認, `lang/aiueos-aosp-compat-ontology.kotoba`, `docs/maturity.md`）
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
