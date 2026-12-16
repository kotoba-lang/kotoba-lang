# Kotoba / Amu / AIUEOS Stack Maturity OSDK モデル (`kotoba.stack-maturity-osdk/v1`)

- **追跡 Linear Issue**: `KOTOBA-1045`, `KOTOBA-1046`, `KOTOBA-987`, `KOTOBA-988`, `KOTOBA-989`, `KOTOBA-990`, `KOTOBA-991`, `KOTOBA-1036`, `KOTOBA-296`, `KOTOBA-238`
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

## 3. 5 段階推移実測値（`#954` -> `#963` W1–3 -> `#968` W4 -> `#970` W5 -> **Wave 6**）

`node docs/stack-maturity-osdk/compute.mts` により決定論的に算出した 5 段階推移を示す。すべての計上は 4 リポジトリ（`kotoba-lang`, `amu`, `aiueos`, `kotoba`）の **`main` マージ済みコミットのみ** に基づく（ゼロ水増し・KOTOBA-296 厳守）。

| 領域 | 対象 | `#954` Eng / Full | `#963` W1–3 Eng / Full | `#968` W4 Eng / Full | `#970` W5 Eng / Full | **Wave 6 Eng Geo (Arith)** | **Wave 6 Full Geo (Arith)** | Level / TRL | Zero Dims | Eng Dijkstra (`-> 90+`) | Full Dijkstra (`-> 90+`) |
|---|---|---:|---:|---:|---:|---:|---:|---|---|---|---|
| `language` | **Kotoba** | `52.48` / `37.52` | `62.36` / `43.07` | `65.23` / `44.64` | `80.12` / `52.63` | **`86.54`** (`86.63`) **`#4/10`** | **`55.98`** (`71.30`) `#10/10` | **`L3 / TRL 6`** | `none` | `86.54 -> 92.02` (`effort=12`, `reached=true`) | `55.98 -> 95.85` (`effort=132`, `ownerGates=true`) |
| `compiler` | **Amu** | `49.66` / `30.36` | `63.92` / `37.16` | `65.42` / `37.85` | `77.07` / `43.15` | **`86.27`** (`86.56`) **`#6/10`** | **`47.23`** (`71.05`) `#10/10` | **`L2 / TRL 5`** | `hardwareValidationSignoff` | `86.27 -> 90.64` (`effort=22`, `reached=true`) | `47.23 -> 96.47` (`effort=134`, `ownerGates=true`) |
| `os` | **AIUEOS** | `25.99` / `16.68` | `37.96` / `22.58` | `44.20` / `25.51` | `54.26` / `30.05` | **`59.94`** (`68.69`) **`#8/10`** | **`32.55`** (`55.75`) `#9/10` | **`L2 / TRL 4`** | `hardwareGateScore` | `59.94 -> 65.86` (`effort=18`, `reached=false`, `blockedByKotoba296Cap=true`) | `32.55 -> 94.67` (`effort=158`, `ownerGates=true`) |

### 反映済み Wave 6 `main` マージ証拠（`kotoba-lang#971`, `aiueos#550`, `amu#1933`, `kotoba#1420`, `amu#1935`）

- **Kotoba (`kotoba-lang/kotoba-lang#971` `38093c02`, `kotoba-lang/kotoba#1420` `859ce770`, `kotoba-lang/amu#1935` `f2ff59a2`)**:
  - `kotoba-lang#971`（`38093c02`）: 純 Kotoba Amu ネイティブ標準庫・Capability 3 スイート（`stdlib_async_io_runtime`, `stdlib_poly_merge_reduce`, `stdlib_capability_net_http`）を追加し `scripts/native_check.py` を `21/21` → **`24/24` `check=ok run=0`** へ拡張。実ノンブロッキング Capability 制限付き非同期ホスト I/O ランタイム（[`tools/kotoba-async-io-host.mts`](../../tools/kotoba-async-io-host.mts) `--self-test 11/11`: 正例 3 + fail-closed egress-off/SSRF/realpath 逸脱拒否 8、`secretsExposed=0`）＋ [`tools/kotoba-conformance-runner.mts`](../../tools/kotoba-conformance-runner.mts) 拡張（13 スイート `46/46` Node テスト、strict lint `24` ファイル `0` エラー）＋ [`docs/tooling/async-capability-io.md`](../tooling/async-capability-io.md) を追加。
  - `kotoba#1420`（`859ce770`）: 常駐 LSP v2.1（`textDocument/diagnostic` pull 診断・semantic tokens・capability hints、`n=20` stdio 中央値 `1.005 ms < 5 ms`）＆ Native CLI v2.1（`--json`、`--kbb` exit 2 拒否、`24/24`）。
  - `amu#1935`（`f2ff59a2`）: フロントエンド `seed/21-check.kotoba` / `seed/30-lower.kotoba` で `:reduce-over-typed-set` と `:merge-with-head` を正式受理（残る 2 ヘッド `:source-reader-does-not-read-metadata`・`:element-type-polymorphism`、外部 DNS/TLS ソケット、公開レジストリ、VS Code Marketplace、D6 `12` / 外部本番 SLO `8` は未完として維持）。
