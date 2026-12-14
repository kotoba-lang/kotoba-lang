# AIUEOS × Android AOSP / LineageOS 24.0 完全互換性オントロジー (`kotoba/oac/v1`) & Amu Selfhost ギャップ計測レポート

- **日付**: 2026-12-14（2026-12-15 オーナー確定追記: 物理リファレンスマシン AMD Ryzen 7 7735HS & LineageOS 24 Otehon）
- **Linear Epic**: [KOTOBA-1045](https://linear.app/kotobalabs/issue/KOTOBA-1045)
- **Track 0 Issue**: [KOTOBA-1046](https://linear.app/kotobalabs/issue/KOTOBA-1046)
- **Handan TOC Scope**: `codex:KOTOBA-1045`
- **正本リポジトリ**: `kotoba-lang/kotoba-lang`
- **Canonical `:cid/ontology` CIDv1**: `bafyreibbaaofb4ajyyl3zf45yicp6vvor6tjzauafmwn7d2sesbaqy4xfu`（88,773 bytes, strict DAG-CBOR, 150 declarations）

---

## 1. プロジェクト憲章・トラック編成と厳格な境界ルール

本プロジェクト（**KOTOBA-1045**）は、Kotoba / Amu セルフホスト OS である **AIUEOS** と、Awai OS Meiji の現行製品 Otehon である **Android AOSP / LineageOS 24.0** との完全互換性ギャップを、純粋 Kotoba S-form オントロジー（`kotoba/oac/v1`）と Amu セルフホスト実行モジュールにより機械検証可能に定義・計測・管理するための基盤を構築する。

### 1.1 トラック編成（Tracks 0–6）

| Track | Linear Issue | 担当領域 | 主な対象レイヤー |
| --- | --- | --- | --- |
| **Track 0** | [KOTOBA-1046](https://linear.app/kotobalabs/issue/KOTOBA-1046) | `kotoba/oac/v1` 互換性オントロジー・適合性テスト・Amu セルフホストギャップ計算機 | 全レイヤー統括（L0–L9） |
| **Track 1 (`amu`)** | [KOTOBA-1047](https://linear.app/kotobalabs/issue/KOTOBA-1047) | Amu セルフホストコンパイラ（x86_64/AArch64 カーネルコード生成・SMP/MMIO/sysreg・動的 ELF64/PIC/PLT/GOT・`kotoba-compiler/v1` 廃止） | L0 |
| **Track 2 (`kernel/abi`)** | [KOTOBA-1048](https://linear.app/kotobalabs/issue/KOTOBA-1048) | UEFI/AVB 2.0/A-B OTA・C-Free 動的ページング・プリエンプティブ SMP・ドライバ・Linux/GKI Syscall & VFS 互換 | L1, L2, L3 |
| **Track 3 (`ipc/hal/security`)** | [KOTOBA-1049](https://linear.app/kotobalabs/issue/KOTOBA-1049) | Capability 支援 Binder IPC・Ashmem/DMA-BUF・SELinux↔Grant 統合・KeyMint/Trusty・Treble AIDL/HIDL HAL・BSP | L4, L5 |
| **Track 4 (`runtime`)** | [KOTOBA-1050](https://linear.app/kotobalabs/issue/KOTOBA-1050) | Bionic/NDK ABI・linker64 名前空間・Zygote・ART/DEX/libcore・APK 検証・WebView/Browser+CSSOM+JS・外部ライブラリ閉包 | L6, L7 |
| **Track 5 (`framework/lineage`)** | [KOTOBA-1051](https://linear.app/kotobalabs/issue/KOTOBA-1051) | SurfaceFlinger/InputFlinger・SystemServer (AMS/WMS/PMS)・LineageOS 24 SDK・AOSP アプリ・Awai Home/Store/Manimani Bots/Awai FS | L8, L9 |
| **Track 6 (`oracle/qa`)** | [KOTOBA-1052](https://linear.app/kotobalabs/issue/KOTOBA-1052) | `awai-vm-android`（Cuttlefish Android 17 / WebView 157 on KVM `gad`）比較オラクル・CTS/VTS 検証・実機 P5 認定 | L9, 全レイヤー検証 |

### 1.2 厳格な Fail-Closed 統治ルール

1. **Otehon 非フォールバック原則（`kotoba-lang/aiueos/AGENTS.md` / AWAI-160 / ADR-0026 D18）**: Android AOSP / LineageOS 24.0（Awai OS Meiji）は仕様基準および読み取り専用オラクルであり、AIUEOS のビルド経路・ランタイムフォールバック・リリース認定に組み込んではならない（`:aiueos/otehon-runtime-fallback` で拒否）。
2. **未検証 = 未達成（KOTOBA-296 裁定, 2026-12-09）**: 実機（P5 / KOTOBA-1036）・CTS/VTS・Amu セルフホストで検証済みの `strict-compat-bp` と、QEMU/OVMF/ホスト検証の `foundation-qemu-bp` を厳密に分離し、QEMU マーカーを厳格互換スコアへ合算しない（`:aiueos/qemu-conflated-with-cts` で拒否）。
3. **C-Free セルフホスト境界（ADR-0013 / ADR-0015）**: C/アセンブリ TCB に依存するサーフェス（`selfhost-c-free = false` または `:c-bound`）をセルフホスト完了と主張することを禁止する（`:aiueos/c-tcb-in-selfhost-claim` で拒否）。
4. **Android OS VM オラクル専用（ADR-0011）**: 全ての VM オラクル実行は Android OS VM（`awai-vm-android` / ベアメタル KVM `gad` 上の Android 17 Cuttlefish）または実機ハードウェアのみを許容し、廃止済み Linux ゲスト VM（`awai-vm-linux` / Lima）前提を拒否する（`:aiueos/retired-linux-vm-premise` で拒否）。
5. **Data ≠ Authority**: オントロジー記述・CID 所持・Derivation 証明はいかなる実行権限・認定昇格権限も生成しない。効果を持つアクションは必ず `:authority-source :host-grant-intersection`・`:receipt-required true`・`:validate-only` 併記を要求する（`:oac/authority-mint-from-cid` で拒否）。
6. **物理リファレンスマシン P5 オーナーゲート（2026-12-15 確定 / KOTOBA-296）**: 物理リファレンスマシン（`:aiueos/ReferenceMachine`）は常に `(:requires-owner-physical-gate true)` を維持し、`:physical-device` または `:signed-release` レシートなしに `(:physical-p5-verified true)` を主張することを禁止する（`:aiueos/unverified-physical-reference-claim` で拒否）。

### 1.3 オーナー確定 物理リファレンスマシン & LineageOS 24 Otehon（2026-12-15）

2026-12-15 のオーナー確定により、AIUEOS の物理実機認定（P5 / KOTOBA-1036）対象リファレンスマシンおよび Otehon 仕様基準を `kotoba/oac/v1` 正本（`:machine/ryzen7-7735hs-reference`）へ以下のように固定した：

| 項目 | 確定仕様（2026-12-15） | OaC フィールド / 備考 |
| --- | --- | --- |
| **物理リファレンスマシン** | **AMD Ryzen 7 7735HS (`x86_64`)** | `:machine/ryzen7-7735hs-reference` (`:target-isa :x86_64`) |
| **CPU** | Rembrandt-R Zen 3+ 8C/16T | `:cpu-model` |
| **GPU** | AMD Radeon 680M（Yellow Carp RDNA2） | `:gpu-model`（L2 DRM/KMS/Vulkan 目標） |
| **ストレージ** | **256 GB 512e NVMe**（14 パーティション A/B GPT） | `:storage-sector-format :512e`, `:gpt-partition-count 14` |
| **ネットワーク NIC** | Realtek `r8169` + Intel `e1000e` / `igc` | `:nic-drivers`（L2 ネットワーク目標） |
| **セキュアブート** | UEFI Secure Boot（`PK` / `KEK` / `db`） | `:secure-boot-keys`（L1 検証ブート目標） |
| **Otehon 基準** | **LineageOS 24（`network-awai/awai-os` / Awai OS Meiji）** | `:otehon-baseline-ref`, `:runtime-fallback-allowed false`（仕様・オラクル専用） |
| **物理 P5 検証状態** | **未検証（0% / `physical-p5-verified: false`）** | `requires-owner-physical-gate: true`（KOTOBA-296 厳守） |

---

## 2. 所有 4 リポジトリの実測スナップショット（2026-12-14）

以下の全数値は各リポジトリの `origin/main` 実測コミットから直接取得した一次データであり、推測値・水増し値は一切含まない。

| リポジトリ | 実測 `main` コミット SHA | 役割・実測サマリー |
| --- | --- | --- |
| `network-awai/awai-os` | `23c98b60c1e05e54ff645c154d33f6f0826518a5` | Awai OS Meiji（`release.json`, 2026-11-15, AWAI-2925）。`android/desktop/manifest/pinned-manifest.xml` は LineageOS 24.0（`913c6baa`）基盤 **1,264 プロジェクト**を全 40-hex SHA 固定（Desktop `lineage_virtio_x86_64`, Phone `moto g05 / lamu`）。Awai Home / Store / Yotei + 28 本のローカル Tauri v3 Itonami アプリを保持。 |
| `kotoba-lang/kotoba` | `012a06ede24e85a73844d1542c0ae00d3abfb503` | `lib/kotoba.aiueos/os/aiueos/`（全 2,260 ファイル / 249,678 行）。実コード内訳: **C/asm 429 ファイル / 62,392 行**（うち `kernel/` 49 ファイル / 29,002 行、`aarch64/` 4 ファイル / 1,131 行）、**`.kotoba` 350 ファイル / 58,405 行**（うち `aarch64/` **0 行**）、**`.cljk` 101 ファイル / 25,031 行**。`.o.provenance.edn` 110 件中 **102 件が Amu ネイティブルート生成**、**8 件が旧 `:kotoba-compiler/v1`**。物理機 P5 認定は **0%**（KOTOBA-296）。 |
| `kotoba-lang/aiueos` | `cf6c7ebb5c3c5759e4caf7d27fdee8309987b052` | AIUEOS シェルリポジトリ（OS コアは `kotoba-lang/kotoba/lib/kotoba.aiueos` へ分離済み）。`AGENTS.md`（AWAI-160）がセルフホスト専用・Otehon 非フォールバック境界を明文化。`distributions/`（`aiueos`, `awai`）、`apps/session`、`examples/computer`、`hermes/profiles/` を保持。 |
| `kotoba-lang/amu` | `773e3806ded2a1e85682bfc4d9c1fad096b1da64` | `seed/FULL-MANIFEST` **61 モジュール**（ adopted core 18 モジュール）。内訳: `x86_64` 8 モジュール、`aiueos` 14 モジュール（全て x86_64 向け）、`aarch64` 4 モジュール（ユーザランド専用: `40-a64enc`, `41-a64gen`, `77-aarch64-static-rt`, `80-aarch64-linux`）、`wasm/js` 3 モジュール。`native-product.json` は `loaderless-static-ELF64`（`ET_EXEC`, `dynamic: false`, `interpreter: false`）のみ出力し、AArch64 `ET_REL` カーネルオブジェクト出力・SMP アトミック・動的 ELF/PIC/PLT/GOT が未実装。 |

### 2.1 `kotoba/lib/kotoba.aiueos/os/aiueos/` 言語・ISA 実測内訳

| 区分 | ファイル数 | 行数 (LOC) | 備考 |
| --- | ---: | ---: | --- |
| C / アセンブリ TCB（`.c`, `.h`, `.S`） | 429 | 62,392 | `kernel/` 49f / 29,002L、`scripts/` 344f / 23,187L、`tests/` 15f / 2,822L、`uefi/` 3f / 2,280L、`dbc-probe/` 1f / 1,414L、`aarch64/` 4f / 1,131L、`native-drivers/` 8f / 904L、`hw-probe/` 1f / 807L、`multiboot/` 2f / 672L、`tools/` 1f / 118L、`include/` 1f / 55L |
| 純粋 Kotoba（`.kotoba`） | 350 | 58,405 | `kotoba/` 211f / 32,169L、`native/` 124f / 23,227L、`aiueos/` 2f / 1,133L、`installer/` 4f / 1,121L、`uefi/` 2f / 428L、`apps/` 2f / 157L、`qualification/` 1f / 131L、`tools/` 2f / 35L、`fixtures/` 2f / 4L、**`aarch64/` 0f / 0L** |
| レガシー CLJK（`.cljk`） | 101 | 25,031 | `scripts/` 82f / 20,184L、`tools/` 10f / 2,137L、`installer/` 3f / 1,039L、`node-agent/` 4f / 880L、`tests/` 1f / 501L、`aarch64/` 1f / 290L |
| 仕様・ドキュメント（`.edn`, `.md`） | 423 | 26,909 | `.edn` 399f / 22,588L、`.md` 24f / 4,321L |
| **残存 `:kotoba-compiler/v1` provenance オブジェクト** | **8 / 110** | — | `device-worker-digest`, `device-worker-poll-response`, `install-intent-admit`, `job-protocol-dispatch`, `micro-infer-next`, `model-handoff-validate`, `sha256-region`, `sha256-stream`（残り 102 件は `:aiueos.amu-object-provenance/v1`） |

---

## 3. Canonical `kotoba/oac/v1` オントロジー仕様と適合性スイート

- **正本オントロジー**: [`lang/aiueos-aosp-compat-ontology.kotoba`](../lang/aiueos-aosp-compat-ontology.kotoba)
- **Canonical `:cid/ontology` CIDv1**: `bafyreibbaaofb4ajyyl3zf45yicp6vvor6tjzauafmwn7d2sesbaqy4xfu`（DAG-CBOR 88,773 bytes、コメント・空白変更に対して CID 不変を確認済み）
- **排他的 Typed CID データ型**: `:cid/otehon-manifest`, `:cid/compat-gap-snapshot`, `:cid/compat-oracle-receipt`, `:cid/selfhost-artifact`（コア `:cid/*` 全型および相互に `:disjoint-from` 宣言）
- **ドメインクラス（7）**: `:aiueos/OtehonBaseline`, `:aiueos/ReferenceMachine`, `:aiueos/SubsystemLayer`, `:aiueos/CompatSurface`, `:aiueos/SelfhostConstraint`, `:aiueos/RoadmapPhase`, `:aiueos/CompatOracleReceipt`
- **Incidence 互換リレーション（7, 全 `:roles` 付与）**: `:aiueos/belongs-to-layer`, `:aiueos/surface-depends-on`, `:aiueos/compared-against-baseline`, `:aiueos/constrained-by`, `:aiueos/evidenced-by-oracle-receipt`, `:aiueos/targets-milestone`, `:aiueos/reference-machine-otehon`
- **Fail-Closed ドメイン不変条件（8）**: `:aiueos/otehon-runtime-fallback`, `:aiueos/unverified-counted-as-pass`, `:aiueos/qemu-conflated-with-cts`, `:aiueos/c-tcb-in-selfhost-claim`, `:aiueos/weight-sum-mismatch`, `:aiueos/dependency-cycle`, `:aiueos/retired-linux-vm-premise`, `:aiueos/unverified-physical-reference-claim`
- **Kinetic ActionContracts（3）**: `:action/compute-aosp-compat-gap`（純粋・無権限）, `:action/admit-oracle-compat-receipt`（`:host-grant-intersection` + `:receipt-required true`）, `:action/promote-compat-surface`（`:host-grant-intersection` + `:receipt-required true`）
- **適合性スイート**: [`lang/aiueos-aosp-compat-conformance/manifest.kotoba`](../lang/aiueos-aosp-compat-conformance/manifest.kotoba)（正例 3 件・負例 8 件、全負例が互いに異なる拒否コードを検証）

---

## 4. 決定論的ギャップ・差分・TOC・Dijkstra 算出結果

以下は `bb scripts/check-aiueos-aosp-compat-oac.bb compute` および Amu セルフホストネイティブモジュール `native/src/kotoba/lang/aiueos_aosp_gap.kotoba`（1:1 完全一致クロスチェック済み）によって算出された値である。

### 4.1 全体サマリー

| 指標 | 算出値 | 備考 |
| --- | ---: | --- |
| **総重み（重み保存則）** | **1,000 bp (100.0%)** | L0–L9 合計 = 1,000 bp、36 サーフェス合計 = 1,000 bp |
| **厳格互換スコア (`strict-compat-bp`)** | **36 bp (3.6%)** | 実機/CTS/VTS/Amu セルフホスト検証済みのみ計上（KOTOBA-296） |
| **残存互換ギャップ (`remaining-gap-bp`)** | **964 bp (96.4%)** | `1000 - 36` |
| **基盤 / QEMU 進捗 (`foundation-qemu-bp`)** | **202 bp (20.2%)** | 厳格互換とは完全分離（絶対に合算しない） |
| **Otehon マニフェスト総リポジトリ数** | **1,264** | 34 サーフェスへ過不足 0 で排他分割（+ Awai 固有 2 サーフェスは 0） |
| **ISA パリティ (`x86_64` vs `AArch64`)** | **160 bp vs 15 bp（差 145 bp）** | 非 `:missing` サーフェス数: `x86_64` 23 件 vs `AArch64` 10 件 |
| **C-Free Selfhost 純度 (`os/aiueos/`)** | **483 bp (48.3%)** | `Kotoba / (Kotoba + C/asm) = 58,405 / 120,797`（CLJK 含む全体では **400 bp**、`aarch64/` は **0 bp**、Amu provenance は **927 bp = 102/110**） |

### 4.2 L0–L9 レイヤー別ギャップ & 1,264 プロジェクト差分テーブル

| Layer | 領域 | Weight (bp) | Strict (bp) | Foundation/QEMU (bp) | Remaining Gap (bp) | Otehon Projects | Surfaces | 主担当 Track |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| **L0** | Compiler / Amu Selfhost Toolchain | 100 | 21 | 37 | 79 | 82 | 4 | `:track/t1-amu` |
| **L1** | Bootloader / AVB 2.0 / A-B OTA | 80 | 5 | 44 | 75 | 10 | 3 | `:track/t2-kernel-abi` |
| **L2** | Kernel Core / Memory / Scheduler / Drivers | 120 | 5 | 50 | 115 | 78 | 4 | `:track/t2-kernel-abi` |
| **L3** | Linux / GKI Syscall & VFS ABI Compat | 110 | 0 | 12 | 110 | 49 | 3 | `:track/t2-kernel-abi` |
| **L4** | Binder / Ashmem IPC & SELinux-Grant Security | 100 | 3 | 15 | 97 | 56 | 4 | `:track/t3-ipc-hal-security` |
| **L5** | Treble AIDL / HIDL HALs | 110 | 0 | 5 | 110 | 137 | 4 | `:track/t3-ipc-hal-security` |
| **L6** | Bionic / NDK / Linker / Zygote | 90 | 0 | 0 | 90 | 36 | 3 | `:track/t4-runtime` |
| **L7** | ART / DEX / APK / PackageInstaller / WebView | 110 | 0 | 8 | 110 | 617 | 4 | `:track/t4-runtime` |
| **L8** | SystemServer / SurfaceFlinger / LineageOS 24 | 100 | 0 | 16 | 100 | 174 | 4 | `:track/t5-framework-lineage` |
| **L9** | Awai Meiji Apps / Manimani Bots / Awai FS / QA | 80 | 2 | 15 | 78 | 25 | 3 | `:track/t6-oracle-qa` |
| **計** | **全 10 レイヤー** | **1,000** | **36** | **202** | **964** | **1,264** | **36** | **Tracks 1–6** |

### 4.3 Gap-Kind 別内訳

| `:gap-kind` | サーフェス数 | 重み合計 (bp) | Strict 達成 (bp) | 残存ギャップ (bp) | 占有率 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `:missing` | 17 | 450 | 0 | 450 | 46.7% |
| `:abi-divergent` | 6 | 185 | 5 | 180 | 18.7% |
| `:c-bound` | 4 | 120 | 5 | 115 | 11.9% |
| `:compiler-blocked` | 5 | 130 | 16 | 114 | 11.8% |
| `:qemu-only` | 3 | 85 | 5 | 80 | 8.3% |
| `:x86-only` | 1 | 30 | 5 | 25 | 2.6% |
| `:closed` | 0 | 0 | 0 | 0 | 0.0% |
| **計** | **36** | **1,000** | **36** | **964** | **100.0%** |

### 4.4 全 36 CompatSurface 台帳

| # | Surface ID | L | Wt | Strict | QEMU | Gap | C-Free | x86_64 | AArch64 | Proj | Effort | Risk | M | Linear |
| ---: | --- | --- | ---: | ---: | ---: | --- | --- | --- | --- | ---: | ---: | ---: | --- | --- |
| 0 | `:surface/l0-amu-x86-64-kernel-codegen` | L0 | 25 | 12 | 20 | `:compiler-blocked` | true | `:implemented-partial` | `:blocked` | 21 | 18 | 4 | M1 | KOTOBA-1047 |
| 1 | `:surface/l0-amu-aarch64-kernel-codegen` | L0 | 30 | 5 | 8 | `:x86-only` | true | `:implemented-partial` | `:blocked` | 22 | 28 | 5 | M1 | KOTOBA-1047 |
| 2 | `:surface/l0-amu-smp-mmio-sysreg` | L0 | 25 | 4 | 7 | `:compiler-blocked` | true | `:implemented-partial` | `:missing` | 28 | 24 | 5 | M1 | KOTOBA-1047 |
| 3 | `:surface/l0-amu-dynamic-elf-pic` | L0 | 20 | 0 | 2 | `:compiler-blocked` | true | `:missing` | `:missing` | 11 | 26 | 4 | M2 | KOTOBA-1047 |
| 4 | `:surface/l1-uefi-pe32-boot` | L1 | 30 | 5 | 22 | `:qemu-only` | false | `:implemented-partial` | `:direction-measured` | 4 | 16 | 3 | M1 | KOTOBA-1048 |
| 5 | `:surface/l1-avb2-verified-boot` | L1 | 25 | 0 | 10 | `:abi-divergent` | false | `:direction-measured` | `:missing` | 2 | 22 | 4 | M2 | KOTOBA-1048 |
| 6 | `:surface/l1-ab-ota-recovery` | L1 | 25 | 0 | 12 | `:qemu-only` | false | `:direction-measured` | `:missing` | 4 | 20 | 3 | M3 | KOTOBA-1048 |
| 7 | `:surface/l2-pmm-vmm-wx-paging` | L2 | 35 | 5 | 18 | `:c-bound` | false | `:implemented-partial` | `:direction-measured` | 9 | 24 | 5 | M1 | KOTOBA-1048 |
| 8 | `:surface/l2-preemptive-sched-smp-irq` | L2 | 35 | 0 | 14 | `:c-bound` | false | `:direction-measured` | `:missing` | 24 | 30 | 5 | M2 | KOTOBA-1048 |
| 9 | `:surface/l2-storage-net-block-drivers` | L2 | 25 | 0 | 8 | `:c-bound` | false | `:direction-measured` | `:missing` | 7 | 26 | 4 | M3 | KOTOBA-1048 |
| 10 | `:surface/l2-gpu-input-audio-drivers` | L2 | 25 | 0 | 10 | `:c-bound` | false | `:direction-measured` | `:missing` | 38 | 28 | 4 | M3 | KOTOBA-1048 |
| 11 | `:surface/l3-linux-syscall-compat` | L3 | 45 | 0 | 3 | `:abi-divergent` | false | `:proposed` | `:proposed` | 22 | 38 | 5 | M2 | KOTOBA-1048 |
| 12 | `:surface/l3-vfs-proc-sys-dev-fs` | L3 | 35 | 0 | 4 | `:missing` | false | `:proposed` | `:missing` | 7 | 32 | 4 | M2 | KOTOBA-1048 |
| 13 | `:surface/l3-android-init-rc-netstack` | L3 | 30 | 0 | 5 | `:missing` | false | `:direction-measured` | `:missing` | 20 | 26 | 3 | M3 | KOTOBA-1048 |
| 14 | `:surface/l4-binder-ipc-driver` | L4 | 35 | 0 | 2 | `:missing` | false | `:proposed` | `:proposed` | 5 | 34 | 5 | M2 | KOTOBA-1049 |
| 15 | `:surface/l4-ashmem-dmabuf-shared-mem` | L4 | 20 | 0 | 1 | `:missing` | false | `:proposed` | `:proposed` | 3 | 20 | 3 | M2 | KOTOBA-1049 |
| 16 | `:surface/l4-selinux-grant-bridge` | L4 | 25 | 3 | 8 | `:abi-divergent` | false | `:implemented-partial` | `:proposed` | 12 | 24 | 4 | M3 | KOTOBA-1049 |
| 17 | `:surface/l4-keystore-keymint-trusty` | L4 | 20 | 0 | 4 | `:missing` | false | `:direction-measured` | `:missing` | 36 | 26 | 4 | M3 | KOTOBA-1049 |
| 18 | `:surface/l5-treble-vintf-aidl-infra` | L5 | 30 | 0 | 0 | `:missing` | false | `:missing` | `:missing` | 8 | 28 | 4 | M3 | KOTOBA-1049 |
| 19 | `:surface/l5-graphics-composer-audio-hal` | L5 | 30 | 0 | 4 | `:missing` | false | `:missing` | `:missing` | 12 | 32 | 4 | M4 | KOTOBA-1049 |
| 20 | `:surface/l5-connectivity-sensors-power-hal` | L5 | 25 | 0 | 1 | `:missing` | false | `:missing` | `:missing` | 16 | 26 | 3 | M4 | KOTOBA-1049 |
| 21 | `:surface/l5-vendor-bsp-qcom-moto` | L5 | 25 | 0 | 0 | `:missing` | false | `:missing` | `:missing` | 101 | 30 | 4 | M5 | KOTOBA-1049 |
| 22 | `:surface/l6-bionic-libc-musl-abi` | L6 | 35 | 0 | 0 | `:abi-divergent` | false | `:missing` | `:missing` | 6 | 34 | 5 | M3 | KOTOBA-1050 |
| 23 | `:surface/l6-dynamic-linker-namespace` | L6 | 30 | 0 | 0 | `:compiler-blocked` | false | `:missing` | `:missing` | 29 | 28 | 4 | M3 | KOTOBA-1050 |
| 24 | `:surface/l6-zygote-app-process-fork` | L6 | 25 | 0 | 0 | `:missing` | false | `:missing` | `:missing` | 1 | 24 | 4 | M4 | KOTOBA-1050 |
| 25 | `:surface/l7-art-dex-runtime` | L7 | 35 | 0 | 0 | `:missing` | false | `:missing` | `:missing` | 9 | 45 | 5 | M4 | KOTOBA-1050 |
| 26 | `:surface/l7-apk-verifier-package-installer` | L7 | 25 | 0 | 2 | `:missing` | false | `:proposed` | `:missing` | 49 | 24 | 3 | M4 | KOTOBA-1050 |
| 27 | `:surface/l7-webview-browser-engine` | L7 | 30 | 0 | 6 | `:compiler-blocked` | false | `:direction-measured` | `:missing` | 9 | 36 | 5 | M4 | KOTOBA-1050 |
| 28 | `:surface/l7-external-thirdparty-native-libs` | L7 | 20 | 0 | 0 | `:missing` | false | `:missing` | `:missing` | 550 | 32 | 3 | M4 | KOTOBA-1050 |
| 29 | `:surface/l8-surfaceflinger-inputflinger` | L8 | 30 | 0 | 12 | `:qemu-only` | false | `:direction-measured` | `:missing` | 4 | 30 | 4 | M4 | KOTOBA-1051 |
| 30 | `:surface/l8-system-server-ams-wms-pms` | L8 | 30 | 0 | 2 | `:missing` | false | `:missing` | `:missing` | 21 | 38 | 5 | M4 | KOTOBA-1051 |
| 31 | `:surface/l8-lineageos24-sdk-extensions` | L8 | 20 | 0 | 0 | `:missing` | false | `:missing` | `:missing` | 18 | 20 | 2 | M5 | KOTOBA-1051 |
| 32 | `:surface/l8-aosp-system-apps-providers` | L8 | 20 | 0 | 2 | `:missing` | false | `:missing` | `:missing` | 131 | 24 | 2 | M5 | KOTOBA-1051 |
| 33 | `:surface/l9-awai-home-store-apps` | L9 | 30 | 0 | 4 | `:abi-divergent` | false | `:direction-measured` | `:missing` | 0 | 22 | 3 | M5 | KOTOBA-1051 |
| 34 | `:surface/l9-manimani-bots-awai-fs` | L9 | 25 | 2 | 6 | `:abi-divergent` | false | `:implemented-partial` | `:proposed` | 0 | 20 | 3 | M5 | KOTOBA-1051 |
| 35 | `:surface/l9-cts-vts-android-vm-oracle` | L9 | 25 | 0 | 5 | `:missing` | false | `:proposed` | `:proposed` | 25 | 18 | 3 | M5 | KOTOBA-1052 |

### 4.5 TOC（制約理論）Top-5 システムボトルネック

依存 DAG 上の「直接ギャップ + 推移的下流ブロックギャップ」を合算し、システム全体スループットを最も阻害している **#1 制約**を特定した。

| 順位 | Surface ID | 直接ギャップ (bp) | 下流ブロック (bp) | TOC 総影響 (bp) | 下流サーフェス数 | 担当 Track / Issue |
| ---: | --- | ---: | ---: | ---: | ---: | --- |
| **1 (#1 Constraint)** | `:surface/l0-amu-x86-64-kernel-codegen` | 13 | 951 | **964** | 35 | `:track/t1-amu` (KOTOBA-1047) |
| **2** | `:surface/l0-amu-aarch64-kernel-codegen` | 25 | 926 | **951** | 34 | `:track/t1-amu` (KOTOBA-1047) |
| **3** | `:surface/l1-uefi-pe32-boot` | 25 | 860 | **885** | 31 | `:track/t2-kernel-abi` (KOTOBA-1048) |
| **4** | `:surface/l0-amu-smp-mmio-sysreg` | 21 | 810 | **831** | 29 | `:track/t1-amu` (KOTOBA-1047) |
| **5** | `:surface/l2-pmm-vmm-wx-paging` | 30 | 780 | **810** | 28 | `:track/t2-kernel-abi` (KOTOBA-1048) |

> **TOC 結論**: 上位 5 制約のうち 3 件が **Track 1（Amu セルフホストコンパイラ: KOTOBA-1047）**、2 件が **Track 2（C-Free ブート・メモリ基盤: KOTOBA-1048）** に集中している。特に `xg-scalar` E7102 の解除・残存 8 件の `:kotoba-compiler/v1` オブジェクト置換・AArch64 `ET_REL` エミッタ実装を行わずに上位レイヤー（L6–L9）を先行させても、セルフホスト閉包には到達できない。

### 4.6 Dijkstra 最短コストクリティカルパス（Milestones M1–M5）

| Milestone | 目標 Strict (bp) | 最長クリティカル出口サーフェス | Dijkstra コスト | 累積クロージャ工数 | 最短コストクリティカルパス |
| --- | ---: | --- | ---: | ---: | --- |
| **M1** | 165 | `:surface/l2-pmm-vmm-wx-paging` | 66 | 110 | `l0-amu-x86-64-kernel-codegen` → `l0-amu-smp-mmio-sysreg` → `l2-pmm-vmm-wx-paging` |
| **M2** | 360 | `:surface/l4-binder-ipc-driver` | 168 | 338 | `l0-amu-x86-64-kernel-codegen` → `l0-amu-smp-mmio-sysreg` → `l2-pmm-vmm-wx-paging` → `l2-preemptive-sched-smp-irq` → `l3-linux-syscall-compat` → `l4-binder-ipc-driver` |
| **M3** | 575 | `:surface/l4-keystore-keymint-trusty` | 218 | 532 | `l0-amu-x86-64-kernel-codegen` → `l0-amu-smp-mmio-sysreg` → `l2-pmm-vmm-wx-paging` → `l2-preemptive-sched-smp-irq` → `l3-linux-syscall-compat` → `l4-binder-ipc-driver` → `l4-selinux-grant-bridge` → `l4-keystore-keymint-trusty` |
| **M4** | 835 | `:surface/l8-system-server-ams-wms-pms` | 179 | 797 | `l0-amu-x86-64-kernel-codegen` → `l0-amu-dynamic-elf-pic` → `l6-dynamic-linker-namespace` → `l6-zygote-app-process-fork` → `l7-art-dex-runtime` → `l8-system-server-ams-wms-pms` |
| **M5** | 1,000 | `:surface/l8-lineageos24-sdk-extensions` | 199 | 941 | `l0-amu-x86-64-kernel-codegen` → `l0-amu-dynamic-elf-pic` → `l6-dynamic-linker-namespace` → `l6-zygote-app-process-fork` → `l7-art-dex-runtime` → `l8-system-server-ams-wms-pms` → `l8-lineageos24-sdk-extensions` |

---

## 5. 検証コマンドと実測結果

全 4 ゲートを最終編集後に実行し、すべて exit `0` を確認した：

1. **コア OaC 適合性チェッカー（回帰確認）**:
   ```
   bb scripts/check-ontology-as-code-conformance.bb check
   ```
   結果: `ALL PASS`（全 14 適合性ケース通過）。
2. **AIUEOS × AOSP 互換性 OaC 適合性チェッカー**:
   ```
   bb scripts/check-aiueos-aosp-compat-oac.bb check
   ```
   結果: `ALL PASS`（`:cid/ontology` = `bafyreibbaaofb4ajyyl3zf45yicp6vvor6tjzauafmwn7d2sesbaqy4xfu`、正例 3 件受理、負例 8 件が 8 種の排他的エラーコードで fail-closed 拒否）。
3. **オントロジー直接駆動ギャップ計算 & Amu ネイティブ 1:1 クロスチェック**:
   ```
   bb scripts/check-aiueos-aosp-compat-oac.bb compute
   ```
   結果: `layers_exact_match: true`, `surfaces_exact_match: true (36 surfaces)`、全 9 計算関数の存在確認および決定論的 JSON/Markdown 出力を検証。
4. **Amu セルフホストネイティブ型検査・実行 & リポジトリレイアウトゲート**:
   ```
   python3 -I scripts/native_check.py --work "$(mktemp -d)"
   ```
   結果: `incidence_test`, `repo_layout_test`, `repo_layout_check`, `kana_test`, `ontology_as_code_test`, `aiueos_aosp_gap_test` 全 6 スイートが `check: ok`, `run: 0`（失敗数 0）で通過。
