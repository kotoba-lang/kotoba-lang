# AIUEOS × Android AOSP / LineageOS 24.0 完全互換性オントロジー (`kotoba/oac/v1`) & Amu Selfhost ギャップ計測レポート

- **日付**: 2026-12-14（2026-12-15 オーナー確定追記: 物理リファレンスマシン AMD Ryzen 7 7735HS & LineageOS 24 Otehon）
- **Linear Epic**: [KOTOBA-1045](https://linear.app/kotobalabs/issue/KOTOBA-1045)
- **Track 0 Issue**: [KOTOBA-1046](https://linear.app/kotobalabs/issue/KOTOBA-1046)
- **Handan TOC Scope**: `codex:KOTOBA-1045`
- **正本リポジトリ**: `kotoba-lang/kotoba-lang`
- **Wave 0 ベースライン `:cid/ontology` CIDv1**: `bafyreihz5o3y5wyfsof2sd5c3qyujy7hpy7lev2wawu33qzm2ltt2aac2q`（PR `#950`）/ `bafyreibbaaofb4ajyyl3zf45yicp6vvor6tjzauafmwn7d2sesbaqy4xfu`（PR `#954` 7735HS 確定追記後, 88,773 bytes, 150 declarations）
- **Wave 3 マージ後 `:cid/ontology` CIDv1**: `bafyreia2fncxfmft6bdysu24gcowynstf333bean2schhel3tyzpyrpce4`（91,724 bytes, strict DAG-CBOR, 150 declarations）
- **Wave 4 マージ後 `:cid/ontology` CIDv1**: `bafyreibayzeajsmbzrfks7viqjztjio6knrscdskbqflwsr5ckssfvr3wi`（96,462 bytes, strict DAG-CBOR, 150 declarations）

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

---

## 6. Wave 1–3 実測 Before -> After 差分レポート（2026-12-14）

本セクションは、Wave 1/2 のマージ完了後（2026-12-15 時点）に所有 4 リポジトリの live `origin/main` を直接シャロークローン計測し、`kotoba/oac/v1` 正本オントロジーおよび Amu セルフホストネイティブ計算機（`native/src/kotoba/lang/aiueos_aosp_gap.kotoba`）で再算出した **Before（Wave 0）-> After（Wave 3）** の検証済み差分を記録する。

> **KOTOBA-296 厳守原則**: `origin/main` にマージ済みの検証事実のみを計上する。ホスト単体セルフホストテスト（`kotoba#1409`）や `gad` Cuttlefish 観測レシート（`aiueos#541`–`#543`, `devicePassCounted=false`, `physicalScorePct=0`）は `foundation-qemu-bp` にのみ反映し、`strict-compat-bp` には一切水増し合算しない。未マージの Merge Queue 待機 PR（`kotoba#1410`–`#1413`）は `main` スコアから完全除外し、6.5 節へ分離記載する。

### 6.1 実測 `origin/main` コミット差分（4 リポジトリ）

| リポジトリ | Before (Wave 0) `main` SHA | After (Wave 3) `main` SHA | マージ済み PR と一次実測サマリー |
| --- | --- | --- | --- |
| `network-awai/awai-os` | `23c98b60c1e05e54ff645c154d33f6f0826518a5` | `23c98b60c1e05e54ff645c154d33f6f0826518a5` | 変更なし（`pinned-manifest.xml` 1,264 プロジェクト固定）。 |
| `kotoba-lang/amu` | `773e3806ded2a1e85682bfc4d9c1fad096b1da64` | `a8cd7b6991211e000dbef98b064e389cc27c8753` | **PR [`#1925`](https://github.com/kotoba-lang/amu/pull/1925)** (`b89269807f54b53caa643c2424db5ca0c316e1e9`) マージ済み: `--target aarch64-aiueos-kernel-v1` ELF64 `ET_REL` (`EM_AARCH64=183`) エミッタ、AAPCS64 0..8 引数シム、`R_AARCH64_ADR_PREL_PG_HI21`/`ADD_ABS_LO12_NC`、512B/4KiB/16KiB 境界 MMIO + `kernel-subregion`、`kernel-dmb-ish`/`kernel-dsb-sy`/`kernel-isb` & x86_64 `kernel-mfence`、`F1 == F2` 不動点、`PASS_AIUEOS_AARCH64_OBJECT` + 16 負例拒否。`FULL-MANIFEST` 61 モジュール。 |
| `kotoba-lang/kotoba` | `012a06ede24e85a73844d1542c0ae00d3abfb503` | `fa4cb4874397e3075c6f24f03f460384a098c4ed` | **PR [`#1409`](https://github.com/kotoba-lang/kotoba/pull/1409)** マージ済み: `lib/kotoba.aiueos/os/aiueos/native/` に純粋 `.kotoba` 4 ファイル **+1,310 LOC**（`aosp_avb2_ab.kotoba` 298L, `aosp_gki_syscall.kotoba` 280L, `aosp_binder_security.kotoba` 384L, `aosp_compat_core_test.kotoba` 348L）。`os/aiueos/` 全体 2,264 ファイル / 250,988 LOC: **`.kotoba` 354f / 59,715L**（`aarch64/` は依然 **0f / 0L**）、**C/asm 429f / 62,392L**、**`.cljk` 101f / 25,031L**。provenance 102/110 Amu ネイティブ（8 件レガシー残存）。 |
| `kotoba-lang/aiueos` | `cf6c7ebb5c3c5759e4caf7d27fdee8309987b052` | `6926fd308f8f09a8cb7ddb6e59aa10c717f2a971` | **PR [`#541`](https://github.com/kotoba-lang/aiueos/pull/541)** (`bf487b6d`: `distributions/aosp-compat/profile.kotoba` 憲章、`tools/aosp-oracle-harness.mts` 23/23 差分ベクタ、live `gad` Cuttlefish Android 17 レシート `bafyreiblmmas7ylv2cbmlme2mw2z4sspa6cl2b2vro7noy2mtcekm6evm4`, `devicePassCounted=false`)、**PR [`#542`](https://github.com/kotoba-lang/aiueos/pull/542)** (`d6c171ab`: `7735hs-lineageos24` プロファイル & `p5-7735hs-accept.mts`)、**PR [`#543`](https://github.com/kotoba-lang/aiueos/pull/543)** (`6926fd30`: `build-7735hs-p5-manifest.mts` & `run-7735hs-qemu-oracle.mts` 38/38 テスト通過, `physicalScorePct=0`, `requiresOwnerPhysicalGate=true`)。 |

### 6.2 Before -> After コア指標比較テーブル

| 指標 | Before (Wave 0) | After (Wave 3) | 差分 (Delta) | 根拠・KOTOBA-296 注記 |
| --- | ---: | ---: | ---: | --- |
| **Canonical `:cid/ontology` (DAG-CBOR)** | `bafyreihz5o3y...` (`#950`) / `bafyreibbaao...` (`#954`, 88,773 B) | `bafyreia2fncxfmft6bdysu24gcowynstf333bean2schhel3tyzpyrpce4` (**91,724 B**, 150 decls) | +2,951 B (vs `#954`) | コメント・空白変更に対し CID 不変を確認済み |
| **厳格互換スコア (`strict-compat-bp`)** | **36 / 1000 bp (3.6%)** | **52 / 1000 bp (5.2%)** | **+16 bp (+1.6 pt)** | **Track 1 (`amu#1925`) のみ昇格**（L0 AArch64 `ET_REL` `5->15`, SMP バリア `4->10`）。L1–L9 は Cuttlefish/実機 CTS 未実行のため厳格 0 増。 |
| **残存互換ギャップ (`remaining-gap-bp`)** | **964 / 1000 bp (96.4%)** | **948 / 1000 bp (94.8%)** | **-16 bp** | `1000 - 52`（重み保存則厳守） |
| **基盤 / QEMU 進捗 (`foundation-qemu-bp`)** | **202 / 1000 bp (20.2%)** | **263 / 1000 bp (26.3%)** | **+61 bp (+6.1 pt)** | L0 `+20` (`amu#1925`), L1 `+7` / L3 `+7` / L4 `+18` (`kotoba#1409`), L9 `+9` (`aiueos#541`–`#543`)。厳格スコアへは非合算。 |
| **C-Free 純度 (`Kotoba / (Kotoba+C/asm)`)** | **483 bp** (58,405 / 120,797) | **489 bp** (59,715 / 122,107) | **+6 bp** | `kotoba#1409` +1,310 LOC `.kotoba`（C/asm 増分 0）。CLJK 含む全体は **400 -> 405 bp (+5 bp)**。`aarch64/` `.kotoba` は `main` 上 0 bp 維持。 |
| **Amu Provenance 純度** | **927 bp** (102 / 110) | **927 bp** (102 / 110) | 0 bp | レガシー `:kotoba-compiler/v1` 8 オブジェクト残存 |
| **ISA パリティ (`x86_64` vs `AArch64`)** | `160 bp` vs `15 bp` (差 `145 bp`) | `190 bp` vs `36 bp` (差 `154 bp`) | x86 `+30` / a64 `+21` (差 `+9`) | `AArch64` が `2.4x` に伸長（`amu#1925`）。`x86_64` は `kotoba#1409` + `aiueos#541`–`#543` で伸長。`:x86-only` サーフェスは **1 -> 0 件**へ解消。 |
| **物理リファレンスマシン P5 (7735HS)** | **0% (`physical-p5-verified: false`)** | **0% (`physical-p5-verified: false`)** | 0% | `requires-owner-physical-gate: true` 厳守（KOTOBA-296） |
| **TOC #1 制約 (`toc-top1`)** | `l0-amu-x86-64-kernel-codegen` (**964 bp**, 35 下流) | `l0-amu-x86-64-kernel-codegen` (**948 bp**, 35 下流) | **-16 bp** | 依然 #1 制約（`xg-scalar` E7102 & 8 件レガシー残存）。#2 `l0-amu-aarch64-kernel-codegen` は `951 -> 935 bp`（-16 bp）。 |

### 6.3 レイヤー別 Before -> After 差分（L0–L9）

| Layer | Weight | Strict (Before -> After) | Foundation/QEMU (Before -> After) | Remaining Gap (Before -> After) | 主な変化要因（マージ済み `main` のみ） |
| --- | ---: | ---: | ---: | ---: | --- |
| **L0** | 100 | 21 -> **37** (+16) | 37 -> **57** (+20) | 79 -> **63** (-16) | `amu#1925`: `aarch64-aiueos-kernel-v1` `ET_REL` & SMP バリア（`F1==F2` 検証済み） |
| **L1** | 80 | 5 -> **5** (0) | 44 -> **51** (+7) | 75 -> **75** (0) | `kotoba#1409`: `aosp_avb2_ab.kotoba`（AVB2 header + A/B `boot_control`） |
| **L2** | 120 | 5 -> **5** (0) | 50 -> **50** (0) | 115 -> **115** (0) | `kotoba#1412` / `#1413` は Merge Queue 待機中（未合算） |
| **L3** | 110 | 0 -> **0** (0) | 12 -> **19** (+7) | 110 -> **110** (0) | `kotoba#1409`: `aosp_gki_syscall.kotoba`（20-syscall GKI + W^X + Green-Cross） |
| **L4** | 100 | 3 -> **3** (0) | 15 -> **33** (+18) | 97 -> **97** (0) | `kotoba#1409`: `aosp_binder_security.kotoba`（Binder/Ashmem/SELinux-Grant/KeyMint） |
| **L5** | 110 | 0 -> **0** (0) | 5 -> **5** (0) | 110 -> **110** (0) | `kotoba#1412` は Merge Queue 待機中（未合算） |
| **L6** | 90 | 0 -> **0** (0) | 0 -> **0** (0) | 90 -> **90** (0) | `kotoba#1410` は Merge Queue 待機中（未合算） |
| **L7** | 110 | 0 -> **0** (0) | 8 -> **8** (0) | 110 -> **110** (0) | `kotoba#1410` は Merge Queue 待機中（未合算） |
| **L8** | 100 | 0 -> **0** (0) | 16 -> **16** (0) | 100 -> **100** (0) | `kotoba#1411` は Merge Queue 待機中（未合算） |
| **L9** | 80 | 2 -> **2** (0) | 15 -> **24** (+9) | 78 -> **78** (0) | `aiueos#541`–`#543`: `aosp-compat` 憲章、live `gad` Cuttlefish オラクル、7735HS P5 ハーネス |
| **計** | **1,000** | **36 -> 52 (+16)** | **202 -> 263 (+61)** | **964 -> 948 (-16)** | 重み 1,000 bp・Otehon 1,264 プロジェクト保存則完全維持 |

### 6.4 Gap-Kind・TOC Top-5・Dijkstra M1–M5 差分

- **Gap-Kind 変動**: `:x86-only` **1 -> 0 件（25 -> 0 bp）**、`:missing` **17 -> 15 件（450 -> 390 bp）**、`:abi-divergent` **6 -> 9 件（180 -> 255 bp）**、`:compiler-blocked` **5 -> 5 件（114 -> 108 bp）**、`:c-bound` 4 件（115 bp）、`:qemu-only` 3 件（80 bp）、`:closed` 0 件（0 bp）。
- **TOC Top-5 変動**:
  1. `:surface/l0-amu-x86-64-kernel-codegen`: `964 -> 948 bp`（直接 13 + 下流 935, 35 下流）
  2. `:surface/l0-amu-aarch64-kernel-codegen`: `951 -> 935 bp`（直接 15 + 下流 920, 34 下流）
  3. `:surface/l1-uefi-pe32-boot`: `885 -> 885 bp`（直接 25 + 下流 860, 31 下流）
  4. `:surface/l0-amu-smp-mmio-sysreg`: `831 -> 825 bp`（直接 15 + 下流 810, 29 下流）
  5. `:surface/l2-pmm-vmm-wx-paging`: `810 -> 810 bp`（直接 30 + 下流 780, 28 下流）

| Milestone | 目標 Strict (bp) | クリティカル出口サーフェス | Dijkstra コスト (Before -> After) | 累積クロージャ工数 (Before -> After) |
| --- | ---: | --- | ---: | ---: |
| **M1** | 165 | `:surface/l2-pmm-vmm-wx-paging` | 66 -> **60** (-6) | 110 -> **92** (-18) |
| **M2** | 360 | `:surface/l4-binder-ipc-driver` | 168 -> **156** (-12) | 338 -> **310** (-28) |
| **M3** | 575 | `:surface/l4-keystore-keymint-trusty` | 218 -> **202** (-16) | 532 -> **501** (-31) |
| **M4** | 835 | `:surface/l8-system-server-ams-wms-pms` | 179 -> **178** (-1) | 797 -> **767** (-30) |
| **M5** | 1,000 | `:surface/l8-lineageos24-sdk-extensions` | 199 -> **198** (-1) | 941 -> **902** (-39) |

### 6.5 Merge Queue 待機中（ローカル検証済・`main` スコア未合算）

計測時点（2026-12-15）で以下の 4 本の `kotoba-lang/kotoba` PR は GitHub 上 `OPEN`（未マージ）であるため、**上記 `main` スコア・LOC・ISA パリティには一切合算していない**（マージ確認後の次回 Wave で再計測して反映する）：

| PR | 状態 | 担当 Track / 層 | 追加 LOC / ファイル数 | ローカル Amu セルフホスト検証結果 | `ELF64 ET_REL` オブジェクト証跡 |
| --- | --- | --- | ---: | --- | --- |
| [`kotoba-lang/kotoba#1410`](https://github.com/kotoba-lang/kotoba/pull/1410) | `OPEN` | Track 4 (`KOTOBA-1050`) / L6–L7 | +1,714 LOC / 5 files | `aarch64-macos` KSL1 ネイティブ実行 **122/122 passed (`exit 0`)** + 負例ミューテーション確認 | `x86_64-aiueos-kernel-v1`: `aosp_bionic_elf_zygote.o` (17,000 B), `aosp_dex_art_vm.o` (24,040 B), `aosp_apk_pkg_installer.o` (9,373 B) |
| [`kotoba-lang/kotoba#1411`](https://github.com/kotoba-lang/kotoba/pull/1411) | `OPEN` | Track 5 (`KOTOBA-1051`) / L8–L9 | +1,379 LOC / 4 files | `aarch64-macos` KSL1 ネイティブ実行 **12/12 スイート `exit 0`** + 3 負例ミューテーション (`exit 5/7/12`) | `x86_64-aiueos-kernel-v1`: `aosp_system_server_core.o` (24,008 B), `aosp_surfaceflinger_lineage.o` (22,678 B) |
| [`kotoba-lang/kotoba#1412`](https://github.com/kotoba-lang/kotoba/pull/1412) | `OPEN` | Track 2/3 (`KOTOBA-1048`, `KOTOBA-1049`) / L2+L5 | +1,653 LOC / 4 files | `aarch64-macos` KSL1 ネイティブ実行 **12/12 スイート `exit 0`** + 3 負例ミューテーション (`exit 4/6/11`) | `x86_64-aiueos-kernel-v1`: `aosp_kernel_mm_sched.o` (38,176 B), `aosp_treble_hal_vintf.o` (22,166 B) |
| [`kotoba-lang/kotoba#1413`](https://github.com/kotoba-lang/kotoba/pull/1413) | `OPEN` (`BLOCKED`) | Track 2 (`KOTOBA-1048`) / `os/aiueos/aarch64/` | +1,244 LOC / 5 files | `aarch64-macos` ネイティブ実行 **7/7 スイート `exit 0`** + 3 負例ミューテーション (`exit 2/4/5`) | `aarch64-aiueos-kernel-v1` (`EM_AARCH64=183`): `a64_boot_mmu_wx.o` (15,220 B), `a64_el0_sched_gic.o` (13,704 B), `a64_smp_barrier_probe.o` (5,681 B; `4 dmb ish`, `6 dsb sy`, `4 isb`, `27 brk #0`) |

### 6.6 Wave 3 最終検証コマンド結果

1. `bb scripts/check-ontology-as-code-conformance.bb`: **ALL PASS**（コア OaC 適合性 + spec-markdown ライブドリフト検証通過）。
2. `bb scripts/check-aiueos-aosp-compat-oac.bb check`: **ALL PASS**（`:cid/ontology = bafyreia2fncxfmft6bdysu24gcowynstf333bean2schhel3tyzpyrpce4`, 91,724 B, 150 decls, 全 11 適合性ケース = 正例 3 件 + 8 種の排他的負例拒否コード通過）。
3. `bb scripts/check-aiueos-aosp-compat-oac.bb compute`: **exit 0**（`layers_exact_match: true`, `surfaces_exact_match: true (36 surfaces)`, 全 9 Amu ネイティブ計算関数一致確認）。
4. `python3 -I scripts/native_check.py --work "/Volumes/Extreme SSD/261201-development/tmp/wave3-native-check"`: 全 **13/13** Amu セルフホストネイティブスイート（`aiueos_aosp_gap_test` 含む）`check=ok`, `run=0` を確認（実行後一時ディレクトリ削除済み）。

---

## 7. Wave 4 実測 Before (Wave 3) -> After (Wave 4) 差分レポート（2026-12-15）

本セクションは、`kotoba#1410`–`#1415`、`amu#1926`–`#1928`、`aiueos#544`–`#548`、`awai-os#1156`–`#1160` の全 PR が `origin/main` へマージ完了した後に、所有 4 リポジトリの live `origin/main` を直接シャロークローン計測し、`kotoba/oac/v1` 正本オントロジーおよび Amu セルフホストネイティブ計算機（`native/src/kotoba/lang/aiueos_aosp_gap.kotoba`）で再算出した **Before（Wave 3）-> After（Wave 4）** の一次実測差分を記録する。

> **KOTOBA-296 厳守原則**: `origin/main` にマージ済みの検証事実のみを計上する。`strict-compat-bp` の昇格は検証済み L0 ツールチェーン進展（`amu#1926`–`#1928` および `kotoba#1413` による `EM_AARCH64=183` `ET_REL` 実証）のみに限定し、L1–L9 の純粋 Kotoba コア + 単体 `ET_REL` テスト（`kotoba#1410`–`#1414`）および 7 ゲート事前検証（`aiueos#544`–`#548`, `physicalScorePct=0`, `interactiveCuttlefishGuiVerifiedCount=0`, `requiresOwnerPhysicalGate=true`）は `foundation-qemu-bp`・C-Free 純度・ISA パリティにのみ反映し、L1–L9 の `strict-compat-bp` は一切水増ししない。

### 7.1 実測 `origin/main` コミット差分（4 リポジトリ）

| リポジトリ | Before (Wave 3) `main` SHA | After (Wave 4) `main` SHA | マージ済み PR と一次実測サマリー |
| --- | --- | --- | --- |
| `network-awai/awai-os` | `23c98b60c1e05e54ff645c154d33f6f0826518a5` | `9d17d150b6cf99f9c2fdd69757b09daded6a4bfe` | **PR `#1156`–`#1160`** マージ済み（`#1160` 7735HS PHI-safe Murakumo Node、`#1159` OTA 負例ロールバック、`#1157` Ed25519 `StoreEntitlementVerifier.java`）。`android/desktop/manifest/pinned-manifest.xml` は **1,264 プロジェクト**不変。 |
| `kotoba-lang/amu` | `a8cd7b6991211e000dbef98b064e389cc27c8753` | `178c0059bdcab80512d93f805c00c4d205a14a9e` | **PR [`#1926`](https://github.com/kotoba-lang/amu/pull/1926)** (`eb4c7e91`: AC1–AC7 `:document` 深度 `8->32` / `string-byte-at` / `document-set-at`、ELF64 DWARF/symtab、DefCID キャッシュ、ADR-0410 20261215、`F1==F2` 維持)、**PR [`#1927`](https://github.com/kotoba-lang/amu/pull/1927)** (`f336d1ef`: Lean 4 `sir-i64-mul` & `sir-const-fold` 証明 + release-CLI Embench ハーネス/レシート)、**PR [`#1928`](https://github.com/kotoba-lang/amu/pull/1928)** (`178c0059`: `tools/elf64-et-dyn-emitter.mts` + 検証スイート — 実 Amu `EM_X86_64`/`EM_AARCH64` `ET_REL` から W^X・full-RELRO・16 KiB 整列の `ET_DYN`/PIC/PLT/GOT を生成)。`seed/FULL-MANIFEST` は 61 モジュール、`native-product.json` は静的 `ET_EXEC` 維持。 |
| `kotoba-lang/kotoba` | `fa4cb4874397e3075c6f24f03f460384a098c4ed` | `28738df2568d767e74a86ae9906f91ef8620e13d` | **PR [`#1410`](https://github.com/kotoba-lang/kotoba/pull/1410)** (`a6fc85e5`, L6–L7)、**[`#1411`](https://github.com/kotoba-lang/kotoba/pull/1411)** (`40cc4a8d`, L8–L9)、**[`#1412`](https://github.com/kotoba-lang/kotoba/pull/1412)** (`28738df2`, L2+L5)、**[`#1413`](https://github.com/kotoba-lang/kotoba/pull/1413)** (`e75534c7`, `os/aiueos/aarch64/` 4 `.kotoba` ファイル / **1,110 LOC**)、**[`#1414`](https://github.com/kotoba-lang/kotoba/pull/1414)** (`5d46a079`, `os/aiueos/x86_64_7735hs/` 5 `.kotoba` ファイル / **1,582 LOC**)、**[`#1415`](https://github.com/kotoba-lang/kotoba/pull/1415)** (`6521008b`, 常駐 LSP & Amu-first CLI) が全件マージ済み。`os/aiueos/` 全体 **2,283 ファイル / 257,789 LOC**: **`.kotoba` 373f / 66,502L（+19f / +6,787L）**、**C/asm 429f / 62,392L（増分 0）**、**`.cljk` 101f / 25,031L（増分 0）**。provenance 102/110 Amu ネイティブ（8 件レガシー残存）。 |
| `kotoba-lang/aiueos` | `6926fd308f8f09a8cb7ddb6e59aa10c717f2a971` | `d7aefd4b9962f8e0eced23059c7152136e7659ec` | **PR [`#544`](https://github.com/kotoba-lang/aiueos/pull/544)** (`b1e943b0`: live QEMU q35/OVMF + 512e 14-part GPT QMP smoke, CID `bafyreidpu7m6...`)、**[`#545`](https://github.com/kotoba-lang/aiueos/pull/545)** (`1fbbb12b`: UEFI Secure Boot + AVB 2.0 + Green-Cross 28/28 checks)、**[`#546`](https://github.com/kotoba-lang/aiueos/pull/546)** (`bbde4036`: 7 ゲート P5 Readiness Suite + 36-surface マトリクス + `docs/7735hs-p5-physical-handoff.md`, 複合 CID `bafyreifycryt6wfzfm5ek36nwgnzrlkw65mutpojaqp7u4lxhxak2bwbea`)、**[`#547`](https://github.com/kotoba-lang/aiueos/pull/547)** (`bae3c442`: Gate F 76/76 事前検証 11/14 ギャップ閉鎖)、**[`#548`](https://github.com/kotoba-lang/aiueos/pull/548)** (`d7aefd4b`: Gate G L7.2/L9.1/L9.4 ヘッドレスプロトコル契約 32 checks, `interactiveCuttlefishGuiVerified=false`, `physicalScorePct=0`)。 |

### 7.2 Before (Wave 3) -> After (Wave 4) コア指標比較テーブル

| 指標 | Before (Wave 3) | After (Wave 4) | 差分 (Delta) | 根拠・KOTOBA-296 注記 |
| --- | ---: | ---: | ---: | --- |
| **Canonical `:cid/ontology` (DAG-CBOR)** | `bafyreia2fncxfmft6bdysu24gcowynstf333bean2schhel3tyzpyrpce4` (91,724 B) | `bafyreibayzeajsmbzrfks7viqjztjio6knrscdskbqflwsr5ckssfvr3wi` (**96,462 B**, 150 decls) | +4,738 B | コメント・空白変更に対し CID 不変を確認済み |
| **厳格互換スコア (`strict-compat-bp`)** | **52 / 1000 bp (5.2%)** | **69 / 1000 bp (6.9%)** | **+17 bp (+1.7 pt)** | **L0 ツールチェーンのみ昇格**（`x86_64` `12->17`, `AArch64` `15->19`, `SMP/MMIO` `10->12`, `ET_DYN` `0->6`）。L1–L9 は厳格 **0 増**（KOTOBA-296 厳守）。 |
| **残存互換ギャップ (`remaining-gap-bp`)** | **948 / 1000 bp (94.8%)** | **931 / 1000 bp (93.1%)** | **-17 bp** | `1000 - 69`（重み保存則厳守） |
| **基盤 / QEMU 進捗 (`foundation-qemu-bp`)** | **263 / 1000 bp (26.3%)** | **420 / 1000 bp (42.0%)** | **+157 bp (+15.7 pt)** | L0 `+20`, L1 `+11`, L2 `+25`, L3 `+5`, L4 `+2`, L5 `+19`, L6 `+25`, L7 `+18`, L8 `+19`, L9 `+13`。厳格スコアへは非合算。 |
| **C-Free 純度 (`Kotoba / (Kotoba+C/asm)`)** | **489 bp** (59,715 / 122,107) | **515 bp** (66,502 / 128,894) | **+26 bp** | **初めて 50% を突破**（`.kotoba` 66,502 LOC > C/asm 62,392 LOC）。CLJK 含む全体は **405 -> 432 bp (+27 bp)**。 |
| **`os/aiueos/aarch64/` C-Free 純度** | **0 bp** (0 / 1,131) | **495 bp** (1,110 / 2,241) | **+495 bp** | `kotoba#1413` で `os/aiueos/aarch64/` に純粋 `.kotoba` 4 ファイル / 1,110 LOC がマージ。 |
| **`os/aiueos/x86_64_7735hs/` `.kotoba` LOC** | **0 LOC** (0 files) | **1,582 LOC** (5 files) | **+1,582 LOC** | `kotoba#1414` で 7735HS 向け純粋 `.kotoba` ハードウェアコア 5 ファイルがマージ。 |
| **Amu Provenance 純度** | **927 bp** (102 / 110) | **927 bp** (102 / 110) | 0 bp | レガシー `:kotoba-compiler/v1` 8 オブジェクト残存 |
| **ISA パリティ (`x86_64` vs `AArch64`)** | `190 bp` vs `36 bp` (差 `154 bp`) | `256 bp` vs `82 bp` (差 `174 bp`) | x86 `+66` / a64 `+46` (差 `+20`) | `AArch64` が Wave 3 比 **2.28x**（Wave 0 比 **5.47x**）へ伸長。非 `:missing` サーフェス数 `x86_64` 34/36、`AArch64` 21/36。 |
| **物理リファレンスマシン P5 (7735HS)** | **0% (`physical-p5-verified: false`)** | **0% (`physical-p5-verified: false`)** | 0% | `requires-owner-physical-gate: true`, `devicePassCounted: false`, `physicalScorePct: 0`（KOTOBA-296 厳守） |
| **TOC #1 制約 (`toc-top1`)** | `l0-amu-x86-64-kernel-codegen` (**948 bp**, 35 下流) | `l0-amu-x86-64-kernel-codegen` (**931 bp**, 35 下流) | **-17 bp** | 依然 #1 制約（`xg-scalar` E7102 & 8 件レガシー残存）。#2 `l0-amu-aarch64-kernel-codegen` は `935 -> 923 bp`（-12 bp）。 |

### 7.3 レイヤー別 Before (Wave 3) -> After (Wave 4) 差分（L0–L9）

| Layer | Weight | Strict (W3 -> W4) | Foundation/QEMU (W3 -> W4) | Remaining Gap (W3 -> W4) | 主な変化要因（マージ済み `main` のみ） |
| --- | ---: | ---: | ---: | ---: | --- |
| **L0** | 100 | 37 -> **54** (+17) | 57 -> **77** (+20) | 63 -> **46** (-17) | `amu#1926`–`#1928`（AC1–AC7/DWARF/Lean 4/Embench/`ET_DYN` PIC/PLT/GOT）+ `kotoba#1413` `EM_AARCH64` 実証 |
| **L1** | 80 | 5 -> **5** (0) | 51 -> **62** (+11) | 75 -> **75** (0) | `kotoba#1413`/`#1414` + `aiueos#544`/`#545`（QEMU OVMF/512e GPT14 + Secure Boot/AVB2/A-B 検証）+ `awai-os#1159` |
| **L2** | 120 | 5 -> **5** (0) | 50 -> **75** (+25) | 115 -> **115** (0) | `kotoba#1412` (`aosp_kernel_mm_sched`) + `kotoba#1413` (`aarch64/` 1,110L) + `kotoba#1414` (`x86_64_7735hs/` 1,582L) |
| **L3** | 110 | 0 -> **0** (0) | 19 -> **24** (+5) | 110 -> **110** (0) | `kotoba#1413`（AArch64 EL0 `SVC #0`）+ `kotoba#1414`（`net_r8169_e1000e_tcp`）+ `aiueos#547` Gate F |
| **L4** | 100 | 3 -> **3** (0) | 33 -> **35** (+2) | 97 -> **97** (0) | `aiueos#545` ADR-0093/ADR-2608130100 Green-Cross 5-way Credential Card 検証（28/28 checks） |
| **L5** | 110 | 0 -> **0** (0) | 5 -> **24** (+19) | 110 -> **110** (0) | `kotoba#1412` (`aosp_treble_hal_vintf.kotoba` 437L) + `kotoba#1411`/`#1414` + `awai-os#1160` |
| **L6** | 90 | 0 -> **0** (0) | 0 -> **25** (+25) | 90 -> **90** (0) | `kotoba#1410` (`aosp_bionic_elf_zygote.kotoba` 406L) + `amu#1928` (`ET_DYN` Bionic `linker64` 検証器) |
| **L7** | 110 | 0 -> **0** (0) | 8 -> **26** (+18) | 110 -> **110** (0) | `kotoba#1410` (`aosp_dex_art_vm` 387L, `aosp_apk_pkg_installer` 247L) + `aiueos#548` Gate G L9.4 + `awai-os#1157` |
| **L8** | 100 | 0 -> **0** (0) | 16 -> **35** (+19) | 100 -> **100** (0) | `kotoba#1411` (`aosp_system_server_core` 432L, `aosp_surfaceflinger_lineage` 418L) + `aiueos#546`–`#548` |
| **L9** | 80 | 2 -> **2** (0) | 24 -> **37** (+13) | 78 -> **78** (0) | `kotoba#1411`/`#1415` + `aiueos#544`–`#548`（7 ゲート P5 Readiness Suite & 36-surface マトリクス完結） |
| **計** | **1,000** | **52 -> 69 (+17)** | **263 -> 420 (+157)** | **948 -> 931 (-17)** | 重み 1,000 bp・Otehon 1,264 プロジェクト保存則完全維持 |

### 7.4 Gap-Kind・TOC Top-5・Dijkstra M1–M5 差分

- **Gap-Kind 変動（Wave 3 -> Wave 4）**: `:missing` **15 -> 9 件（390 -> 225 bp, -165 bp）**、`:abi-divergent` **9 -> 16 件（255 -> 446 bp, +191 bp）**、`:compiler-blocked` **5 -> 4 件（108 -> 65 bp, -43 bp）**、`:c-bound` 4 件（115 bp）、`:qemu-only` 3 件（80 bp）、`:x86-only` 0 件（0 bp）、`:closed` 0 件（0 bp）。
- **TOC Top-5 変動**:
  1. `:surface/l0-amu-x86-64-kernel-codegen`: `948 -> 931 bp`（直接 8 + 下流 923, 35 下流）
  2. `:surface/l0-amu-aarch64-kernel-codegen`: `935 -> 923 bp`（直接 11 + 下流 912, 34 下流）
  3. `:surface/l1-uefi-pe32-boot`: `885 -> 885 bp`（直接 25 + 下流 860, 31 下流）
  4. `:surface/l0-amu-smp-mmio-sysreg`: `825 -> 823 bp`（直接 13 + 下流 810, 29 下流）
  5. `:surface/l2-pmm-vmm-wx-paging`: `810 -> 810 bp`（直接 30 + 下流 780, 28 下流）

| Milestone | 目標 Strict (bp) | クリティカル出口サーフェス | Dijkstra コスト (W3 -> W4) | 累積クロージャ工数 (W3 -> W4) |
| --- | ---: | --- | ---: | ---: |
| **M1** | 165 | `:surface/l2-pmm-vmm-wx-paging` | 60 -> **50** (-10) | 92 -> **77** (-15) |
| **M2** | 360 | `:surface/l4-binder-ipc-driver` | 156 -> **139** (-17) | 310 -> **273** (-37) |
| **M3** | 575 | `:surface/l4-keystore-keymint-trusty` | 202 -> **183** (-19) | 501 -> **438** (-63) |
| **M4** | 835 | `:surface/l8-system-server-ams-wms-pms` | 178 -> **145** (-33) | 767 -> **680** (-87) |
| **M5** | 1,000 | `:surface/l8-lineageos24-sdk-extensions` | 198 -> **162** (-36) | 902 -> **797** (-105) |

### 7.5 残存オープン制約とオーナーゲート（Wave 4 時点）

Wave 3 時点で Merge Queue 待機中だった `kotoba#1410`–`#1413`（および `#1414`/`#1415`）は全件 `origin/main` へマージ完了した。次回以降の厳格互換スコア昇格に向けた主要ブロッカーは以下の通り：

1. **Amu セルフホストコンパイラ内残存制約（Track 1 / `KOTOBA-1047`）**: `seed/` 内でのネイティブ `ET_DYN` 出力統合（`native-product.json` は静的 `ET_EXEC`）、`xg-scalar` E7102 の解除、残存 8 件の `:kotoba-compiler/v1` provenance オブジェクト置換、AArch64 EL1 カーネルイメージリンクおよび SMP atomic CAS/sysreg。
2. **ライブカーネル C TCB 置換と CTS/VTS 実測（Tracks 2–6）**: `os/aiueos/kernel/` 残存 29,002 C/asm LOC の実カーネル配線置換、および `awai-vm-android`（Cuttlefish on `gad`）での対話 GUI 検証（`interactiveCuttlefishGuiVerifiedCount=0`）・実 AIUEOS セルフホスト CTS/VTS レシート採取。
3. **オーナーゲート物理実機 P5 認定（`requiresOwner: true` / `KOTOBA-1036` / `KOTOBA-296`）**: オーナー確定 AMD Ryzen 7 7735HS 実機での `docs/7735hs-p5-physical-handoff.md` 実行・第三者リードバック採取（現時点 `physicalScorePct=0`, `physical-p5-verified: false`）。

### 7.6 Wave 4 最終検証コマンド結果

1. `bb scripts/check-ontology-as-code-conformance.bb`: **ALL PASS**（コア OaC 適合性 + spec-markdown ライブドリフト検証通過）。
2. `bb scripts/check-aiueos-aosp-compat-oac.bb check`: **ALL PASS**（`:cid/ontology = bafyreibayzeajsmbzrfks7viqjztjio6knrscdskbqflwsr5ckssfvr3wi`, 96,462 B, 150 decls, 全 11 適合性ケース通過）。
3. `bb scripts/check-aiueos-aosp-compat-oac.bb compute`: **exit 0**（`layers_exact_match: true`, `surfaces_exact_match: true (36 surfaces)`, 全 9 Amu ネイティブ計算関数一致確認）。
4. `python3 -I scripts/native_check.py --work "/Volumes/Extreme SSD/261201-development/tmp/w4-oac/native-work"`: 全 Amu セルフホストネイティブスイート（`aiueos_aosp_gap_test` 含む）`check=ok`, `run=0` を確認（実行後一時ディレクトリ削除済み）。
5. `node --test docs/stack-maturity-osdk/maturity.test.mts`: 全テスト通過（`52 <= strict (69) <= qemu (420) <= 1000` および KOTOBA-296 `hardwareGateScore === 0` 不変条件を維持）。

---

## 8. Wave 6 再計測・Amu 110/110・M3 14-Object KVM・10-Gate Suite 反映（2026-12-16）

### 8.1 Wave 6 リモート観測スナップショットと KOTOBA-296 厳格分離

`docs/stack-maturity-osdk`（Wave 6）との 2-Wave 乖離を解消するため、4 リポジトリの `origin/main` を実測し、`lang/aiueos-aosp-compat-ontology.kotoba`・`native/src/kotoba/lang/aiueos_aosp_gap.kotoba`・`native/test/kotoba/lang/aiueos_aosp_gap_test.kotoba`・`scripts/check-aiueos-aosp-compat-oac.bb`・`docs/stack-maturity-osdk/{compute.mts,maturity.test.mts}` を同期した。

- **更新後の Ontology CIDv1 (`:cid/ontology`)**: `bafyreiepuy5t7cmtvtzpubun23sy27zk6qbbl5kfjpre5spe3sqcx4h5bu`（94,432 bytes DAG-CBOR, 150 decls）
- **観測スナップショット**:
  - `kotoba-lang/kotoba` `main` @ `75fe15e5f3d2dd2860309afdb11d0512f1772596`（`#1418` Amu provenance `110/110 = 1000 bp`・legacy object `0`、`#1419`/`#1420` M3 all-14 pure-Kotoba `KERNEL_M3_7735HS.ELF`・109 exports・`gad` KVM + macOS QEMU TCG ライブブート、`#1421`–`#1423`）
  - `kotoba-lang/aiueos` `main` @ `2e76bff8137f3e5dc207f603e22ae7c638454546`（`#549`/`#550` 10-Gate Composite P5 Readiness Suite `Gates A-J`: `93/93`、`31` oracle/QEMU / `0` pre-hardware gap / `5` physical/3P readback、Gate H Cuttlefish GUI `3/3`、Gate I OVMF Secure Boot `3/3`、Gate J live Cuttlefish Zygote/ART/DEX `5/5`、`physicalScorePct = 0`、P5 evidence CID `bafyreiart5dqhvavcetvnbucltbndvvw3i3pzhgu2y2w5i2veo326rygx4`）
  - `kotoba-lang/amu` `main` @ `f2ff59a2ecc1bf92befd1ca4ed64632f95fcd08d`（63-module `FULL-MANIFEST`、`#1929`–`#1935`）
  - `network-awai/awai-os` `main` @ `0a47bdd3aa30c4d94dff3a47905f851422e9a336`（Otehon マニフェスト `1,264` プロジェクト）
- **KOTOBA-296 / KOTOBA-1036 厳格保護不変条件（物理実機・CTS 水増しゼロ）**:
  - `physical-p5-verified: false`、`physicalScorePct = 0`、`strictHardwareVerified = false`、`requires-owner-physical-gate: true`、`runtime-fallback-allowed: false` を維持。QEMU / Cuttlefish / 10-Gate Oracle の進展は `foundation-qemu-bp` のみに反映し、実機 Ryzen 7 7735HS / CTS strict 互換値へは合算しない。

### 8.2 Wave 4 → Wave 6 スコア推移と L0–L9 内訳

| 指標 | Wave 4 | Wave 6 | 差分 | 注記 |
| --- | ---: | ---: | ---: | --- |
| **Strict Compat (`strict_compat_bp`)** | 69 bp (6.9%) | **85 bp (8.5%)** | +16 bp | L0/L9 実証差分のみ加算 |
| **Remaining Gap (`remaining_gap_bp`)** | 931 bp (93.1%) | **915 bp (91.5%)** | -16 bp | `1000 - strict` |
| **Foundation / QEMU (`foundation_qemu_bp`)** | 420 bp (42.0%) | **565 bp (56.5%)** | +145 bp | M3 14-object KVM / 10-Gate Suite 反映（別軸管理） |
| **Amu Provenance Purity** | 102/110 (927 bp) | **110/110 (1000 bp)** | +73 bp | legacy compiler1 オブジェクト `0` |
| **Otehon Partition** | 1,264 / 36 | **1,264 / 36** | 0 | 36 サーフェスへ完全分割 |
| **ISA Parity (`x86_64` vs `AArch64`)** | 256 vs 82 (Δ174) | **261 vs 82 (Δ179)** | x86 +5 | `x86_64` 34 非欠損 / `AArch64` 21 非欠損 |
| **C-Free Ratio (`os/aiueos/`)** | 66,502 vs 62,392 (515 bp) | **67,496 vs 65,239 (508 bp)** | -7 bp | `.cljk` 25,031 LOC 含み全コード比 427 bp (`kernel/` 29,003 LOC) |

| Layer | Weight (bp) | Strict (bp) | Foundation/QEMU (bp) | Remaining Gap (bp) | Otehon Projects | Surfaces |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| L0 | 100 | 70 | 89 | 30 | 82 | 4 |
| L1 | 80 | 5 | 69 | 75 | 10 | 3 |
| L2 | 120 | 5 | 88 | 115 | 78 | 4 |
| L3 | 110 | 0 | 32 | 110 | 49 | 3 |
| L4 | 100 | 3 | 52 | 97 | 56 | 4 |
| L5 | 110 | 0 | 34 | 110 | 137 | 4 |
| L6 | 90 | 0 | 50 | 90 | 36 | 3 |
| L7 | 110 | 0 | 47 | 110 | 617 | 4 |
| L8 | 100 | 0 | 52 | 100 | 174 | 4 |
| L9 | 80 | 2 | 52 | 78 | 25 | 3 |

### 8.3 TOC 上位ボトルネックと Dijkstra 最短閉包パス（Wave 6）

- **TOC Top-5 ボトルネック**:
  1. `:surface/l0-amu-x86-64-kernel-codegen`（direct `4` + transitive `911` = total `915 bp`, 35 downstream surfaces, `:track/t1-amu` / `KOTOBA-1047`)
  2. `:surface/l0-amu-aarch64-kernel-codegen`（direct `7` + transitive `904` = total `911 bp`, 34 downstream, `:track/t1-amu` / `KOTOBA-1047`)
  3. `:surface/l1-uefi-pe32-boot`（direct `25` + transitive `860` = total `885 bp`, 31 downstream, `:track/t2-kernel-abi` / `KOTOBA-1048`)
  4. `:surface/l0-amu-smp-mmio-sysreg`（direct `11` + transitive `810` = total `821 bp`, 29 downstream, `:track/t1-amu` / `KOTOBA-1047`)
  5. `:surface/l2-pmm-vmm-wx-paging`（direct `30` + transitive `780` = total `810 bp`, 28 downstream, `:track/t2-kernel-abi` / `KOTOBA-1048`)
- **Dijkstra マイルストーン最短コスト・閉包工数（M1–M5）**:
  - **M1**（目標 Strict `165 bp`, `:surface/l2-pmm-vmm-wx-paging`）: critical cost `40` / closure effort `62`（remaining `77 bp`, 5 surfaces）
  - **M2**（目標 Strict `360 bp`, `:surface/l4-binder-ipc-driver`）: critical cost `117` / closure effort `234`（remaining `305 bp`, 13 surfaces）
  - **M3**（目標 Strict `575 bp`, `:surface/l4-keystore-keymint-trusty`）: critical cost `156` / closure effort `377`（remaining `502 bp`, 20 surfaces）
  - **M4**（目標 Strict `835 bp`, `:surface/l8-system-server-ams-wms-pms`）: critical cost `111` / closure effort `587`（remaining `722 bp`, 28 surfaces）
  - **M5**（目標 Strict `1000 bp`, `:surface/l8-lineageos24-sdk-extensions`）: critical cost `125` / closure effort `688`（remaining `895 bp`, 35 surfaces, `physical-device-hardware`）

### 8.4 Wave 6 整合検証

1. `bb scripts/check-aiueos-aosp-compat-oac.bb check` および `bb scripts/check-aiueos-aosp-compat-oac.bb compute`: OaC 適合性検査（正事例 3 件 + 負事例 8 件）および Amu ネイティブ `aiueos_aosp_gap` 1:1 クロスチェック完全一致（`strict=85`, `foundation/qemu=565`, `remaining=915`, `1264` プロジェクト / `36` サーフェス）。
2. `docs/stack-maturity-osdk/compute.mts`・`maturity.test.mts` 境界を `85 <= oacStrictCompatBp <= oacFoundationQemuBp`・`565 <= oacFoundationQemuBp <= 1000` へ引き上げ、`Repo Consistency: ok=true` および全テスト（`sonzai-sdk`, `sonzai-codegen`, `maturity`, `generated-conformance`）と Amu セルフホスト 25 スイートで整合検証を実施する。

## Wave 7: Gate K CTS/VTS 差分オラクルの拡張（2026-12-18, KOTOBA-1045）

aiueos#555（`c41e2ebd`）で Gate K を 4 ドメインから 9 ドメインに広げた。追加した K5〜K9 は、本ギャップデータ（ontology CID `bafyreiepuy5t7cmtvtzpubun23sy27zk6qbbl5kfjpre5spe3sqcx4h5bu`）で K1〜K4 が未計測のサーフェスのうち、残ギャップ（`surface-weight-bp - strict-compat-bp`）が大きい順に選んだ。

| ドメイン | 対象サーフェス | 残ギャップ | pass | fail | not-run |
| --- | --- | ---: | ---: | ---: | ---: |
| K5 | L3 syscall / VFS / init.rc・netstack | 110 bp | 7 | 0 | 3 |
| K6 | L5 Treble VINTF / composer・audio HAL / connectivity・sensors・power HAL | 85 bp | 6 | 0 | 0 |
| K7 | L8 system_server / LineageOS 24 SDK / AOSP システムアプリ | 70 bp | 5 | 0 | 2 |
| K8 | L1 AVB 2.0 / A/B OTA | 50 bp | 8 | 0 | 1 |
| K9 | L4 Keystore2・KeyMint / Ashmem・DMA-BUF | 40 bp | 5 | 0 | 1 |

- 計測先: gad 上のセッション専用 stock Android 17 Cuttlefish（instance 2, `127.0.0.1:6521`, AOSP build `17174557`, 非 root shell, verity enforcing, イメージ SHA-256 を記録）。計測後に破棄した。共有インスタンス 6520 には触れていない。
- not-run の 7 件（shell から読めない sysctl 3 件、AOSP に存在しない LineageOS SDK 2 件、unlocked 参照機での locked green boot 1 件、仮想 KeyMint での TEE 鍵保管 1 件）は数えていない。
- 参照機のみの証拠なので `strict_compat_bp` は変えていない。再計算結果: `strict=85`, `foundation/qemu=565`, `remaining=915`（前回と同じ）。
- 証拠メモを更新した後の ontology CID: `bafyreihf3nswtcnryl7r6rectqiu4eqlequfucgewjqe7bdcgg45w5cgym`（98,843 bytes DAG-CBOR）。
- 再現手順: `bb scripts/check-aiueos-aosp-compat-oac.bb check`、`bb scripts/check-aiueos-aosp-compat-oac.bb compute`（2 回実行して出力一致）、`bb scripts/check-ontology-as-code-conformance.bb check`、`node tools/sonzai-codegen.mts --check`、`node tools/kotoba-fmt-lint.mts --lint --strict lang/aiueos-aosp-compat-ontology.kotoba`。
- KOTOBA-296 の境界は不変（`physicalScorePct=0`, `strictHardwareVerified=false`, `devicePassCounted=false`, `requiresOwner=true`）。Comet Q 7735HS 事前確認は `blocked-unverified-inventory` のままで、実機はフラッシュしていない。