- **Amu (`kotoba-lang/amu#1933` `69e40792`, `kotoba-lang/amu#1935` `f2ff59a2`, `kotoba-lang/kotoba#1420` `859ce770`)**:
  - `amu#1933`（`69e40792`）: Lean 4.21.0 形式検証を 6 → **8 パッケージ**へ拡大（`proofs/sir-x86-peephole` 43+14・`proofs/sir-regalloc-liveness` 36+3、全 8 パッケージ計 **236 定理** + **109 例**、`0 sorry` / `0` カスタム公理、`lean-proof` CI SUCCESS）＋ **`gad` Cuttlefish Android 17 `/system/bin/linker64` 実マルチモジュール実行**（`libamu_math.so` + `libamu_app.so`、`DT_NEEDED`、`DT_VERNEED` `AMU_MATH_1.0`、General-Dynamic `PT_TLS` `__tls_get_addr` across `pthread_create`、`rwxViolations=0`、負例 `dlopen` 2 件拒否、`docs/qualification/bionic-linker64-multimod-20261216.json`、Node テスト `35/35`）。
  - `amu#1935`（`f2ff59a2`）: `KOTOBA-990` Profile-1 `x86_64-linux` 最適化（`seed/70-x86_64-linux.kotoba` / `seed/76-x86_64-static-rt.kotoba`: インライン `vector-at`/`vector-count`/`vector-assoc!`/`vector-assoc` + `ud2` `rc=120` トラップ、レジスタ割当、`OP-CMP`+`OP-BRZ`/`BRNZ` 融合、`MM-FN-CAP=8192` 統合）により `bench/embench/receipts/20261216-wave6-x86opt-release-cli-embench.json` で `x86_64-linux` unweighted 幾何平均 **`8.703120x -> 1.983043x`**（weighted `7.812728x -> 1.835932x`、サイズ比 `25.060087x -> 10.267917x`、`aarch64-macos` `1.313202x`、`14/14` ISA 間完全一致）＋ `KOTOBA-1047` `seed/` ネイティブ `aarch64-aiueos-kernel-v1` `ET_REL`（`ld.lld -r` `0 *UND*`）＆ 0-import `--target wasm32`（`WebAssembly.instantiate`）＋ 3 ラウンド再ピン `F1 == F2`（`PASS_ALL_PINS_CURRENT`）＋ `PASS_NATIVE_TABLE_HEADROOM`（`TOK 174728 / NODE 92619 / FN 380`）＋ `PASS_ORDINARY_MACOS_CLI` / `PASS_AIUEOS_AARCH64_OBJECT` / `PASS_B2_IMAGE_BUILD` ＋ `seed/static-cases.json` `24/24`（`hardwareValidationSignoff: 0`・`releaseEcosystemSlo: 18` は厳格据え置き）。
- **AIUEOS (`kotoba-lang/aiueos#550` `2e76bff8`, `kotoba-lang/kotoba#1420` `859ce770`, `kotoba-lang/amu#1933` `69e40792`)**:
  - `aiueos#550`（`2e76bff8`）: **Gate J**（`tools/verify-zygote-art-dex-oracle.mts`、レシート `docs/evidence/7735hs-zygote-art-oracle-20261216.json` CID `bafyreih5tucm6e7g2v7lrqrg5mbc7t4umtixvp54hjdlhavrekzmupfp5u`）を **`gad` Cuttlefish（`127.0.0.1:6520`, `vsoc_x86_64_only`, Android 17）で実機相当 VM 実行**し、`zygote64`/`system_server`/`app_process64` ELF64 トポロジ＋純 TS DEX `035` の `/apex/com.android.art/bin/dalvikvm64` 実行（`5/5` ビット一致、負例 DEX `4/4` 拒否、`/data/local/tmp/aiueos-art-oracle` クリーンアップ、`pm` `156` パッケージ、`BookmarkProvider.apk` v2/v3 署名検証）を確認。さらに **10-Gate 統合 P5 準備スイート**（Gates A–J、18 子レシート、CID `bafyreiart5dqhvavcetvnbucltbndvvw3i3pzhgu2y2w5i2veo326rygx4`、**`93/93` 通過**、LineageOS 24 `31/0/5`、`physicalScorePct=0`、`strictHardwareVerified=false`、`requiresOwnerPhysicalGate=true`）。
  - `kotoba#1420`（`859ce770`）: M3 全 14 純 Kotoba `KERNEL_M3_7735HS.ELF`（M2 全 8 ＋ L5–L9 全 6 `aosp_bionic_elf_zygote` / `aosp_dex_art_vm` / `aosp_apk_pkg_installer` / `aosp_treble_hal_vintf` / `aosp_system_server_core` / `aosp_surfaceflinger_lineage` = **109 固有エクスポート**、`0` 重複グローバル、`278,536` 純 Kotoba `.text` B [`gad` `95.94%` / macOS `96.03%`] ＋ `164` 行最小 `m3_harness.c`）を **`gad` KVM**（`exit 85`、`117` チェック）および **macOS QEMU TCG**（`exit 85`）の双方でライブブートし、`8/8` fail-closed 変異捕捉・`PASS_SOURCE_PIN_AUDIT` を確認（`physicalScorePct=0`）。**`hardwareDrivers: 14 <= 15`・`hardwareGateScore: 0`・`strictHardwareVerified: false` は KOTOBA-296 により厳格維持**。

### 2026-12-16 オーナー常設判断ルール（`owner-gates-policy.mts`）と KOTOBA-296 の分離

- 2026-12-16 発効の [`owner-gates-policy.mts`](https://github.com/com-junkawasaki/west-manifest/blob/main/docs/process-cycle/ontology/gemini-policy.mts) 常設決定（`KOTOBA-296`, `KOTOBA-1036`, `KOTOBA-238`, `AWAI-18`, `KOTOBA-262`, `KOTOBA-164`, `KOTOBA-154`, `KOTOBA-160`）により、保有実機（`gad`・7735HS・登録済み Android 実機）での検証・受入実行、再現手順・生データ・ハッシュ付きベンチマーク公開、ならびに決定論的受入条件に基づくオントロジ制御の ADR / L1 デバイス記録更新は常設承認された（Hermes 依存は恒久禁止）。
- ただし、**事前承認（実行権）と完了証明（スコア計上）は厳格に分離**する。AMD Ryzen 7 7735HS 上で互換性・イメージハッシュ・停止条件・ロールバック経路を検証した物理 P5 署名レシートが実際に封印されるまでは、`physicalP5Verified: false`・`strictHardwareVerified: false`・`hardwareGateScore: 0`・`hardwareValidationSignoff: 0`・`hardwareDrivers: 14 <= 15` を引き続き厳格維持する。

### 残存 `requiresOwner` / 物理実機封印ゲート

1. **物理 AMD Ryzen 7 7735HS P5 実機ブート封印 (`KOTOBA-1036` / `KOTOBA-296`)**: `strictHardwareVerified: false`, `hardwareGateScore: 0`, `hardwareValidationSignoff: 0`, `hardwareDrivers: 14 <= 15`, `physicalScorePct=0`。`owner-gates-policy.mts` により検証実行自体は常設承認済みだが、実際の物理 7735HS P5 署名レシート（デバイス・ハッシュ・ロールバック確認・第三者 readback）が封印されるまでスコア上限を維持。
2. **D6 外部人間ユーザー検証 (`>= 3` 名)**: `externalUserValidation: 12`（`docs/user-validation.edn` にて独立外部人間 3 名以上による 4 タスク検証が必要、オントロジ定義の撤回可能オプトインのみ・エージェント代理不可、`KOTOBA-154` / `KOTOBA-164`）。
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
- [`compute.mts`](compute.mts): デュアルスコア計算・TOC ボトルネック・Dijkstra 最短工数経路・リポジトリ整合性検証（`lang/surface-status.edn`, `native/native.json` stdlib 11 スイート + ツーリング 2 スイート [計 `24/24`], `tools/kotoba-pkg-registry.mts` & `tools/kotoba-fmt-lint.mts` & `tools/kotoba-conformance-runner.mts` & `tools/kotoba-async-io-host.mts` 実在確認, `lang/aiueos-aosp-compat-ontology.kotoba`, `docs/maturity.md`）
- [`maturity.test.mts`](maturity.test.mts): 正例・Wave 1–6 証拠整合性・リポジトリ整合性・ロードマップ上限 (`<= 100`)・Fail-Closed 負例テスト（重み != 1000 bp、スコア範囲外、KOTOBA-296 混同 3 種、Dijkstra 非正工数、依存循環）

```text
node docs/stack-maturity-osdk/compute.mts
node docs/stack-maturity-osdk/compute.mts --json
node --test docs/stack-maturity-osdk/maturity.test.mts
```

## 関連ドキュメント

- [Maturity and comparison](../maturity.md)
- [Kotoba Async Capability Host I/O](../tooling/async-capability-io.md)
- [Kotoba LSP setup and diagnostics guide](../tooling/lsp-setup.md)
- [AIUEOS × AOSP / LineageOS 24 互換性 OaC レポート](../aiueos-aosp-lineageos-compat-project-20261214.ja.md)
