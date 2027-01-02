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

## 3. 7 段階推移実測値（`#954` -> `#963` W1–3 -> `#968` W4 -> `#970` W5 -> `#973` W6 -> `#984` W7 -> **KOTOBA-1045 フォローアップ**）

`node docs/stack-maturity-osdk/compute.mts` により決定論的に算出した 7 段階推移を示す。すべての計上は 4 リポジトリ（`kotoba-lang`, `amu`, `aiueos`, `kotoba`）の **`main` マージ済みコミットと、そのマージツリーに含まれるレシートのみ** に基づく（各証拠は 1 回のみ計上、KOTOBA-296 厳守）。

| 領域 | 対象 | `#954` Eng / Full | `#963` W1–3 Eng / Full | `#968` W4 Eng / Full | `#970` W5 Eng / Full | `#973` W6 Eng / Full | `#984` W7 Eng / Full | **フォローアップ Eng Geo (Arith)** | **フォローアップ Full Geo (Arith)** | Level / TRL | Zero Dims | Eng Dijkstra (`-> 90+`) | Full Dijkstra (`-> 90+`) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|---|
| `language` | **Kotoba** | `52.48` / `37.52` | `62.36` / `43.07` | `65.23` / `44.64` | `80.12` / `52.63` | `86.54` / `55.98` | `89.69` / `57.60` | **`94.78`** (`94.83`) **`#1/10`** | **`60.20`** (`77.87`) `#10/10` | **`L3 / TRL 6`** | `none` | `94.78`（到達済み、`effort=0`） | `60.20 -> 95.90` (`effort=116`, `ownerGates=true`) |
| `compiler` | **Amu** | `49.66` / `30.36` | `63.92` / `37.16` | `65.42` / `37.85` | `77.07` / `43.15` | `86.27` / `47.23` | `89.64` / `48.70` | **`95.43`** (`95.59`) **`#1/10`** | **`51.20`** (`78.27`) `#10/10` | **`L3 / TRL 6`** | `hardwareValidationSignoff` | `95.43`（到達済み、`effort=0`） | `51.20 -> 97.85` (`effort=106`, `ownerGates=true`) |
| `os` | **AIUEOS** | `25.99` / `16.68` | `37.96` / `22.58` | `44.20` / `25.51` | `54.26` / `30.05` | `59.94` / `32.55` | `62.39` / `33.61` | **`63.94`** (`73.14`) **`#8/10`** | **`34.27`** (`59.31`) `#9/10` | **`L2 / TRL 4`** | `hardwareGateScore` | `63.94 -> 68.12` (`effort=16`, `reached=false`, `blockedByKotoba296Cap=true`) | `34.27 -> 96.27` (`effort=156`, `ownerGates=true`) |

### 2026-12-29 照合スナップショット（KOTOBA-1045 / Item 1652、スコア非膨張）

`compute.mts`・`gap-toc.mts`・`network-maturity.mts`・`lang/aiueos-aosp-compat-ontology.kotoba` および 3 リポジトリ（`amu`・`kotoba`・`aiueos`）のマージ済み `main` を照合した結果をまとめる。**数値スコア・重み・ルーブリック・ロードマップ差分・`requiresOwner` 隔離はすべて据え置き（ゼロ膨張、`JUN-1841` / `KOTOBA-296`）**。

#### 現在スコア・上限・Network (`proposalOnly`)

| 対象 | Eng Geo (Arith) / Rank | Full Geo (Arith) / Rank | Level / TRL | Zero Dims | Agent 上限 Eng / Full | Owner 込み上限 Eng / Full |
|---|---:|---:|---|---|---:|---:|
| **Kotoba** | `94.78` (`94.83`) `#1/10` | `60.20` (`77.87`) `#10/10` | `L3 / TRL 6` | `none` | `94.78` / `60.20` | `97.43` / `95.90` |
| **Amu** | `95.43` (`95.59`) `#1/10` | `51.20` (`78.27`) `#10/10` | `L3 / TRL 6` | `hardwareValidationSignoff` | `97.96` / `52.28` | `99.37` / `97.85` |
| **AIUEOS** | `63.94` (`73.14`) `#8/10` | `34.27` (`59.31`) `#9/10` | `L2 / TRL 4` | `hardwareGateScore` | `73.87` / `38.47` | `100.00` / `98.35` |

- **Network (`network-maturity.mts`, `proposalOnly: true`, `dataIsNotAuthority: true`, `grantsAuthority: false`)**: `arithmeticMean=27.9`, `geometricMeanStrict=0`, `geometricMeanFloored=16.52`, `ownerGateCount=2`（`independent-multi-operator`, `network-physical-and-slo`）、`staleReceipts=0`。

#### `strict-compat-bp` 照合結果

- `lang/aiueos-aosp-compat-ontology.kotoba` の 36 `CompatSurface` 合計は **`strict-compat-bp=103/1000 bp`**（残り **`897 bp`**）、`foundation-qemu-bp=570/1000 bp`（`:cid/ontology=bafyreiceer7wxac4noyovxe23a2e5kgj53pc3gusg2w23jz2sxgrhsdsy4`）。
- 推移: Wave 4 `69/1000`（`foundation-qemu-bp=420/1000`）→ Wave 6 `85/1000`（`565/1000`）→ `kotoba#1440` `89/1000` → `kotoba#1441/#1442` **`103/1000`**（`570/1000`）。
- 解消した文書ドリフト: `maturity-data.mts` 冒頭の `69/1000` 表記、および `lang/aiueos-aosp-compat-ontology.kotoba` の `forbidden-claim` / `claim` 見出しに残っていた `89/1000`・`911 bp` 表記を `103/1000`・`897 bp` へ揃えた。数値フィールドは不変。

#### 上流マージ済み PR 監査（すべてスコア変更なし）

- **`kotoba-lang/amu`**:
  - `#1910` (`a4c3bed6b`, 2026-12-22, `KOTOBA-999`): AArch64 固定長ベクタ読み出しの即値 `ADD` 置換検証器 + `kotoba999-amu1910-f1-f2-f3-fixedpoint-20261222.json`（`amu-s1` / `amu-s4` の `stateRef` に記録）。
  - `#1976` (`0061f0c9`, ADR 0427 part A): `amu-x86-uefi-pe32-application` の part A（part B `#2053`・part C `#2055` の完了により **`done`**）。
  - `#2053` (`1b18b5aa706022d624b1c965ed26c67eeb786320`, `2026-12-29T09:07:28Z`, ADR 0433): UEFI PE32+ **Part B**（`kernel-jump-to`, scratch/alloc regions, `ucs2`/`guid`/`bytes-literal`, `kfa` & `seed/74` compaction, `11/11` non-UEFI byte-identity, `gad` OVMF KVM `status=0`, `72/72` CI + `merge_group` green、スコア不変）。
  - `#2055` (`c8e7c5f895acf8308527591cbf55189035286172`, `2026-12-29T10:10:41Z`, ADR 0434): UEFI PE32+ **Part C**（multi-module `--source-path`/`--source-lock` ローダー・クロスモジュール安全性、`5/5` 変異捕捉、`s3`/`s5` パリティ、full CI + `merge_group` green）。**`amu-x86-uefi-pe32-application` を `done` へ遷移し、`os-uefi-pe32-boot` をアンブロック**（`os-uefi-pe32-boot` 自体は新 Amu での AIUEOS ローダー実機ブートまで `open` 維持・スコア不変）。
  - `#1977` (`b0e2fba2`, ADR 0428): `amu-s4` レバー 4 記録済み。
  - `#2049` (`d7254d11e`, 2026-12-25): `v0.1.0-preview.4`（ファイル/標準入出力、クロスコンパイル、ADR 0432 インプレース `conj`、大きい map/set）。`x86_64 <= 1.20x` 未達・`native-product.json` 未適格のためスコア不変。
  - `#2050` (`cac604cadad5467736e236245ad5b4b11175c3cb`, `2026-12-29T07:20:54Z`): `v0.1.0-preview.5`（`KOTOBA-1086` インプレース単一所有者 B+tree + 文字列キーキャッシュ、`KOTOBA-1095` ループ内ヘルパインライン化・ブランチレス化；`kotoba-1085-refuse-2-on-1095` は `NOT SAFE` のため保留）。24 ラウンド 19 Embench vs Clang `-O2`: Apple M4 `GEO19 p50 1.2935x`（`1.3655x` から改善）、Linux x86_64 `1.5460x`（`1.5729x` から改善、`<= 1.20x` 未達継続）、`top` 10 MB M4 `240.5 ms` / Linux `281.8 ms`、`PASS_ALL_PINS_FIXED_POINT`、`kotoba/lib/` スイープ `1897` `new_ref=0`、差分ファズ `2,304/2,304`（macOS）・`2,754/2,754`（Linux）。スコア不変。
  - `#2051` (`bf3a44ef3`, 2026-12-27, `KOTOBA-1102`): `tools/typed-mts/` のみ（`seed/` 無変更）、`@osdk/client@2.107.0` 検証証跡（`kotoba-lang#1057` 同期済み）。
  - `#2054` (`1ec244c0658674fa8f5933741cbac46143d61182`, `2026-12-29T09:38:07Z`, `KOTOBA-1105` / `KOTOBA-238`): `tools/typed-mts/` & `.github/workflows/typed-mts.yml` のみ（`seed/` 無変更、出力 `.mts`/`.mts.map` バイト不変）。厳密固定 `pnpm-lock.yaml`、S5 検証マニフェスト・fail-closed `admit`/`run-admitted` CLI、`30/30` テスト通過（`typed-mts-conformance` は D4 非必須）。スコア不変。
  - `#2056` (`7f0cc5bfe83b008040be46c618e3ae47d6fde31d`, `2026-12-29T16:39:03Z`, `KOTOBA-1088` #4): `__nm-*/__r6-*` `E7102` + `bytes-of-n` 性能修正。スコア不変。
  - `#2057` (`7f96480cd14804c1313c2f0710367f8f8f242323`, `2026-12-29T18:56:14Z`, `KOTOBA-1088` #2/#3): `:document` 返却 `E2104` + `E7106` `qwen35-*`（**`KOTOBA-1088` 4/4 `Done`**）。スコア不変。
  - `#2058` (`dcc41f838b150d3eeb5163657217b1b355314740`, `2026-12-29T21:13:30Z`, `amu-s4` Lever 5): 3-slot vcache・leaf inline `OP-VEC`/`conj`・32B anti-straddle。24R rotating-order paired Embench（`gad` CPU 15 vs `clang 18.1.3 -O2`）: `1.5679x -> 1.4410x`（`-8.1%`）、cycles `0.9059x`、insn `0.8827x`、`19/19` パリティ、diff-fuzz `1856/1856` + `224/224`（`<= 1.20x` 未達継続・スコア不変）。
  - `#2060` (`7f9c67a8bb6a53ef70673cd7530350791a50e7fd`, `2026-12-31T14:05:13Z`, `amu-s4` Lever 6): inner-loop read-only vcache bounds & counted-loop fuel hoisting・32 mod 64 body alignment・Rule 32 `MM-NODE-CAP 884736`（digest `7e32959b79402abb80757a0f0531dd0d75a17c2059fbf8c29f8b47ec0026e560`）。24R rotating-order paired Embench（`gad` vs `clang 18.1.3 -O2`, load `11.45-12.49`, `19/19` パリティ）: CPU `1.4519x -> 1.4042x`、wall `1.4041x -> 1.3686x`、insns `0.9347x`、branches `0.7454x`（上位改善 `edn-fir 0.8449x` / `picojpeg-dct 0.8890x` / `statemate-fsm 0.8938x` / `sglib-hash 0.9293x` / `aes-mix 0.9321x`）、diff-fuzz `1856/1856` linux & `224/224` kx64、`F1=F2=F3 edcbd621`、`s3/s5` resealed、`68/68` PR + `7/7` `merge_group` green（`x86_64 <= 1.20x` 未達継続のため `in-progress` 維持・スコア不変）。
  - `#2063` (`963366c7c286f31e1ad3c7017ed7221b462d168b`, `2026-12-31T18:04:39Z`, `amu-s4` Lever 7): `xg-va-opt` 単一利用者 `vector-assoc` インプレース + leaf-safe slot 209、`Srw` single-use let 除外 + 4x counted loop unroll、`OP-CMP NOT AND/OR` 融合、`Vmod==2` pre-loop vcache + `xg-il-fn` 最大 2 back-edges（Shape 3 は A/B 回帰により見送り）。Rule 32 引き上げ: `MM-TOK-CAP` `1064960->1097728`（digest `19ef826f617c911af9d9c5d0c518e06661ace15b332f9e561a106db649d84a61`）、`MM-NODE-CAP` `884736->917504`（digest `e14b74ad071fd24a1788d6e63edc9790eb99bf44f05c7b7993efabcd9e19a586`）、`MM-WORDS 33128448`。AWAI-18 24R 3-way rotating-order paired Embench（`gad`, `pinCpu=9`, `sibCpu=25`, `loadAvg 29.57->27.86`, `clang 18.1.3 -O2`, `19/19` パリティ, zero discarded）: CPU vs C `1.4740x -> 1.4113x`（`0.9574x` vs base）、wall `1.4570x -> 1.3980x`、insns `0.9338x`、branches `0.9162x`、`cycles:u 1.0045x`（ホスト負荷下）；上位改善 `huff-freq 0.6808x`（`2.3513x->1.6008x`）、`shellsort 0.7150x`（`1.4979x->1.0710x`）、`sglib-hash 0.8580x`（`1.9599x->1.6816x`）、`edn-fir 0.9745x`（`0.5953x br`）。`8/8` `merge_group` green（`selfhost-native 53011664582`）、`F1=F2=F3`（`93e049e8...`/`a1e0c5cb...`）、diff-fuzz `1856/1856` + `224/224`、`PASS_X86_BC_SAFETY`、両アーキ headroom、`s3/s5` resealed、`receipt_privacy Findings {}`；陳腐化した `contracts/ratchet-baseline.json:314`（`seed/70-x86_64-linux.kotoba 2808 vs 2977 main / 3454`）は Lever 8 向けに追跡（`x86_64 <= 1.20x` 未達継続のため `in-progress` 維持・スコア不変）。
  - `#2067` (`1ebb9af9338f831ba6f17fe8c069d0ab0066915e`, `2026-12-31T23:31:31Z`, `amu-s4` Lever 8): `OP-BIN 11 xg-mulhi64-fn?`・`xg-lh-wrap` + `mulc` LICM・`xg-il-fn` param aliasing + `Cval` const-arg propagation・5/7-op `%rcx` shift-or 融合・`S[1]=2` post-setup leaf・`bot-u4?` bottom-tested 4x unroll・`testl`・unsigned `u-lt`・`S[204]` bool-`%rax`・`lea` mul（`xg-rdia2` は A/B 回帰により見送り）。`contracts/ratchet-baseline.json` 更新（`seed/70-x86_64-linux.kotoba: 4271` + `#2062` 陳腐化 5 件同期、`count: 65`）& Rule 32 `MM-SIR-CAP 688128->753664`（`MM-WORDS 33390592`）。静穏 24R 3-way rotating-order paired Embench（`gad`, load `4.92->4.58`, CPU 9 `100%` idle, `clang 18.1.3 -O2`, `19/19` パリティ, `0` discarded）: CPU vs C `1.3356x -> 1.2628x`（`0.9455x`, `-5.45%`, `<= 1.20x` まで残り `0.0628x`）、wall `1.3265x -> 1.2581x`、cycles `1.3990x -> 1.3166x`、instructions `0.8158x`（`-18.42%`）、branches `0.7829x`（`-21.71%`）；上位 5 件 `aha-mont64 1.4592x->1.0452x`（ins `-54.45%`）・`huff-freq 1.4320x->1.0563x`・`matmult-int 1.3753x->1.1780x`・`sglib-hash 1.7015x->1.5121x`・`edn-fir 1.6111x->1.4898x`、ワースト 3 件 `ud-modinv 1.3709x`・`picojpeg-dct 1.6719x`・`qrduino-gf 1.5034x`。次期 Lever 9 標的: `picojpeg-dct`（`1.6719x`）・`aes-mix`（`1.6222x`）・`sglib-hash`（`1.5121x`）・`qrduino-gf`（`1.5034x`）・`edn-fir`（`1.4898x`）（`x86_64 <= 1.20x` 未達継続のため `in-progress` 維持・スコア不変）。
  - `#2068` (`82ca08ccff611789fca24fcb090d844c1f3ff35d`, `2027-01-01T03:34:44Z`, `amu-s4` Lever 9 + `repin-all-pins.cljc` クリーンアップ): `#2066`（`0ccfc386f`）を rebase/force-push なしでクリーンマージし **追加 Rule 32 引き上げゼロ**（`MM-WORDS 33390592 < 2^25`）、`seed/70-x86_64-linux.kotoba` `4,782` 行（39 ヘルパ再構成: `full-u?` 16-tap unroll、`imulq` `c1?`/`d5?` + `yield-dead?` 直接 `%rax` ロード、4-op `%rcx` shift-or/and-or 融合、`incq`+`movzbl`/`andl`、spill/reg `movzbl` byte-extract 融合、定数 `quot` magic multiplier、実行時 R1 厳密割り切り、実行時 R2b `%rdx` 再利用ユークリッド段階、`direct-dst?` インライン化、`xg-join-t` 厳格化）、`contracts/ratchet-baseline.json` `seed/70=4782`（`#2066` 陳腐化 5 件同期）、`scripts/seed/repin-all-pins.cljc` `try/finally` 一時ファイル回収（`--keep-tmp`, リーク `0`）。AWAI-18 24R 3-way paired Embench（`d9f018d2` vs `0ccfc386f` `a00c109d` vs `clang 18.1.3 -O2`, `19/19` パリティ, `0` discarded）: CPU vs C `1.2558x -> 1.1895x`（`l9/b=0.9472`）、wall `1.2430x -> 1.1891x`（**競合注記**: `load 46.16->45.58`・`pinIdleInitPct=6.12%`）。先行計測（vs `1ebb9af93`、全件併記）: `v6`（`load 15.74->14.75`）`1.3062x->1.2345x`（`l9/b=0.9451`）、`7084a981`（`load 27.51->28.93`）`1.3216x->1.2587x`（`l9/b=0.9524`）、`7c88e91c`（`load 49.22->43.39`）`1.3772x->1.2875x`（`l9/b=0.9349`）。検証: `F1=F2=F3`（`d9f018d2`/`2a13f0bc`）、diff-fuzz `5/5`（Linux fuel `4000/4000`, fold+cases `654/654`, kx64 `600/600`+`24/24`, `maps/model` `150/150`, `maps/projects` `196 ok`, `last_check` `71/71`）、`s3/s5` resealed、`receipt_privacy Findings {}`、`evidence.py check PASS`、`lever{5..9}` `10/10`、`74/74` PR + `8/8` `merge_group` green（静穏コア `load < 12` 確認用 24R Embench で競合なし `<= 1.20x` を実証するまで `amu-s4` は誠実に `in-progress` 維持・スコア不変）。
  - `#2069` (`7dd94ac3b2a63e596be33eb6f97925769bcd2eb3`, `2027-01-01T04:13:12Z`, `amu-s4` Lever 9 静穏コア確認・**`x86_64 <= 1.20x` Embench サブゲート達成**): `docs/qualification/kotoba1045-s4-lever9-embench-quiet-confirm-20270101.json`（コンパイラ/seed 変更ゼロ、既存 `20270101` 履歴レシートを非改変保持）。`gad` 物理コア対 `(9, 25)`（idle `98.99%->96.52%`、`loadavg 46.36->47.48`、`19/19` パリティ、`0` discarded、`perf_event_paranoid=4`）での 24R 3-way rotating-order paired Embench: ベースライン `0ccfc386f` = `1.2631x`（Lever 8 静穏値 `1.2628x` と `0.0003x` 以内で一致）→ Lever 9 `82ca08cc`（`d9f018d2`）= **`1.1826x` CPU**・**`1.1798x` wall**・**`1.1735x` min**（`l9/b=0.9363`, `-6.37%`）。`receipt_privacy Findings {}`・`evidence.py check PASS`・`static-ratchets 7/7 PASS`・`perf-contract-amu PASS`・`8/8` `merge_group` green。**達成計上は `x86_64 <= 1.20x` Embench サブゲートのみ**であり、独立した `aarch64-macos <= 1.00x` / 全 M104 クロス ISA リリース CLI 適格化（`native-product.json` は `requiresOwner: true`）および `KOTOBA-296` 実機サブゲートは未達維持のため `amu-s4` は `in-progress` 維持・スコア不変。
  - `#2070` (`f434f144df794e96bf3f3115137e9e560a394c74`, `2027-01-01T06:05:17Z`, `KOTOBA-1047` PR 1, `8/8` `merge_group` green, スコア不変): `aarch64-aiueos-kernel-v1`（`ET_REL` / `ET_DYN`）に `.bss`/`.high_bss` 配列スタブ（`bss-addr-<k>-<N>` / `highbss-addr-<k>-<N>`, ADR 0385 / ADR 0387）を追加し、`kotoba` `358e5d6c4` の **13/13 M3 live `.bss` エンジンで `E7102 detail 1` を解消**（`arm64-ios` `MH_DYLIB` は `E7102` 拒否維持、`AARCH64_ONE_EXPORT_SHA256` `d710bd01...` バイト不変、`qemu-aarch64-static` `a=87 b=107` `exit 0`、`F1=F2=F3` Mac `65d8e4a7...` / `x86_64-linux` `ff9b3960...`、Rule 32 引き上げゼロ、`static-ratchets 7/7`、`receipt_privacy Findings {}`、`evidence.py check PASS` `131.3 MB`）。
  - `#2072` (`2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac`, `2027-01-01T09:31:18Z`, `KOTOBA-1047` PR 2, `8/8` `merge_group` green, スコア不変): (1) standalone `--artifact object` での dual-ISA `kernel-try-lock-u32`/`kernel-unlock-u32`（`XK-LOCK-FIRST=56`、非ロック `one_x64.o` `4d68de1d...` / `one_a64.o` `d710bd01...` 不変）、(2) dual-ISA locked multi-module `--artifact object`（`--source-path`/`--source-lock`、`kp-obj-elf`/`kp-copy-link-m`、`ao-stack-args` `6..16`）、(3) profile-0 動的 outgoing stack slot バグ修正（`seed/70-x86_64-linux.kotoba:349`、0 行増減、`gad@gad` 実測 `sum12` `ms=76/mr=100` 両アーキ x86_64 & NDK r27c AArch64 `qemu-aarch64-static`）、(4) Rule 32 `MM-NODE-CAP 917504 -> 933888`（digest `ec4980d6b0e973d67f3d6517605f1bd026ff44bd7e8efec8ab60f9a2ddd00837`, `evaluateCompilerStaticCapacityRaise` `2026-12-18.4`, `agent-autonomous-execute`, `requiresOwner: false`, `MM-WORDS 33521664 < 2^25`）、(5) `F1=F2=F3` `gad@gad` `e3bc4819460ddcbf14a17d597ec4d24964212f8ad48418d6abc6eab75803111d`（`9,348,256 B`）/ Mac container `7d6ec025...`。(6) `kotoba` `358e5d6c4` 3-way マトリクス: **13/13 M3 live `.bss` エンジン dual-ISA PASS**、`mldsa_verify` `LOCK(4)` & `mldsa_sample` `LOCK(2)` dual-ISA PASS、`value_runtime_syscall_plan` & `value-handle-plan` dual-ISA PASS、`value_handle_arena` `E2101` 解消 → ADR 0373 `E7106 detail 7`、`cid-v1-admit` & `value_runtime_*` `E2004` 解消。意図的 fail-closed 境界は維持: ADR 0400 `E7107`、ADR 0384 `sha256:252` `E2108`、ADR 0373 `E7106`（`value_handle_arena` `detail 7`, `digest_equal` `detail 20`, `ed25519_verify` `detail 9`, `sha512_stream` `detail 1407`）、image-private `E2101`（`kernel-load-u8-64k`, `value_runtime`）、`o1_pmm_vmm_live` `kernel-fence-full` on aarch64。注記: `2d0978c2` マージ後 push の `mac-root`（job `164491901613`）が step 10（KOTOBA-1081）で失敗（マージ前 `merge_group` は `8/8` green）、`kotoba` 側 `amu` pin（`82ca08cc -> 2d0978c2`）は未更新。スコア不変（Kotoba `94.78/60.20`, Amu `95.43/51.20`, AIUEOS `63.94/34.27`, `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareGateScore=0`, `hardwareDrivers=15<=15`）。
  - `#2078` (`4ca9a625ac38b53ef312ce60d9d8c11c724257a6`, `2027-01-02T07:49:56Z`, `KOTOBA-1047`, PR checks `67` pass / `5` skipped / `0` failed, スコア不変): AArch64 opt-in `ao-fence-lib` IDs 36..38 `kernel-fence-load/store/full`（`dmb ld` `0xD5033DBF` / `dmb st` `0xD5033EBF` / `dmb sy` `0xD5033FBF`, 戻り値 `0`, `seed/74-x86_64-aiueos-object.kotoba` `3,484` 行維持）、object route（`mode == 0` のみ）`OP-STR`（`adr x9, #imm` fixup kind `23`）/ `RT-STRING-LENGTH-VIA`（`c=1`: `ldr x9, [x9]`）/ 8B `.text` パディング / AAPCS64 `:f64` export shim（`n<=5`; `shared`/`dylib` は `E7101` 拒否維持）。`kotoba` `dc3849d86` 向け `DRIVER_SOURCES` dual-ISA: **`15/18 -> 17/18 PASS`**（`14/14` live `.bss`、`o1_pmm_vmm_live` `31,777 B` / `o1_kernel_codegen` `2,869 B`、`gad@gad` `qemu-aarch64-static` + NDK clang で X64 vs A64 パリティ一致、`o1_e1000e_driver` はレガシー PCI Type 1 I/O ポート `0xcf8`/`0xcfc` のため誠実に fail-closed `E2101 kernel-out-u32`）。1 ラウンド `PASS_ALL_PINS_FIXED_POINT`（`52235cd1...`/`6dca7b41...`/`e2321baa...`）、`static-ratchets 7/7`、`PASS_AIUEOS_AARCH64_OBJECT`、`dual-isa` `2/2`、先行 `KOTOBA-1047` `6/6`（`l0-amu-aarch64-kernel-codegen` は残 `4 bp` が `KOTOBA-296` 実機ブートのため `26/30 bp` 据置・スコア不変）。新規 **`#2079`** (`679d7eff20ad93707d83b6bb81e05c33f4a5d53b`, `2027-01-02T10:28:07Z`, `KOTOBA-1045`, `item:1946`, スコア不変): `seed/41-a64gen.kotoba` `t2-limm-rep` + `a64-va-opt`（`RT-VECTOR-ASSOC 184->208`、`OP-RT 160 Sbad[src]=1` ガード強化、shifted-ALU fusion は `crc32`/`aes-mix` 回帰のため戻し）+ Rule 32 再配分（`MM-WORDS < 2^25`, heap 不変: static `MM-SIR-CAP 720896->753664`/`MM-OUT-CAP 11534336->11403264`, core `MM-SIR-CAP 491520->524288` で `G1=G2=G3` 復旧）+ `a64box.py` slot 26（`+208 assoc_in_place`）+ `registry-arm.kotoba`（`edn`/`picojpeg` `-8 B`）。Apple M4 24R 3-way（`19/19` パリティ・`13/13` 健全性・load `23.63->25.51`）: `GEO19 CPU p50` **`1.2569x -> 1.2011x`**（`opt/base 0.9557x`, `-4.43%`）・wall `1.2228x -> 1.1775x`（`huff-freq 1.9182x->1.2788x`・`shellsort 1.3527x->1.0007x`・`bitcount 1.4651x->1.2568x`、`<= 1.00x` 未達残り約 `16.7%`）。`F1=F2=F3` M4 `5d8a20c5...` / Core `G1=G2=G3` `078ae0d2...` / `gad` `f1479bd6...`、`static-ratchets 7/7`、`amu-s4` `in-progress` 維持。さらに **`#2080`** (`e6aa4c7d7845e05dc93901a720fd221113da47de`, `2027-01-02T11:13:11Z`, `KOTOBA-1045`/`KOTOBA-1048`, `item:1962`, スコア不変): `seed/74-x86_64-aiueos-object.kotoba:2503`（`3484 L` 維持・`seed/84` 非編集）の `xo-efi-pack` PE32+ EFI `ImageBase` を `0x00400000 -> 0x05000000`（80 MiB）へ引き上げ、`kernel/linker.ld` `.high_bss` `0x400000..0x600000` 衝突を解消（`gad@gad` OVMF 2024.02 KVM: 実サイズ `2,203,648 B` 6-PHDR `KERNEL.ELF` `31317268...` + 13 モジュール `BOOTX64.EFI` `346,624 B` `d3b17247...` → `OVMF_KERNEL_HANDOFF_OK` `rax=0x414955454f534f4b`/`bssZero=true`/`highBssZero=true`/`14/14` neg/`15/15` kneg、`F1=F2` `3c246488...` / Linux `3f38f868...` / Core `4c11d0a8a9c6`、`amu-uefi-application 4/4`、`static-ratchets 7/7`）。
- **`kotoba-lang/kotoba`**: `#1450`（GHSA-941）・`#1451`（`os-cfree-pmm-vmm` 部分スライス）は記録済み。新規に **`#1466`** (`80c00a4bb`, `aiueos#108` C スケジューラのタイマーマスク時ロック保持者保護 + `aiueos#321` QEMU UEFI リトライ前の ESP 復元) と **`#1467`** (`dcee7880d`, `aiueos#149` CI でのカーネルオブジェクト再現ラチェット `134/161` on `ce982703` / `151/161` on `07231151a`, `6/6` 改ざん拒否) を `gap-toc.mts`・`maturity-data.mts` に追記（いずれも C-TCB/来歴確認のためスコア不変）。加えて **`#1485`** (`c0bb0c1b3f5cf86ec6df26036aa87a59ec243220`, `2026-12-29T07:18:08Z`, `os-cfree-pmm-vmm` `.bss` バックエンド純 Kotoba PMM/VMM/PTE/CoW エンジン、`gad` KVM `exit 85` `checks=206`・`602,512 B`・純 Kotoba `.text` `99.83%`・変異 `14/14` 捕捉・macOS merge queue green、未完スライスのため `open` 維持・スコア不変)、**`#1486`** (`b2568c8ac24b25c0cbf116c68f2a314ae62c2ecf`, `2026-12-29T08:13:02Z`, `os-smp-sched-syscall` 純 Kotoba `.bss` バックエンドエンジン `native/o1_smp_sched_live.kotoba`、M3 stage bit 13、`41` 新規チェック → `checks=247`・`676,864 B`・純 Kotoba `.text` `99.85%`・no-NIC `exit=87`・変異 `16/16` 捕捉・`sonzai-aiueos-driver` 16 変異同期・C/asm 編集ゼロ; Amu `e7d3786b` では `aarch64` `E7102 detail 1` のため `x86_64` のみ・ローカル macOS TCG は既存の `vec 14` 残存; `in-progress`/partial 維持・スコア不変)、および **`#1487`** (`81e2bfcf85dc157b339d04c9f9d7b7e6fceb31c1`, `2026-12-29T09:47:54Z`, `os-binder-ashmem` 純 Kotoba `.bss` バックエンドエンジン `native/o1_binder_ashmem_live.kotoba`、M3 stage bit 14、`checks=287`・`759,432 B`・`aiueos_m3_bss_end=0x1cfb00`・純 Kotoba `.text` `99.86%`・no-NIC `exit=87`・変異 `18/18` 捕捉・`sonzai-aiueos-driver` CID `bafyreihm4wdtadnjb35qsiwsmeybvk6qcc4f5pj2pvtivrj2eatvjllfly`・Dual-ISA O1 3/3 pass・C/asm 編集ゼロ; Amu `e7d3786b` では `aarch64` `E7102 detail 1` のため `x86_64` のみ・ローカル macOS TCG は既存の `vec 14` 残存; `in-progress`/partial 維持・スコア不変)、および **`#1489`** (`d3ce9ee6795c7ebe57bf6f52d143acfd1d383b49`, `2026-12-29T12:50:28Z`, `os-selinux-keymint` 純 Kotoba `.bss` バックエンドエンジン `native/o1_selinux_keymint_live.kotoba`、`45,827 B` / `8` exports / `8 KiB` static `.bss`、M3 stage bit 15、`42` 新規チェック → `checks=329`・`817,432 B`・`aiueos_m3_bss_end=0x1dfb00`・純 Kotoba `.text` `99.88%`・no-NIC `exit=87`・変異 `20/20` 捕捉・`sonzai-aiueos-driver` CID `bafyreif7je5ai6ag7oxm7movizeouzsxizp7nm3ksz5f6jd44exqjvne7u`・Dual-ISA O1 3/3 pass・C/asm 編集ゼロ; Amu `e7d3786b` では `aarch64` `E7102 detail 1` のため `x86_64` のみ・ローカル macOS TCG は既存 `vec 14`・7735HS TEE KeyMint は P5/owner ゲート維持; `open`/partial 維持・スコア不変)、**`#1492`** (`e8b3b1ba395afea38b5d87771ee373f2a6c5484e`, `2026-12-29T15:11:15Z`, `os-vfs-proc-sys-dev` stage bit 16, `checks=377`, `879,504 B`, `bss_end=0x1f1000` / `60.00 KiB` headroom, `99.88%` Kotoba `.text`, `22/22` 変異捕捉 on `gad` KVM, `sonzai` CID `bafyreiaahab3fvqqymybge6v674lt4lggifedtwu6up3ilyg7oskrw6bj4`, `in-progress` 維持・スコア不変)、**`#1493`** (`7762b59a859c6ea0b9081e7d862f7ed53f4e275d`, `2026-12-29T16:34:38Z`, TLS 1.3 Security PR A: `VULN-001/002/006/009` + `VULN-010` hygiene, `72/72` host+QEMU, `KERNEL.ELF=2,092,768 B`, `repro 136/27`, `gad` KVM `exit=85`, スコア不変)、**`#1494`** (`64bb1bdda40fa6a3b8116f1771352a779b463c63`, `2026-12-29T18:09:32Z`, `os-uefi-pe32-boot` + `amu` pin `7f0cc5bf`, `gad` OVMF 2024.02 KVM `QEMU_RC=0`, corrupt-ELF fail-closed, `6/6` `merge_group` green, `open` 維持・スコア不変)、**`#1495`** (`92b370caa9d1ec16a75221d2743cf3d78a3701d5`, `2026-12-29T19:47:14Z`, Security PR B: `VULN-003/004/005/007/008`, `KERNEL.ELF=2,093,360 B`, `6/6` `merge_group` green; **全 `10/10` `aiueos#561` GHSA がコード修正済み**・外部開示は owner-gated・スコア不変)、**`#1496`** (`6867078b480fbe1184d4b701e0f0058d33824d1b`, `2026-12-29T20:23:02Z`, `amu` pin `7f96480c` [`#2057`] + 4 `qwen35-*` TOCTOU `let-bindings`, `repro 155/155`, `PASS_SOURCE_PIN_AUDIT 1869+26`, OVMF KVM `2/2`, `5/5` PR + `6/6` `merge_group` first-attempt green, スコア不変)、および **`#1497`** (`c52c6ac4aa02e2c8a17d4ad0a249bb415616d803`, `2026-12-29T22:11:20Z`, `os-avb2-ab-kvm` stage bit 17, `checks=398`, `929,712 B`, `99.89%` Kotoba `.text`, `bss_end=0x1ff000` / `4.00 KiB` headroom, `24/24` 変異捕捉 on `gad` KVM, `6/6` 改ざん/欠落ディスク負例捕捉, `in-progress` 維持・スコア不変)、**`#1501`** (`1fa693ba7fc06220f4910c9a5d8fe85ceee6dfc4`, `2026-12-31T19:16:54Z`, `aiueos#320` **CLOSED**: 19 件の TCB 差分レビュー・ダイジェスト更新・ネイティブ CI 検証器追加、スコア不変)、**`#1502`** (`350208366ddb0b55d7ec9612145132d76c1c7634`, `2026-12-31T19:23:03Z`, `aiueos#144` **CLOSED**: import 由来の `forbid-effects` 導出・`grant.net/allow-url?` を `provider.http`/`object-transport` で fail-closed 強制、スコア不変)、**`#1503`** (`8b86452e0e46abd9cb3442eddcbbe16b2f42b071`, `2026-12-31T19:34:35Z`, `aiueos#406` 進捗・誠実に **OPEN** 維持: ネイティブ x86_64 契約ベクタ検証器 `scripts/ci/check-aiueos-contract-vectors.mts` + `aiueos-contract-vectors.yml` が再現済み 7 カーネルオブジェクト［`100` ベクタ、`129` ステップ、`65` メモリアサーション、`0` エラー］を実行、`3` 件 `blockedByCompiler`［`cid-v1-admit` `E2004`, `value-runtime-cas-verify` `E2004`, `value-handle-arena` `E2101`］、`3` 件 non-standalone、`148/155` 件は未接続、スコア不変)、および `aiueos#148` の Amu `7f96480c` 再計測（`2/10` コンパイル［`value-handle-plan.kotoba` 含む］、`6/10` `E2004`、`2/10` `E2101`、誠実に **OPEN** 維持・スコア不変）、**`#1504`** (`e97acec935e6985964d1b68d95c0e457ac46ca47`, `2026-12-31T20:13:35Z`, M3/UEFI 上限を `2 MiB -> 4 MiB` へ引き上げ、後続純 Kotoba カーネル段階の `4.00 KiB .bss` / `3,792 B` ELF 上限ボトルネックを解消、スコア不変)、および **`#1505`** (`f4de01296d05cc2586d80e0ea3edb76aab34fd0a`, `2026-12-31T20:26:53Z`, `aiueos#406` ネイティブ x86_64 契約ベクタ検証器を `7 -> 31` 独立再現カーネルオブジェクトへ拡張: `577` ベクタ、`698` ステップ、`290` メモリアサーション、`gad` `7/7` テスト［負例 `6` 件含む］`1.61s`、`9/9` `merge_group` green、ADR-0250..0268 ブラウザ契約対オブジェクトドリフト `3` 件［`browser-reduce-v1`, `browser-frame2-v1`, `browser-ime-v2`］を検査弱体化なしで検出、コンパイラブロック `3` 件［`cid-v1-admit` `E2004`, `value_runtime_cas_verify` `E2004`, `value_handle_arena` `E2101`］、`aiueos#406` は誠実に **OPEN** 維持・スコア不変)、および **`#1506`** (`ae4fc53f63f4ed6ac282eea20375e126dcf7b0cb`, `2026-12-31T21:01:45Z`, `os-init-netstack` `.bss` バックエンド純 Kotoba PID 1 init supervisor・write-once `ro.*` ストア・Green-Cross default-egress-off・SSRF/metadata ブロック・特権ポート保護・単調世代ループバック TCP/UDP エンジン、stage bit 18、`requiredMask=524287`、`57` チェック → 計 `checks=455`、`987,744 B`、SHA-256 `b321484071c38fdd18303b28f1d3a848b1a1edc83b5526b13d16fcbb68f69771`、`bss_end=0x210000`［`0x400000` 以下に `1,984.00 KiB` headroom］、純 Kotoba `.text` `99.90%`、`gad` KVM 変異 `26/26` 捕捉、no-NIC `exit=87`、`sonzai` CID `bafyreibaxkahve5wuy2ybbv3qkok2443uazwasctm7imy43udlkuqvxahe`、C/asm 編集ゼロ、`open` 維持・スコア不変)、および **`#1507`** (`214694fe0ba6359c9b16480a67273f38037f674c`, `2026-12-31T21:18:00Z`, `aiueos#406` batch 3: ADR-0250..0270 ブラウザ契約ドリフト `3` 件すべてをアサーション弱体化なしで解消、ネイティブ x86_64 契約ベクタ検証器を `31 -> 52` 再現カーネルオブジェクト［`42` `.edn` + `10` standalone RFC/algo / `11` シンボル、`977` ベクタ、`1,357` ステップ、`822` メモリアサーション、残存ドリフト `0`］へ拡張、`gad` `8/8` テスト・`7/7` static ratchets・`17/17` PR + `9/9` `merge_group` green；`aiueos#406` は誠実に **OPEN** 維持［`3` `blockedByCompiler`、`4` `notReproducedByteDrift`、`2` `missingExternalFixture`、`3` `notStandaloneKernelObjects`、`103` `.edn` 契約なし再現オブジェクト］；Handan `ontology.fresh=false` 根本原因: 陳腐化オントロジレシート `decidedAt 2026-12-30T21:49:51.983Z`［`ageMinutes=1410`, hold 誠実維持］、スコア不変)、および **`#1508`** (`1c09c09de6268972336a3f0e2c5483709af57ac8`, `2026-12-31T21:45:05Z`, `os-bionic-linker` `.bss` バックエンド純 Kotoba エンジン、stage bit 19、`59` チェック → 計 `checks=514`、ELF `1,049,840 B` SHA-256 `ed441bb1ce91bb7c93f03796d7b125f3cd99ed72504999e00ffd4583e2c94171`、`bss_end=0x221000`［`0x400000` 以下に `1,916.00 KiB` headroom］、純 Kotoba `.text` `99.90%`、`gad@gad` KVM 変異 `28/28` 捕捉、no-NIC `exit=87`、Dual-ISA O1 `3/3`、static-ratchets `7/7`、`sonzai` CID `bafyreibkoosyksx6o6oe4s6rf5ppai5cdhsth2t3wa22ujzw5cikiwr7oi`、C/asm 編集ゼロ、`open` 維持・スコア不変)、および **`#1509`** (`4020c24e4d077046488ac9f24b8ba2e18812d33d`, `2026-12-31T21:51:29Z`, `aiueos#406` batch 4: ネイティブ x86_64 検証器を `52 -> 73/155` 独立再現オブジェクト［`44` `.edn` + `29` standalone / `31` シンボル、`1,080` ベクタ、`1,460` ステップ、`830` メモリアサーション］へ拡張、`gad` `9/9` テスト・`7/7` static ratchets・`14/14` PR + `9/9` `merge_group` green；`missingExternalFixture` `2 -> 0` 解消［オフライン `make_qwen35_header_fixture.py` + 固定 SHA-256］、`qwen35-matvec.o` は Amu `7f96480c` fuel `16777216` でバイト同一証明［delta `0`, `216,584 B`］；`aiueos#406` は誠実に **OPEN** 維持［`3` compiler-blocked、`4` byte-drift、`3` non-standalone、`82` unwired 再現オブジェクト］；Handan `ontologyFresh=true`・`replan=false`・`fresh=true` を `gad@gad`［CRT v139 / trees v113］で回復確認、スコア不変)、および **`#1511`** (`e6988007dac601d96957b06cdbb303137ca594d1`, `2026-12-31T22:23:10Z`, `os-zygote-art-apk` `.bss` バックエンド純 Kotoba エンジン、stage bit 20、`62` チェック → 計 `checks=576`、ELF `1,116,040 B` SHA-256 `337d9a7783c78eace9db26dd6d0e212b5d0d565469593204dfeeb72be35d6d33`、`bss_end=0x233000`［`0x400000` 以下に `1,844.00 KiB` headroom］、純 Kotoba `.text` `99.91%`、`gad@gad` KVM 変異 `30/30` 捕捉、no-NIC `exit=87`、Dual-ISA O1 `3/3`、`9/9` `merge_group` green、`sonzai` CID `bafyreibthyjfdqiqxsplogg5bavu7iuh66a23ncmp6bt6w43syk2hwrvea`、C/asm 編集ゼロ、Amu `7f96480c` 下では `aarch64` `E7102 detail 1` のため `x86_64` のみ、`open` 維持・スコア不変)、および **`#1512`** (`19a58d3b7e11f1efdc960d4c523025cb5a6aeacf`, `2026-12-31T23:01:55Z`, `os-treble-hal` `.bss` バックエンド純 Kotoba エンジン、stage bit 21、`65` チェック → 計 `checks=641`、ELF `1,178,128 B` SHA-256 `1ec8d6472c28b1d0ae6d7aa4cafa31b88025aa1af32a9982f081eb86dec1706d`、`bss_end=0x244000`［`0x400000` 以下に `1,776.00 KiB` headroom］、純 Kotoba `.text` `99.91%`、`gad@gad` KVM 変異 `32/32` 捕捉、no-NIC `exit=87`、Dual-ISA O1 `3/3`、`9/9` `merge_group` green、`sonzai` CID `bafyreidmw2zillf4ulxwokcheaebsvensq7nnskioa5bdoqadtwzv7wu2y`、C/asm 編集ゼロ、Amu `7f96480c` 下では `aarch64` `E7102 detail 1` のため `x86_64` のみ、`open` 維持・スコア不変)、および **`#1510`** (`047bf8e9c45c848b1a8a6d25ff1ad57083c77531`, `2026-12-31T23:18:38Z`, `aiueos#406` batch 5: ネイティブ x86_64 検証器を `73 -> 127` `.o` オブジェクト［再現済み独立 `126` 件: `44` `.edn` + `82` standalone / `104` シンボル + fuel `16777216` 来歴固定 `qwen35-matvec.o`］、`1,310` ベクタ［`+230`］、`1,724` ステップ［`+264`］、`906` メモリアサーション［`+76`］へ拡張；`qwen35-matvec-v1.edn` を `NOT_REPRODUCED_BYTE_DRIFT` `4 -> 3` から `PROVENANCE_PINNED_FUEL_FOLLOWUP` へ移行［`37` ベクタ、`71` ステップ、`34` bit-exact f32 行アサーション、全 `11` 拒否コード `-1..-11 + 0`］；`aiueos#406` は誠実に **OPEN** 維持［未接続再現オブジェクト約 `29` 件、`3` byte-drift、`3` compiler-blocked、`3` non-standalone］、スコア不変)、および **`#1513`** (`ff2129e892b2d35fccf320159598e2a1fa46cc6a`, `2026-12-31T23:41:52Z`, `os-system-server` `.bss` バックエンド純 Kotoba エンジン、stage id `ssl` bit 22、`62` チェック → 計 `checks=703`、ELF `1,236,120 B` SHA-256 `7c96dede9973ec8deac43f81e6ccb637125504cf7294660084168eb9047c6269`、`bss_end=0x254000`［`0x400000` 以下に `1,712.00 KiB` headroom］、純 Kotoba `.text` `99.92%`、`gad@gad` KVM 変異 `34/34` 捕捉［`sys-pms-dangerous-bypass`, `sys-wms-tapjack-bypass` 含む］、no-NIC `exit=87`、Dual-ISA O1 `3/3`、`9/9` `merge_group` green、`sonzai` CID `bafyreigtyf7tpg4jd4y4wvdx2zpvwr3ikjk4ngyo2adyl7af5dr6itleru`、C/asm 編集ゼロ、Amu `7f96480c` 下では `aarch64` `E7102 detail 1` のため `x86_64` のみ、`open` 維持・スコア不変)、および **`#1514`** (`c03f463fc6ab249421aede6c00313b1a9331753e`, `2026-12-31T23:51:52Z`, `aiueos#406` Wave 10 最終スイープ: 残り `23` Ring-3 再現カーネルオブジェクト［`7` TLS 1.3・`7` parser/crypto・`9` sys/CPU、zero-mock `sha256_region` ブリッジ］+ `6` Ring-0 専用 fail-closed 計上［`RING0_PRIVILEGED_OBJECTS`］を接続し、**全 `155/155` 再現 x86_64 ELF64 オブジェクトを未接続ゼロ（`otherReproducedObjectsNotYetWired: 0`）で完全計上**；`gad@gad` 上で `150` オブジェクト実機ネイティブ実行［再現 Ring-3 `149/155` (`44` `.edn` + `105` standalone / `137` シンボル) + 来歴固定 `qwen35-matvec.o`］、`1,407` ベクタ、`1,821` ステップ、`932` メモリアサーション、`12/12` テスト、`7/7` static ratchets、`14/14` PR + `9/9` `merge_group` green；`aiueos#406` は外部ブロッカー［`3` compiler-blocked 契約・`1` `qwen35-matvec` fuel pin followup・`3` byte-drift tokenizer（`2 MiB` 上限）・`3` non-standalone 契約］のため誠実に **OPEN** 維持、スコア不変)、および **`#1515`** (`5fc548c0678afbadbaef831e519f8b19431ee6c2`, `2027-01-01T00:34:35Z`, `os-webview` `.bss` バックエンド純 Kotoba policy/sandbox/origin/Green-Cross egress/SSRF/IPC レイヤ、stage id `wvw` bit 23、`70` チェック → 計 `checks=773`、ELF `1,302,296 B` SHA-256 `070b7f60f6c76bdb90d3c8e9074b581ff59213d0baa568a95759e64148b63b22`、`bss_end=0x266000`［`0x400000` 以下に `1,640.00 KiB` headroom］、純 Kotoba `.text` `99.92%`、`gad@gad` KVM 変異 `36/36` 捕捉［`wvw-egress-default-bypass`, `wvw-ssrf-private-bypass` 含む］、no-NIC `exit=87`、Dual-ISA O1 `3/3`、`16/16` PR + `8/9` `merge_group` green、`sonzai` CID `bafyreihe2nuccyerq6ivn6ptz2y2rx6b3xhlixkgqbnmngimy27uymidsm`、C/asm 編集ゼロ、Amu `7f96480c` 下では `aarch64` `E7102 detail 1` のため `x86_64` のみ；純 Kotoba M3 ポリシー/サンドボックス/オリジン/egress/SSRF/IPC 層のみであり Chromium/Blink/V8 ではなく RC147 WebView `157.0.8103.78`・stock AOSP WebView `149` と明確に区別、`blocked` 維持・スコア不変)、および **`#1516`** (`6410575f6c21cef0696e12fa00dc06338aa28b3f`, `2027-01-01T01:31:11Z`, `os-awai-apps` `.bss` バックエンド純 Kotoba M3 Awai/Meiji アプリ許可・Gate K11 カタログ・PQ ハイブリッド署名・Grant 隔離・Home ピン留め・`ConfirmationPolicy` ルータ、stage id `awa` bit 24、`69` チェック → 計 `checks=842`、ELF `1,364,368 B` SHA-256 `465d692eef489734368d07d3d11e5a95f5ac46976112295440cf7942426e8b4c`、`bss_end=0x277000`［`0x400000` 以下に `1,572.00 KiB` headroom］、純 Kotoba `.text` `99.93%`、`gad@gad` KVM 変異 `38/38` 捕捉［`awa-pq-sig-bypass`, `awa-grant-isolation-bypass` 含む］、no-NIC `exit=87`、Dual-ISA O1 `3/3`、`16/16` PR + `9/9` `merge_group` green、`sonzai` CID `bafyreib4snblgogsvhnh24c2lovph7nzpha7z7q6wrpdc43rpe3e4phc3m`、C/asm 編集ゼロ、Amu `7f96480c` 下では `aarch64` `E7102 detail 1` のため `x86_64` のみ；純 Kotoba M3 ポリシー層のみであり Gate K11 で欠落検出された RC147 Android APK とは明確に区別、`open` 維持・スコア不変)、および **`#1517`** (`5a25dca150afb361ad2740e124a2c7e3de791b50`, `2027-01-01T02:15:45Z`, 非ブロック最終 rank 29 M3 段階 `os-ext-native-libs` `.bss` バックエンド純 Kotoba エンジン、stage id `enl` bit 25、`requiredMask=67108863`、`65` チェック → 計 `checks=907`、`objects=17`、`exports=133`、ELF `1,422,344 B` SHA-256 `30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8`、`bss_end=0x287000`［`0x400000` 以下に `1,508.00 KiB` headroom］、純 Kotoba `.text` `99.93%`、`gad@gad` KVM 変異 `40/40` 捕捉［`enl-hardening-bypass`, `enl-seccomp-escape-bypass` 含む］、`KOTOBA-262` Hermes hard-deny・7-bit ELF 硬化・ADR-0093 秘密保護、no-NIC `exit=87`、Dual-ISA O1 `3/3`、static-ratchets `7/7`、`sonzai` CID `bafyreiffqselfoqvq6svz2n42pdy4mjwxos7btlrfb3bah4bactt345e6q`、C/asm 編集ゼロ、Amu `7f96480c` 下では `aarch64` `E7102 detail 1` のため `x86_64` のみ；純 Kotoba M3 許可・サンドボックス隔離ポリシー/ランタイム層のみであり実サードパーティ C/C++/Rust `.so` バイナリのロードとは明確に区別、`open` 維持・スコア不変)、および **`#1518`** (`358e5d6c45121e5314f6a4c663c1ebde1013f32a`, `2027-01-01T04:21:35Z`, `kotoba` 固定 Amu pin を `7f96480c -> 82ca08ccff611789fca24fcb090d844c1f3ff35d`［`AMU_PINNED_OK files=41`, `amu#2068` Lever 9 + `#2066` 自動解放 + repin 整理］へ更新し、`qwen35-matvec.o`［`fuel=16777216`, `216,584 B`］を `native-reproduction.json` の `reproduced` へ昇格［`155/8 -> 156/7`］して `PROVENANCE_PINNED_FUEL_FOLLOWUP 1 -> 0` を解消［`totalReproducedObjectsVerified=150`, `ring0PrivilegedCount=6`, `otherReproducedObjectsNotYetWired=0`］；`gad@gad` KVM M3 バイト同一 ELF `1,422,344 B`・`exit=85`・`checks=907`・`objects=17`・`exports=133`・変異 `40/40` 捕捉・`99.93%` Kotoba `.text`・`1,508.00 KiB` headroom・no-NIC `exit=87`、x86_64 契約ベクタ `13/13` PASS；`82ca08cc` 下の誠実な残存制限: `cid-v1-admit`/`value_runtime_cas_verify` `E2004`、`value_handle_arena` `E2101`、`sha256` `E2108`、live `.bss` エンジンの `aarch64` `E7102 detail 1`、3 byte-drift tokenizer［`2 MiB` 上限］；スコア不変) を記録。さらに **`#1527`** (`1c3d646b495ef5470ff20f8f04c8ee4ecd33bcd7`, `2027-01-01T11:03:13Z`, `9/9` `merge_group` green, `KOTOBA-1047`/`KOTOBA-1045`, スコア不変): `kotoba` 側 `amu` pin を `82ca08cc -> 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac` に更新（`AMU_PINNED_OK files=41`, `amu#2070` + `#2072`）。Dual-ISA M3 マトリクス（先行 `13/13` サブセットと正直に区別）: **`17/17 M3_MODULES`**・**`15/18 DRIVER_SOURCES`**・**`13/14 live .bss engines`**・**`32/35 linked sources`** が `x86_64` & `aarch64-aiueos-kernel-v1` 両対応 PASS；残存 `x86_64`-only `DRIVER_SOURCES`（3 件）は `o1_pmm_vmm_live`（`E2101 kernel-fence-full`）・`o1_e1000e_driver`（`E2101 kernel-out-u32`）・`o1_kernel_codegen`（`E7101 detail 16`）。ML-DSA-65 locked multi-mod `--artifact object`: **`3/3` dual-ISA PASS**（`mldsa_ntt` `15,177 B`/`10,289 B`、`mldsa_sample` `47,682 B`/`34,602 B`、`mldsa_verify` `88,161 B`/`62,427 B`）。`gad@gad` KVM M3 バイト一致 ELF（`1,422,344 B`, `sha256=30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8`, `exit=85`, `checks=907`, `objects=17`, `exports=133`, `40/40` mutants, `99.93%` Kotoba `.text`, `aiueos_m3_bss_end=0x287000`, `1,508.00 KiB` headroom, no-NIC `exit=87`）、`x86_64` contract vectors `13/13 PASS`（`reproduced=156/7`）。`aiueos#148` & `#406`（`2d0978c2e6fb` 再計測）: `value_handle_arena` `E2101` 解消 → ADR 0373 `E7106 detail 7`、`cid-v1-admit` & `value_runtime_{cas_verify,provider_transport,dispatch,entry}` `E2004` 解消 → `aiueos/sha256.kotoba:192 E2101 kernel-load-u8-64k`（`digest_equal` `E7106 detail 20`; `sha256` `E2108 >8 params`）、`value_runtime_{capability_table,provider_policy,domain}` `E2101`。さらに **`#1530`** (`fc2153c0f68348979d83d1581d20fe79fdadcdf0`, `2027-01-01T22:47:30Z`, `KOTOBA-1045`/`KOTOBA-1047`, `item:1843 (c)` PR 1, 11 files `+135/-70`, スコア不変): 固定 Amu `2d0978c2e6fb` 下で ADR 0373 object bounds を修正（ガード緩和なし、`*.o` 無変更）— `value_handle_arena`（5-param ABI 維持、`kernel-subregion 0..4096`、`E7106 detail 7` 解消、`16,572 B`/`10,922 B`、`LIVE_VHA_OK 12/12`）、`digest_equal`（`E7106 detail 20` 解消、`3,045 B`/`2,084 B`、`LIVE_DE_OK 4/4`）、`sha512`（`E7106 detail 31` 解消、`32,102 B`/`23,826 B`、`LIVE_SHA512_OK 3/3`）、`sha512_stream` + 4 callers（`E7106 detail 1407` 解消、`45,041 B`/`33,648 B`、`LIVE_SHA512_STREAM_OK 4/4`）、変異アンカー `count=1`（`es-rotate`/`es-overflow`/`es-padding`/`es-high-length`/`es-phase`/`ee-scalar`）、`PASS_SOURCE_PIN_AUDIT 1900` paths、`reproduced=156/7`、`contract-vectors 13/13`（`156/156`）。続いて **`#1531`** (`dee09c399a4332c59f460ceb2f7d02b61fab75df`, `2027-01-01T23:26:41Z`, `KOTOBA-1045`/`KOTOBA-1047`, `item:1843 (c)` PR 2, 56 files `+617/-305`, スコア不変): ADR 0384 `sha256_llm` 分割（`aiueos-sha256-llm-request` 12-param を `aiueos/sha256_llm.kotoba` へ移動、`sourceModuleCount 18/20`）と ADR 0373 paired extents/8-param cap — `sha256`（6 paired params、`E2108`/`kernel-load-u8-64k` 解消、`29,083 B`/`23,150 B`、`LIVE_SHA256_OK 4/4`）、`cid-v1-admit` & `aiueos/cid_v1_admit`（バイト同一、`scratch-length` 6th param `<416 -> reason 7`、`sha256:192` 解消、`34,366 B`/`26,908 B`、`LIVE_CID_V1_ADMIT_OK 13/13`）、`value_runtime_cas_verify`（8 paired params、`sha256:192` 解消、`34,247 B`/`26,472 B`、`LIVE_CAS_VERIFY_OK 8/8`、37 `*-entry.kotoba` 更新）。`aiueos#148` dual-ISA は **`4/10` PASS**（`value-handle-plan`, `value_runtime_syscall_plan`, `value_handle_arena`, `value_runtime_cas_verify`）、**`6/10` image-tier only**（`capability_table`/`provider_policy` `kernel-value-runtime-capability-table`、`domain` `kernel-register-value-domain`、`provider_transport`/`dispatch`/`entry` `kernel-value-provider-queue`）。誠実な残存境界: `ed25519_verify` は legacy `ed25519.kotoba`（118 call sites）経由で imported `gf25519:ld` に `E7106 detail 9` 残存。`gad@gad` 検証: `PASS_SOURCE_PIN_AUDIT` `uniquePaths=1934`、`reproduced=156/7`、`image smoke`（`3223832 B` `mods=12`/`mods=3`）、`contract-vectors 13/13`、`sonzai 4/4`、M3 unit `7/7`（2 skipped）、Dual-ISA O1 `3/3`、M3 KVM `exit=85` `checks=907` `1,422,344 B` `bss_end=0x287000` `1,508.00 KiB` headroom `99.93%` Kotoba `.text` `40/40` mutants。さらに **`#1533`** (`d11688b04e27e69b7c60c0c06438c560817187a5`, `2027-01-02T07:04:48Z`, `item:1897`, `os-virtio-e1000e` `in-progress` 維持, スコア不変: 独立純 Kotoba modern virtio-blk `1af4:1042` ドライバ + boot harness、`m3_entry.S`/`m3_kernel.ld` 不変・C/asm 追加ゼロ・固定 Amu `2d0978c2e6fb`、`gad@gad` KVM `VIRTIO_BLK_TEST.ELF` `68,160 B` `sha256=77be9aa5d1a602a96e71062f20adf362d9446feed730ebc870ce1a10fcc809e1` strict W^X `exit 85` `AIUEOS_O1_VIRTIO_BLK_OK cap=64 fnv0/fnv7 checks=17`、負例 `4/4` `exit 87`、変異 `7/7` 捕捉［`6` `rc=87`, `skip-bar-ram-guard` `rc=89 EXC vec=6`］、harness Dual-ISA pass / driver aarch64 `E2101 kernel-out-u32`、pin audit PASS、unit `2/2`、`hardwareDrivers<=15`）、**`#1534`** (`b84ace4c1d5b256dadc45b339d9567c2bd26e2db`, `2027-01-02T07:04:48Z`, `item:1896`, `os-uefi-pe32-boot` `open` 維持, スコア不変: 4 KiB チャンク化 ESP 読み込み + 無変更 `aiueos.lib.sha256-stream` による全ペイロード streaming SHA-256 `espsha` + `model_slots` 負オフセット/パリティガード、C/asm 追加ゼロ、`KOTOBA-1129` 埋込鍵ゼロ、`gad@gad` OVMF 2024.02 KVM `BOOTX64.EFI` `237,568 B` `sha256=d82326c24d0cef673fe2514e809ca2a1dd5abb0e57455f837c8665ee2fdfa6e5` `fuel 134217728` `QEMU_RC=0`、positive PASS、fail-closed 負例 `8/8`［`first`/`magic`/`header`/`176`/`mid 55436`/`tail-start 110592`/`final 110871`/`oversized 114689`］、`E7107`/`E6015` 拒否維持、変異 `12/12` 捕捉、`PASS_SOURCE_PIN_AUDIT`）、および **`#1535`** (`e969b503099878fc17bd31fa392522453333b906`, `2027-01-02T07:14:07Z`, `item:1895`, `KOTOBA-1045`/`1047`, スコア不変: `gf25519` / `ed25519` / `ed25519_verify` + 10 callers への paired extents & 単一 `kernel-subregion` 狭小化で `E7106 detail 9` 解消［ガード緩和なし］、`gad@gad` Dual-ISA ET_REL: `gf25519` `23555/16781 B` live `9/9`、`ed25519_verify` `141473/107695 B` live `18/18`［`ee-scalar` 変異捕捉］、`ed_api_probe` `129223/97647 B` live `23/23`、`kernel-v3` `5/5`［`5,505,304 B`］、`ED_MUTATIONS 11/11 count=1`、pin/lib audit PASS；誠実な残存境界: `ed25519` 単体 `19 exports > XO-MAX-DSYMS 16`［`E7102 detail 0`］、`ed25519_region` image-tier［`E2101 kernel-load-u8-64k`］、`usb-update-test-entry` 既存 `storage_state separate`；`aiueos#406#issuecomment-8301577891` 追記、`#406` open 維持、`14` files `+468/-366`、重複 `#1536` supersede、`52` modules each、`PASS_SOURCE_PIN_AUDIT 1934`、`check-libraries.mjs 1360/28499`、`check-kernel-objects-reproduce.py 156/7` & `check-aiueos-contract-vectors.test.mts 13/13 156/156` green、`ed25519_region` line 32、`6/10` `value_runtime_*` image-tier + `aiueos/sha256_llm.kotoba`、`qwen35` byte-drift［既存 `.o` 保持］、legacy `*.o` ABI 保持［`sha256.o`, `digest-equal.o`, `cid-v1-admit.o`, `value-runtime-cas-verify.o`］）、さらに **`#1538`** (`b9402a5cbd9246418da2df1cabc42c15eb22eb48`, `2027-01-02T07:50:51Z`, `KOTOBA-1129`, PR `16/16` pass / `12` skipped, merge commit `25/65` success / `5` skipped, スコア不変: 本番更新鍵未設定時の fail-closed 更新拒否 `AIUEOS_UPDATE_REFUSED_no_key`、既定オフ `AIUEOS_ALLOW_TEST_UPDATE_KEY=1`［実機/組込/永続ビルドで拒否］、遅延 `reinstall_stage` 確保、検証済み `KERNEL.ELF`/`INITRD.IMG` のみ復元し `BOOTX64.EFI` 非変更のロールバック；`check-libraries 1360/28499`・`PASS_SOURCE_PIN_AUDIT 1943`・`static-ratchets 7/7`・UEFI/rollback/release-image QEMU TCG スモーク通過)、および **`#1539`** (`e12671e9a335ec37ab872a0e1fc585da2e8055b5`, `2027-01-02T08:33:49Z`, `KOTOBA-1047`, PR `19` pass / `11` skipped / `0` failed, `7` files `+49/-49`, スコア不変: `amu` pin `2d0978c2e6fb -> 4ca9a625ac38`［`AMU_PINNED_OK files=41`, `15/41` 更新］、`17/18 DRIVER_SOURCES` dual-ISA PASS［`o1_e1000e_driver.kotoba:51:12 E2101 kernel-out-u32`］、M3 KVM `1,422,344 B` `sha256=942585354a72cd85511db05146952a97fc59d4e452d187553bc9f374b951bbfd` `exit=85` `checks=907` no-NIC `exit=87`、契約ベクタ `13/13`［`150+6`, `1407/1821/932`］、`repro 156/7`、`PASS_SOURCE_PIN_AUDIT 1943+26`、`static-ratchets 7/7`・`perf-contract-kotoba 4/4`・M3 dry-run `mutants=40`)。さらに **`#1542`** (`d87e81aa0c53c6fd9e97fcc3d759a555a94523bb`, `2027-01-02T08:44:36Z`, `KOTOBA-1045`/`KOTOBA-1048`, `os-uefi-pe32-boot` `open` 維持, スコア不変: live ACPI 2.0 RSDP/XSDT・GOP 発見、`ExitBootServices` 有界リトライ［`UINT32* DescriptorVersion` pool-poison mask `0xffffffff` → `dver=1`］、scratch 隔離 232B `aiueos_boot_info`、実 `kernel-jump-to` ハンドオフ on `gad@gad` OVMF 2024.02 KVM［`amu 2d0978c2`, `BOOTX64.EFI` `261,632 B` `sha256=0f162d87...`, `KERNEL.ELF` `110,872 B` `sha256=f26c3536...`, `RIP=0x10104b`, `RAX=0x414955454f534f4b` `AIUEOSOK`, `RDI=0x0dfbfa00`, 負例 `8/8`・compile-time `4/4`・変異 `16/16` 捕捉・pin `1944`・`static-ratchets 7/7`］)、および **`#1548`** (`b815e78f9d63671566be345dd8b8801d4b1cfca1`, `2027-01-02T09:09:52Z`, `KOTOBA-1045`/`KOTOBA-1048`, Slice 3 on `origin/main` `3bc952665`, `os-uefi-pe32-boot` `open` 維持, スコア不変: `4 MiB` ESP ストリーミング上限 + 検証済み `4 MiB INITRD.IMG` 読み込み・streaming SHA-256・`aiueos_boot_info.initramfs_{base,size}` ハンドオフ［`require-initrd=1`, `#1544` `block_io.kotoba` 非重複］on `gad@gad` 固定 `amu 4ca9a625ac38`［`BOOTX64.EFI` `264,704 B` `sha256=e956d82d...`, `INITRD.IMG` `4,194,304 B` `sha256=d6b734cd...`, `initrd=0xd7dc000/4194304` RAM 一致、負例 `13/13`・compile-time `4/4`・Slice 3 変異 `7/7` 捕捉・pin `1945`・`static-ratchets 7/7`］；`~2.1 MiB KERNEL.ELF` セグメントロード、NVMe BlockIO/DevicePath 配線、H1/H2/H3 本番鍵、`main.c` 切替、7735HS P5 実機検証は未完のため `open` 維持）。続けて **`#1540`** (`7556dba0ac6870c2388041c7607ff7be489e7e76`, `2027-01-02T08:44:35Z`, `KOTOBA-1048`, `os-virtio-e1000e` `in-progress` 維持, スコア不変: C-free 純 Kotoba modern `virtio-blk` `1af4:1042` write/flush/RO・flush feature 交渉を第 8 export `o1_virtio_blk_op` 経由で追加、`gad@gad` KVM `rc=85` `checks=38`、ホスト raw disk SHA-256 `61b59f28...9c11` 一致、負例 `6/6` `rc=87`、変異 `15/16` 捕捉［`skip-flush-feature-check` は QEMU 寛容動作のため誠実生存］)、**`#1541`** (`3bc952665510bb9c7c6be9aa30cd060a212039b7`, `2027-01-02T08:44:36Z`, `KOTOBA-1048`, `os-virtio-e1000e` `in-progress` 維持, スコア不変: 純 Kotoba Dual-ISA admission/queue-plan `o1_native_dma`/`o1_nvme_admit`/`o1_ethernet_admit`/`o1_xhci_admit` + TS 検証器、`8/8` Dual-ISA ET_REL・`4/4` kernel-object・C oracle 差分パリティ `715/715`・変異 `8/8`・node `2/2`)、**`#1543`** (`a08408ecc4f1149e6ca0f93fff9f99733c559270`, `2027-01-02T08:49:42Z`, `KOTOBA-1045`/`aiueos#406`, スコア不変: `#1535` 残 3 Dual-ISA 境界解消［`ed25519_region` 16 KiB `kernel-subregion` `164,852 B`/`125,098 B`、`storage_state`+`remote_cmd` browser-context rooting `usb-update-test-entry` 43 mods / `desktop-entry` 52 mods `5,505,304 B` PASS、3-export `ed25519_api` `132,638 B`/`100,331 B`］、`8/8` Dual-ISA ET_REL・`7/7` `kernel-v3`・`LIVE_RING3_SUMMARY pass=63 fail=0`・変異 `6/6`・`ED_MUTATIONS 11/11`；誠実境界: `aiueos.ed25519` 19 exports > 16 & image-tier `storage_state`)、**`#1544`** (`e67d58738fa6f4013fcab507fba467ae0d4dbcad`, `2027-01-02T09:26:57Z`, `KOTOBA-1048`, `os-uefi-pe32-boot` `open` 維持, スコア不変: `#1548` `b815e78f9` 上に重複 4 MiB バッファゼロで統合［冗長 `STREAM4M.BIN` 削除］、第 13 純 Kotoba UEFI モジュール `block_io.kotoba`［`EFI_BLOCK_IO_PROTOCOL` 512e/4Kn/LBA overflow/ReadOnly + bounded `EFI_DEVICE_PATH_PROTOCOL` walk］、`run-bio-dp-checks` `spage+3328..3583`・`live-bio-ok` で `handoff-pre` 制御、`gad@gad` OVMF 2024.02 KVM + QMP 固定 `amu 4ca9a625ac38` `2/2` PASS `28.9 s`・`BOOTX64.EFI 308,224 B` `KOTOBA-1129` 準拠・`bio`/`bio2`/`dp` 一致・負例 `13/13`・compile 拒否 `4/4`・統合変異 `8/8`・pin `1954`)、**`#1545`** (`4df20f7c6d2fd8af98b1f2279160eaa63e92c857`, `2027-01-02T08:57:04Z`, `KOTOBA-1048`, スコア不変: 純 Kotoba Dual-ISA `o1_device_poll_scheduler.kotoba`［8 exports, 0 imports, 0 `.bss`, `device_poll_scheduler.{c,h}` + `smp.c` 純粋論理］、`x86_64 21,632 B`/`aarch64 15,616 B`、`DIFF_PARITY_OK checks=1055 fails=0`［`smp-selftest-magic` 10 進誤記修正］、変異 `8/8`)、**`#1546`** (`b1e77001ab7a31c4a4e77fc182c2a7c38554a853`, `2027-01-02T08:54:07Z`, `KOTOBA-1048`, `os-virtio-e1000e` `in-progress` 維持, スコア不変: 純 Kotoba modern `virtio-net` `1af4:1041` + Dual-ISA ハーネス、`gad@gad` KVM 実 ARP 交換 `rc=85` MAC `52:54:00:12:34:56` GW `52:55:0a:00:02:02` `checks=18`、負例 `7/7` `rc=87`、変異 `8/8`、pin `1947`)、**`#1549`** (`605ded0eab01c277927cd30655596e18a401f06e`, `2027-01-02T10:28:11Z`, `KOTOBA-1045`/`KOTOBA-1048`, `item:1961`, `os-uefi-pe32-boot` `open` 維持, スコア不変: Slice 4 固定 `amu 4ca9a625ac38` 上の 13 モジュール純 Kotoba PE32+ `BOOTX64.EFI` `346,624 B` `sha256=d9d5245c...` が実サイズ `2,203,648 B` 6-PHDR `KERNEL.ELF` `eeafce4c...` + `4 MiB INITRD.IMG` `d6b734cd...` をロードし `RIP=0x10104b`/`RAX=0x414955454f534f4b`/`bssZero=true`/`highBssZero=true` で停止、12 モジュール基準 `303,104 B` `4b9900aa...` で負例 `18/18`・`kneg 15/15`・compile 拒否 `4/4`・変異 `10/10` `M20-M29`、`local-changes.json` pin `1956`、`static-ratchets 7/7`、OVMF 2024.02 `0x400000` `.high_bss` 衝突を `EFI_NOT_FOUND 14` で fail-closed 検出［follow-up: Amu `DYNAMIC_BASE`/高 `ImageBase`］)、**`#1547`** (`a829b4b798a048da0fe1178edd3e54e98dac055d`, `2027-01-02T09:06:19Z`, `Fixes #1456`, lever 変更なし, スコア不変: `kotoba.codebase-compile/resource-revision` で bundled `lib/` の content-addressed `sha256:<64-hex>` ツリーハッシュ導入［40-hex Git-pin 維持・fail-closed `nil`］、`cli_slice_runner.cljk` の `#1456` `known-failures` 2 件削除、`codebase-compile-test 20/20` `76` assertions・`cli-test 168/168` `807` assertions)、および **`#1550`** (`71b3e824ceb15a6c0f4e1cb76111cddf0210a96e`, `2027-01-02T11:48:53Z`, `KOTOBA-1045`/`KOTOBA-1048`, `item:1964`, `os-avb2-ab-kvm` `in-progress`・`os-uefi-pe32-boot` `open` 維持, スコア不変: 第 14 純 Kotoba UEFI モジュール `avb2_ab.kotoba` `499 L` を `BOOTX64.EFI` `422,912 B` `sha256=6b36303d...` に live 接続［`avbtool 1.4.0` `AIUEAB01` `53,248 B`、`model_slots` `BCAB` CRC-32、vbmeta policy/rollback 単調性、`sha256_stream` SHA-256、`A->B` フォールバック・全滅 `-1450`、`KOTOBA-1129` ゼロ鍵監査 PASS］、`gad@gad` OVMF KVM `10/10` live 負例・`8/8` live 変異 `M30-M37`・14-mod QMP ハンドオフ `18/18` neg/`4/4` compile/dual-ISA `aosp_avb2_ab`、`PASS_SOURCE_PIN_AUDIT (1957)`、`static-ratchets 7/7`；残課題: 本番 RSA/PQ trust anchor・永続 NVMe/GPT `misc` 書き戻し・7735HS P5 実機検証)。スコア不変（Kotoba `94.78/60.20`, Amu `95.43/51.20`, AIUEOS `63.94/34.27`, `physicalScorePct=0`, `strictHardwareVerified=false`, `hardwareGateScore=0`, `hardwareDrivers=15<=15`）。
- **`kotoba-lang/aiueos`**: `#553`（Gate K ベースライン）・`#554`（`e8f524469`, KOTOBA-1048/1049 W^X/SMP/TCB/IPC 検証器）・`#555`（`c41e2ebd0`, Gate K K5–K9 参照 `31/0/7`）・`#556`（`c906c6af9`, K4 Green-Cross 経路表厳格化）・`#557`（`540ac5f1a`, AIUEOS 主体 Gate K `2/0/58`）に加え、**`#558`**（`b8fdc461e237c361471f20d36a24d37ad5566bc7`, 2026-12-29, スコア不変）の 5 レシートを記録:
  - 隔離 Awai OS RC147 Cuttlefish（`127.0.0.1:6521`）K4: as-booted `8/0/0`・egress-off-control `8/0/0`（WebView `157.0.8103.78`、`docs/evidence/7735hs-cts-vts-k4-green-cross-rerun-20261229.json`、CID `bafyreidqrxqvus25qiy3vkctddw75znyi72lq5vhxzykrt4gpkxs4gc5p4`、`recordedReplay` `6520` は `1/1/6` 維持）。
  - K5–K9: `5/5` ドメイン `33/0/5`（K7 `7/0/0`、`docs/evidence/7735hs-cts-vts-widened-20261229.json`、CID `bafyreifuiv3glhv2kg3rcbhzipzd5x7j6n7acr3hykerj76ttqftomnnzi`）。
  - AIUEOS 主体 v2（`kotoba` `a6116ec6b`）: CTS/VTS `2/0/58` + 分離カーネル検査 `8/0/0`（`countedAsCtsVts=false`、`docs/evidence/7735hs-cts-vts-aiueos-subject-20261229.json`、CID `bafyreidy5tsfnateal45upqxjq6gro5luknzirwtl4fl67dshem7rdhhgy`）。
  - Composite P5: `23` 子レシート、`31/0/5` サーフェス、`liveCtsVtsVerifiedSurfaceCount=17`（`docs/evidence/7735hs-p5-readiness-20261216.json`、CID `bafyreibkqppzpwn3te5s2nmpe4s6uisgfhsqg6vggcvcihnp5fodv5o3iu`）。
  - Comet Q 読み取り専用事前確認: `status=blocked-unverified-inventory`、`cometQReachable=false`、`admissibleForPhysicalFlash=false`、欠落/未検証 10 項目（`compatibilityVerified`, `imageSha256`, `rollbackPathVerified`, `targetDeviceConfirmed`, `inventory.inventoryId`, `inventory.inventoriedAt`, `inventory.serialSha256`, `observed.serialSha256`, `inventory.imageSha256`, `observed.imageSha256`、`docs/evidence/7735hs-cometq-inventory-20261229.json`、CID `bafyreib4hh6iw7xroph65dzyjtnnvbvysvmsynlwwudcrfz3g3e7oulmz4`）。全レシート `physicalScorePct=0`・`strictHardwareVerified=false`・`hardwareGateScore=0`・`hardwareDrivers<=15`（`JUN-1841` / `KOTOBA-296`）。
  - **`#559`**（`30006f06df763a8bbb65dc4d90c110051e2636fe`, 2026-12-29, スコア不変）:
    - Gate K10 Android 17 CDD 検証器（隔離 Awai OS RC147 `127.0.0.1:6521`）: `9/0/1`（`7/7` APEX、`5/5` features、`4/4` swcodec MIMEs、GLES `196609`、`Seccomp=2` on `system_server`/`com.android.systemui`、StrongBox/Keymaster `not-run`、`docs/evidence/7735hs-cts-vts-k10-cdd-20261229.json`、CID `bafyreiaaxpipbtqhx7ljaf7hgfrwcxqhqooehgae7uenrkizzk6gdq4fym`）。
    - Composite P5: `24` 子レシート、`31/0/5` サーフェス（`docs/evidence/7735hs-p5-readiness-20261216.json`、CID `bafyreiglv5qz3wzi5j7wlveacxi6vsk4op74s5ymkohllmoaowg7hxkpy4`）。
    - Comet Q 10 項目オーナーインベントリ JSON スキーマ／テンプレート: `docs/schemas/7735hs-cometq-owner-inventory.template.json` / `.schema.json`（空テンプレート dry-run は `blocked-unverified-inventory`、`physicalScorePct=0`・`strictHardwareVerified=false`・`hardwareGateScore=0`・`hardwareDrivers<=15`）。
    - `aiueos#144/#148/#320/#406` 2026-12-29 再監査: 4 件すべて `kotoba-lang/kotoba` `main` `a6116ec6b` で未解決継続を確認。（2026-12-31 追記: `kotoba#1501` で `#320` CLOSED、`kotoba#1502` で `#144` CLOSED、`kotoba#1503` は `#406` 進捗で OPEN 維持［7 obj / 100 vec / 148/155 未接続］、`kotoba#1505` で `31 obj / 577 vec / 698 steps / 290 mem / 3 browser drifts / 3 compiler-blocked` に拡張しつつ OPEN 維持、`kotoba#1507` で `52 obj [42 .edn + 10 RFC/algo] / 977 vec / 1,357 steps / 822 mem / 0 drift`（OPEN 維持: `3` blockedByCompiler / `4` notReproducedByteDrift / `2` missingExternalFixture / `3` notStandaloneKernelObjects / `103` without `.edn`）、`kotoba#1509` で `73/155 obj [44 .edn + 29 standalone / 31 symbols] / 1,080 vec / 1,460 steps / 830 mem / missingExternalFixture 2 -> 0`（OPEN 維持: `3` compiler-blocked / `4` byte-drift / `3` non-standalone / `82` unwired）、`kotoba#1510` で `73 -> 127 total .o [126 distinct reproduced: 44 .edn + 82 standalone / 104 symbols + provenance-pinned qwen35-matvec.o at fuel 16777216] / 1,310 vec (+230) / 1,724 steps (+264) / 906 mem (+76)`・`qwen35-matvec-v1.edn` `NOT_REPRODUCED_BYTE_DRIFT 4 -> 3` → `PROVENANCE_PINNED_FUEL_FOLLOWUP`（OPEN 維持: `~29` unwired / `3` byte-drift / `3` compiler-blocked / `3` non-standalone）、`kotoba#1514` Wave 10 最終スイープで **全 `155/155` 再現オブジェクト完全計上・未接続 `0`**（`150` live 実行 [`149` Ring-3 + `qwen35-matvec.o`] + `6` Ring-0 fail-closed、`1,407` vec / `1,821` steps / `932` mem / `12/12` テスト、外部ブロッカー [`3` compiler-blocked / `1` fuel-pin / `3` byte-drift 2 MiB / `3` non-standalone] のため OPEN 維持）、`kotoba#1518` で Amu pin を `7f96480c -> 82ca08cc`（`AMU_PINNED_OK files=41`）へ更新し `qwen35-matvec.o`（`fuel=16777216`, `216,584 B`）を `reproduced` へ昇格（`155/8 -> 156/7`）・`PROVENANCE_PINNED_FUEL_FOLLOWUP 1 -> 0` 解消（`totalReproducedObjectsVerified=150`, `ring0PrivilegedCount=6`, `otherReproducedObjectsNotYetWired=0`, `13/13` テスト PASS; 残存制限 `E2004`/`E2101`/`E2108`/`aarch64 E7102 detail 1`/3 byte-drift `2 MiB` のため OPEN 維持）、`#148` は Amu `7f96480c` 再計測 `2/10` compile / `6/10` E2004 / `2/10` E2101 で OPEN 維持。スコア不変。）
  - **`#560`**（`764d9a7ff499feef40e14d607c2c1d449e7de5d9`, `2026-12-29T11:32:10Z`, スコア不変）:
    - Gate K11 Framework/LineageOS 24 & L9 Meiji パリティ検証器（`KOTOBA-1051`/`KOTOBA-1052`, 隔離 Awai OS RC147 `127.0.0.1:6521`）: **`8 pass / 4 fail / 0 not-run`**（`docs/evidence/7735hs-cts-vts-k11-framework-meiji-20261229.json`、CID `bafyreidlp4a32bvv3uasiyhhzqzoip3itc72mn74kpiv5heizune4xstci`；RC147 に欠落する `network.awai.home` / `network.awai.store` / `network.itonami.app` / Awai FS・WNFS マウントを誠実に不合格検出、`os-awai-apps`・`os-system-server`・`os-cts-vts-full` は `open` 維持）。
    - Composite P5: **`25` 子レシート**、`31/36` オラクルサーフェス（`31/0/5`、`docs/evidence/7735hs-p5-readiness-20261216.json`、CID `bafyreigtyx4xyt4vl4nfqvexus2lk7fvmnpev2ajvaoef44353due3mzom`）、`162/162` テスト・`9/9` レシート検証通過（`physicalScorePct=0`・`strictHardwareVerified=false`・`hardwareGateScore=0`・`hardwareDrivers<=15`・14 `requiresOwner` ノード隔離維持）。
  - **`#561`**（`be55dec4a5465bee051ee66ecc9287648d1e4f67`, `2026-12-29T13:57:47Z`, スコア不変）:
    - Wave 4 10-GHSA トリアージ監査レシート & fail-closed DAG-CBOR 検証器（`docs/evidence/aiueos-ghsa-triage-20261229.json`、SHA-256 `aa2c8d9426f888c3df5028aefa21e371b9c963fd61b0a6ff36a0e818b1fe3603`、`receiptCid` `bafyreidmltgufaqagwhru3f6csr6adt67cerncii3zxyine5dwzrwq3wvm`、`gad` テスト **`165/165`** pass）: `aiueos` 内残存 **`0`** 件、上流修正済み **`1`** 件（`GHSA-ggpq-3qpq-qpjq`, `kotoba#1036`）、`kotoba-lang/kotoba` 上流に未修正残存 **`9`** 件（High 3 件 TLS 1.3、Medium 4 件 DHCP/TCP/DNS/ECDSA、Low 2 件 WM/Virtio）。外部開示ゼロ・アドバイザリ状態変更ゼロの proposal-only（`requiresOwnerDisclosureGate=true`、`physicalScorePct=0`・`strictHardwareVerified=false`・`hardwareGateScore=0`・`hardwareDrivers<=15`）。
  - **`#563`**（`7916546869829a4c18d692363029e3ed6454d2a7`, `2027-01-02T08:16:28Z`, `KOTOBA-1045`/`KOTOBA-1051`, スコア不変）: Rule 38（`AWAI-5046`）に合わせ `WIDENED_DEFAULT_SSH_HOST="gad@gad"`（Gate K4/K5–K9/K10/K11 共通、過去 `sshHost: "gad"` レシート検証維持）、`assertWidenedHostAndSerial` 硬化、`resolveK11RemoteNodeBin(sshHost)` -> `~/.local/bin/node` `v22.23.3 x64`（`127.0.0.1:6520` 非接触）、`169/169` テスト・`sonzai-aiueos-codegen --check`・5 レシート + P5 スイート検証通過。Gate K 件数はレシート非改変で不変（K4 `8/0/0`・K5–K9 `33/0/5`・K11 `8/4/0`・AIUEOS 主体 `2/0/58`、リリース `os-20261027` Draft / `os-20261027-withdrawn` Latest 非接触；Wave 35 コーディネータ補足: Extreme SSD Meiji APK 3 件は `targetSdk 37`・`x86_64/universal`・`apksigner PASS` だが、`gad@gad` 上に `lineage_cf_phone_x86_64-userdebug 1797949180` 欠落かつ `awai-fs` は macOS ARM64 のみ）。
- **`cloud-itonami/app-itonami-torihiki-node`**: 読み取り専用検証（`42e6f020`, PR `#63`, スコア不変）: `5/5` git pins 解決、`test:deploy 6/6`、`osdk` check PASS；`npm test` は `gad` 上の `bb` 欠落 + `nbb_deps.js` によりブロック中。

#### 現行 `gap-toc.mts` Agent 経路（17 ノード）と `requiresOwner` 境界

- **並列実行可能な先頭 2 ノード（`parallelSafe=true`, `blockedBy=[]`）**:
  1. `amu-s4-opt-regalloc-release-cli-qual` `[amu]` (`in-progress`, `cost=14`, `engDelta=+2.53`, `w=5.53`)
  2. `os-uefi-pe32-boot` `[aiueos]` (`open`, `cost=15`, `engDelta=+0.55`, `w=17.8`、`amu-x86-uefi-pe32-application` `#1976/#2053/#2055` 完了でアンブロック)
- **前提待ちの直列 OS レーン（`parallelSafe=false`）**:
  3. `os-cfree-pmm-vmm` (`blockedBy: os-uefi-pe32-boot`, `cost=19`, `engDelta=+1.36`, `w=17.8`)
  4. `os-avb2-ab-kvm` (`blockedBy: os-uefi-pe32-boot`, `cost=30`, `engDelta=+1.07`, `w=28.04`)
  5. `os-smp-sched-syscall` (`blockedBy: os-cfree-pmm-vmm`, `cost=50`, `engDelta=+1.51`, `w=33.11`)
  6. `os-binder-ashmem` (`blockedBy: os-cfree-pmm-vmm, os-smp-sched-syscall`, `cost=43`, `engDelta=+0.96`, `w=44.79`)
  7. `os-selinux-keymint` (`blockedBy: os-binder-ashmem`, `cost=44`, `engDelta=+0.87`, `w=50.57`)
  8. `os-virtio-e1000e` (`blockedBy: os-smp-sched-syscall`, `cost=44`, `engDelta=0`, `w=96.3`)
  9. `os-vfs-proc-sys-dev` (`blockedBy: os-smp-sched-syscall, os-virtio-e1000e`, `cost=32`, `engDelta=+0.59`, `w=96.3`)
  10. `os-init-netstack` (`blockedBy: os-vfs-proc-sys-dev`, `cost=25`, `engDelta=+0.49`, `w=96.3`)
  11. `os-bionic-linker` (`blockedBy: os-smp-sched-syscall`, `cost=53`, `engDelta=+0.45`, `w=117.78`)
  12. `os-zygote-art-apk` (`blockedBy: os-binder-ashmem, os-bionic-linker, os-selinux-keymint`, `cost=64`, `engDelta=+0.5`, `w=128`)
  13. `os-treble-hal` (`blockedBy: os-binder-ashmem, os-selinux-keymint, os-virtio-e1000e`, `cost=74`, `engDelta=+0.49`, `w=151.02`)
  14. `os-system-server` (`blockedBy: os-binder-ashmem, os-init-netstack, os-treble-hal, os-zygote-art-apk`, `cost=87`, `engDelta=+0.55`, `w=152.53`)
  15. `os-webview` (`blockedBy: os-treble-hal, os-zygote-art-apk`, `cost=32`, `engDelta=+0.16`, `w=152.53`; Awai OS RC147 オラクルは WebView `157.0.8103.78`［`aiueos#558` K4 `8/0/0`］、標準 AOSP `17174557` は `149`、AIUEOS ネイティブ WebView は `amu-xg-scalar-and-legacy-provenance` とカーネルレーン待ちで `blocked` 維持)
  16. `os-awai-apps` (`blockedBy: os-selinux-keymint, os-system-server, os-webview, os-zygote-art-apk`, `cost=32`, `engDelta=+0.28`, `w=152.53`)
  17. `os-ext-native-libs` (`blockedBy: os-bionic-linker`, `cost=32`, `engDelta=+0.1`, `w=320`)
- **`requiresOwner: true` 隔離ノード（計 14 件、経路外・非計上）**:
  - `amu-adr0400-port-allowlist` (`class=a`, `owner-hold`)
  - `amu-s2-l1-android-physical` (`class=b`, `hardware-power-and-cabling`)
  - `amu-s2-l1-ios` (`class=b`, `credential-provisioning`)
  - `amu-s2-l1-windows-pe32` (`class=c`, `external-contract-or-submission`)
  - `amu-s6-7735hs-physical-boot-signoff` (`class=b`, `hardware-power-and-cabling`)
  - `amu-s7-external-compiler-slo` (`class=c`, `contact-individual`)
  - `lang-s2-marketplace-publish` (`class=b`, `credential-provisioning`)
  - `lang-s3-kotoba-989-io-registry-envelopes` (`class=b`, `credential-provisioning`)
  - `lang-s4-d6-external-human-study` (`class=c`, `contact-individual`)
  - `lang-s5-external-ecosystem-slo` (`class=c`, `contact-individual`)
  - `os-aarch64-baremetal-boot` (`class=b`, `hardware-power-and-cabling`)
  - `os-o2-7735hs-p5-baremetal-boot` (`class=b`, `hardware-power-and-cabling`)
  - `os-o5-external-fleet-ota-slo` (`class=c`, `contact-individual`)
  - `os-vendor-bsp-7735hs` (`class=b`, `hardware-power-and-cabling`)
- **Owner 依存により隔離（2 件）**: `os-asm-free-entry`, `os-cts-vts-full`
- **得点 0 の未経路ノード（1 件）**: `os-cometq-7735hs-inventory`

### KOTOBA-1045 os-uefi-pe32-boot は amu 待ち（新ノード `amu-x86-uefi-pe32-application`）

- C を使わない BOOTX64.EFI の部品は Kotoba で揃っている: `os/aiueos/kotoba/aiueos/uefi` の console / elf / memory / fs / exit / integrity と `loader-probe.kotoba`。ESP から KERNEL.ELF を読み、配置し、ExitBootServices を呼び、`kernel-jump-to` でカーネルへ飛ぶ。
- ただし、これをビルドできるのは amu の nbb 経路だけ（ADR 0347）。ネイティブ seed（amu `9d1d20f7`）で 2026-12-19 に確かめた結果:
  - `--target x86_64-aiueos-uefi-v1` は E1（そのターゲットがない）。
  - kernel-v1 の成果物は `object|image|shared|pvh-entry|dll` で、PE32+ を書けるのは `x86_64-windows --artifact dll`（Windows コンソールの DLL）だけ。
- ルールどおりこのノードを止め、amu の必要を新しいノード `amu-x86-uefi-pe32-application` として記録した。ネイティブ seed に UEFI アプリケーション（サブシステム 10、Microsoft x64 の 2 引数 `efi-main`、UEFI 組み込み関数、複数モジュール）を移す。`os-uefi-pe32-boot` はこれを前提にする。
- 設計判断 `kotoba-1045-os-uefi-loader-route` で選んだ（同点なし）:
  - amu を先に: 122。
  - オブジェクト経路とアセンブリのサンク: 114。
  - nbb 経路のビルドを数える: 70。Node が前提になるので数えない点になる。
  - 保留: 110。
- カーネルレーンの残りのノードは、推移的にすべて `os-uefi-pe32-boot` を待つ。AIUEOS の点数と agent 上限（63.94 / 34.27、73.87 / 38.47）は変わらない。

### KOTOBA-1045 os-aarch64-smp-kernel 完了（`kotoba#1441` `7bc6e262`、`kotoba#1442` `7c045923`）

- `KERNEL_A64_O1.ELF`（sha256 `e18ab2d8…`、`.text` の 94.63% が Kotoba）は、Amu の `aarch64-aiueos-kernel-v1` オブジェクトをリンクした AArch64 EL1 カーネル。中身は次のとおり。
  - O1 の 3 モジュールと M3 の O1 ステージ（x86_64 と同じソース）。
  - `native/o1_a64_smp_kernel.kotoba`: ADR 0416 のシステムレジスタで MMU を W^X 付きで有効にし、SMP のアトミックと CAS ロックを使い、PL011 に MMIO で書く。
  - 生成したハーネス。
  - 75 行のエントリ。
- 4 コアで起動し、自分で `AIUEOS_A64_EXIT code=85` を出してから PSCI `SYSTEM_OFF` で電源を切る（セミホスティングは HVF で動かないため置き換えた）。
- 計測。次の 3 か所でシリアル出力が同一（`6e082d00…`）: exit 85、`checks=51`、`counter = plain = 80000`。変異体 4/4 を HVF と TCG の両方で捕捉した。
  - jacob-lan（Apple M4、Lab LAN Mac mini）の QEMU HVF。4 vCPU が実コアで動く。数えるのはこの実行。
  - gad の QEMU TCG。
  - ローカルの QEMU TCG。
  - TCG は foundation のみ。
- どの実行を strict に数えるかは設計判断 `kotoba-1045-os-a64-evidence-class` のスコアで決めた（同点なし）。
  - HVF の実行で数え、ベアメタル分を分離: 122。
  - TCG で数える: 70。TCG を strict に入れると数えない点になるため。
  - 保留: 110。
  - HVF は x86 の gad KVM と同じ証拠クラス（コーディネーター判断、2026-12-19）。
- ベアメタルの AArch64 起動は新しいノード `os-aarch64-baremetal-boot`（4 bp）に分けた。オーナーゲート区分 b（`hardware-power-and-cabling`、KOTOBA-296）で、agent 経路に載らず、数えない。
  - 分け方 7 bp を 3 / 4 にした理由: strict bp は整数なので、半分ずつを数える側に不利な向きに丸めた。設計判断 `kotoba-1045-os-a64-physical-share` で 126、ほかの案は 96 と 117。
- x86 の前例を確認した: `l0-amu-x86-64-kernel-codegen` の残り項目は xg-scalar E7102 と F1=F2=F3 だけで、物理起動を挙げていない。そのため同じ分割はしない。
- コンパチ面の変更:
  - `l0-amu-smp-mmio-sysreg` は strict 14 から 25 bp にし、`gap-kind` を `:closed` にした。
  - `l0-amu-aarch64-kernel-codegen` は strict 23 から 26 bp にした。
  - strict の合計は `89 -> 103 / 1000 bp`。
- kernelMemoryIsolation は `83.38 -> 88.23`（残り 48 bp のうち 14 bp × 余地 16.62）。ロードマップ `os-o1-cfree-kernel-smp-abi` のこの次元の差分は 100 を超えないよう `14 -> 11.77` にした。
- AIUEOS Eng `63.26 -> 63.94`、Full `33.98 -> 34.27`。agent 上限は `74.06 / 38.55 -> 73.87 / 38.47`（ベアメタル分が経路から外れたため）。次のノードは `os-uefi-pe32-boot`。

### KOTOBA-1045 os-x86-kernel-codegen 完了（`kotoba#1440` `1e229ac2`）

- `native/o1_kernel_codegen.kotoba` を `KERNEL_M3_7735HS.ELF` に入れた。amu ADR 0421 / 0424 で使えるようになった次のものを使う。
  - `:string` のリテラルを private 関数に渡し、`string-length` で長さを測る。
  - `:f64` の演算と、明示的な `:f64` の export `o1_tsc_ns`。
- ハーネスのカーネルコード生成ステージ（bit 10、マスク `2047`）は `o1_tsc_ns` を `:f64` の `extern-*` として呼ぶ（引数は xmm0 / xmm1、戻り値は xmm0）。`m3_entry.S` は変えていない（210 行）。
  - これは同点 `kotoba-1045-os-kernel-f64-call-site`（122 対 122、保留 110）に対するオーナーの回答 B（amu を待つ、item 1172、2026-12-19）の結果で、ノードの `stateRef` に記録した。
- amu は `9d1d20f7` 以降が必要。`c8da87e3` はハーネスのオブジェクトを E7102 で拒否する。
- 計測（gad KVM とローカル QEMU TCG）:
  - どちらも exit 85、`checks=163`。変異体は `11/11` を捕捉し、NIC なしの対照は exit 87。
  - 負の対照 2 件はどちらも exit 87: 識別文字列を変えた場合と、`o1_tsc_ns` の引数を入れ替えた場合（`kcg.f64x.order` だけが失敗）。
- コンパチ面 `l0-amu-x86-64-kernel-codegen` を strict 21 から 25 bp にし、`gap-kind` を `:closed` にした。制約 `amu-xg-scalar-and-legacy-provenance` はこの面を塞がなくなった（WebView と Awai アプリは引き続き塞ぐ）。strict の合計は `85 -> 89 / 1000 bp`。
- kernelMemoryIsolation は `82 -> 83.38`（この次元の残り 52 bp のうち 4 bp × 余地 18）。AIUEOS Eng `63.07 -> 63.26`、Full `33.90 -> 33.98`。agent 上限（74.06 / 38.55）は変わらない。次のノード `os-aarch64-smp-kernel` は前提がなくなった。

### KOTOBA-1045 lang-s1 完了（KOTOBA-987、kotoba-lang#1006 `4e89b65b`）

- `native/native.json` の amu を `3f4ab7b1`（amu#1969、ADR 0420）に更新した。以前の 27 プローブは変わらず、マップキーの 4 件の拒否は通るようになった（`docs/evidence/kotoba-1045-amu-3f4ab7b1-pin-20261218/receipt.json`）。
- `kotoba.lang.stdlib-set` に kotoba.set の関係演算を加えた。`[:set [:map :keyword V]]`（V は `:i64` `:bool` `:keyword` `:string` `:symbol`）に対して `select-rel` / `project` / `rename-keys` / `rename` / `index` / `join` を書いた。selfhost はテンプレートモジュールを拒否する（E6023）ので、値の型ごとに具体的なコピーを置く。新しいスイート `stdlib_set_rel_test` は失敗 0 件、ミュータント 6 件をすべて検出した（`docs/evidence/kotoba-1045-k987-relations-20261218/receipt.json`）。
- `[:fn [[:any] :bool]]` 引数のジェネリックをライブラリが export すると、取り込む側の無関係な呼び出しが止まる（amu `3f4ab7b1`）。`select*` は private にして具体的な export から呼ぶ。この欠陥は新しい amu ノード `amu-exported-any-fn-param-generic-miscompile`（open、オーナーゲートなし、lang-s1 の前提ではない）として記録し、amu は変更していない。
- 設計判断 2 件をスコアで決めた。`kotoba-1045-kotoba-set-relation-value-types`: キーワードキー × 5 つの値の型（124 対 114 / 110 / 83）。`kotoba-1045-kotoba-set-select-export`: private ジェネリック＋具体 export（126 対 110 / 100）。以前の判断は、lang-s1 を open に戻しその差分を開始値から引いた「判断時の」グラフで採点し続ける（`LANG_S1_AS_DECIDED`）。
- Q9 kotoba.set は `:unblocked-components` に移った（`:unblocked-native-written`）。有界の型付き集合は設計どおり（intentional）。リポジトリごとのゲートとソークはまだ主張しない。
- lang-s1 を完了とし、差分（stdlibCoreLibraries +6、specFormalSemantics +9、typeEffectCapability +4）を Kotoba のスコアに入れた。Kotoba Eng `91.24 -> 94.78`（`#2 -> #1`）、Full `58.40 -> 60.20`。現在値が agent 上限に達した。

### KOTOBA-1045 lang-s1: amu 4ebbe9a7 への更新と新しい amu ノード（KOTOBA-987、スコアは変わらない）

- `native/native.json` の amu を `4ebbe9a7`（amu#1968、ADR 0419）に更新した。ネイティブスイート `35/35` が通り、以前の 27 プローブの結果は変わらない（`docs/evidence/kotoba-1045-amu-4ebbe9a7-pin-20261218/receipt.json`）。
- ADR 0419 で、マップの集合を `nth` で走査でき、`[:fn [[:any] :bool]]` の述語も受け付けられるようになった。これで `select` と `project` は書ける。
- 一方で `typed-map-keys` が使えるのは `[:map :keyword :string]` と `[:map :i64 V]` だけで、`[:map :keyword :i64]` と `[:map :keyword :keyword]` は E2105、`(keys m)` は E2104 になる。マップをキーにするマップも E2105。このため自然結合（i64 値の関係）、`rename`、`rename-keys`、キーマップ付きの `join`、`index` はまだ書けない（`docs/evidence/kotoba-1045-k987-map-keys-20261218/receipt.json`）。
- `select` と `project` だけを書くのは Q9 が禁じる部分移行になるため、Q9 kotoba.set は `:blocked` のまま。新しい amu ノード `amu-map-key-enumeration-and-map-keys` を lang-s1 の前提に加えた。lang-s1 は open のまま。agent 上限（Kotoba Eng 94.78 / Full 60.20）は変わらない。
### KOTOBA-1045 os-x86-kernel-codegen は amu で止まる（スコアは変わらない）

- カーネルレーンの先頭ノード `os-x86-kernel-codegen` の残り条件は、制約 `amu-xg-scalar-and-legacy-provenance` の 2 点だった。ホスト間の F1=F2=F3 は amu-s1 と amu `490f4e19e` で閉じている。
- もう 1 点の xg-scalar E7102 を amu `4ebbe9a7`（root `c53235bd`）で測った（`docs/evidence/kotoba-1045-x86-kernel-object-string-f64-20261218/receipt.json`）。カーネルオブジェクト経路は `:string` の戻り値・引数と `:f64` 型の export を E7102 で拒否する。`:f64` / `:f32` の private ヘルパーは通る。
- 残りは amu の作業なので、新しい amu ノード `amu-x86-kernel-object-string-f64-export`（オーナーゲートなし）を `os-x86-kernel-codegen` の前提にし、ノードを `blocked` にした。カーネルレーンは直列なので、後続の 17 ノードもこのノードを待つ。
- agent 上限（AIUEOS Eng 74.06 / Full 38.55）と開始値（63.07 / 33.90）は変わらない。

### KOTOBA-1045 lang-s3（KOTOBA-989、agent 経路から外れる）

- 公開レジストリの発行者鍵は KeyCustody（west-manifest `owner-gates-policy.mts` の `REGISTERED_RELEASE_KEYS`）に登録された鍵でなければ `evaluateKeystoreSignedRelease` が拒否する。登録済みは Awai のリリース鍵 1 本（Secure Enclave P-256）と Awai Store の RSA 鍵 3 本だけで、どれもオーナーの承認で登録された。新しい鍵を登録するルールは GATE_INVENTORY になく、`SIGNING_SCHEMES` に Ed25519 もない。
- 設計判断 `kotoba-1045-lang-s3-publisher-keys` をスコアで決めた: 現時点では保留（110）。登録した発行者鍵（102、`credential-provisioning` のゲート b）、登録済み鍵 1 本（52、複数発行者にならないので計上しない）、keystore 外の鍵（47）を上回った。`requiresOwner` はスコアではなく GATE_INVENTORY の `credential-provisioning`（owner-one-step）から決まる。
- lang-s3 は `blocked` になり、owner ゲート付きで agent 経路から外れた。agent 上限は Kotoba Eng `97.01 -> 94.78`、Full `61.33 -> 60.20`。現在値（91.24 / 58.40）は変わらない。オーナーの 1 ステップは、21mbp で準備した非エクスポートの発行者鍵を作成して KeyCustody に登録することの承認。

### KOTOBA-1045 amu ADR 0421 で反映した `main` マージ証拠（`amu#1970` `c8da87e3`、スコアは変わらない）

- `amu-x86-kernel-object-string-f64-export` を完了とした。`os-x86-kernel-codegen` の amu 側の前提は完了し、状態は `open` になった。
  - kernel object 経路で、private 関数が `:string` を受け取り返せる。文字列リテラルは `.text` 内の `[長さ u64][バイト列]` で、`string-length` はインラインで計算する。
  - 引数 5 個までの明示的な export が System V（`xmm0..`）で `:f64` を受け取り返せる。検証したのは elf64-rel だけ。
  - `:string` の export、`string-length` 以外の文字列操作、`shared` / `pe32` での `:f64` export は拒否のまま。容量は変えていない。
  - gad の C ハーネスで実行した: `klen` 403 / 1203、`dbl(1.25)` 2.5、`mixed(10, 1.5, 4, 2.0)` 9.0。カーネル上での実行ではない。
- 設計判断 4 件をスコアで決めた:
  - 文字列の保持: 長さ前置の 1 ワード 125。2 ワード 118、カーネル arena 113 を上回った。
  - `:f64` export の ABI: System V の xmm ラッパー 126。汎用レジスタのビット列 117 を上回った。
  - `:f64` export の範囲: 明示的な export のみ 126。暗黙の export も 117 を上回った。
  - 文字列操作: `string-length` のみ 126。`string=?` も 125 を上回った。
  - どれも同点はない。保留にすると 110。

### KOTOBA-1045 amu-s4 レバー 4 は保留、次は `amu-x86-uefi-pe32-application`（スコアは変わらない）

- 設計判断 `kotoba-1045-amu-s4-fourth-lever` をスコアで決めた: vector cache のレジスタ化 111。保留 110、48 temp 超のインライン化 108、純粋な `and` / `or` の畳み込み 107、SIMD 103 を上回った。
- 作って測った（amu ブランチ `kotoba-1045-s4-lever4`、マージしていない）。gad の Embench、41 回 × 2、負荷 0.5〜1.2:
  - ポインタのレジスタ化とハンドルの重み調整: 1.7567 → 1.7659、1.7592 → 1.7645。matmult-int 1.705 → 1.410、huff-freq 2.662 → 2.456 だが、picojpeg-dct 2.330 → 2.825。
  - picojpeg-dct は命令数が 3.4 % 減ったのに、フロントエンドが出せなかったディスパッチ枠が 870 万から 3974 万に増えた。コード配置の影響と読む。
  - ポインタのレジスタ化だけ: 1.7603、1.7608。改善しない。
  - 19 本とも結果は一致した。
- 設計判断 `kotoba-1045-amu-s4-lever4-adopt`: 保留 106。そのままマージ 91、ポインタだけマージ 97 を上回った。amu `main` は変えていない。
- ループ入口を 16 バイトに揃える試作は、41 回 1 本で 1.7566 → 1.7509（途中で負荷が 7 に上がった）。次の s4 レバー候補として残す。
- 設計判断 `kotoba-1045-amu-uefi-vs-s4-order`: `amu-x86-uefi-pe32-application` を先にする 122。s4 の次のレバーを先にする 112、保留 110 を上回った。route は UEFI ノードに自前の点がないので amu-s4 を 1 位にするが、このノードはカーネルの経路全体（`os-uefi-pe32-boot` 以降）を止めている。

### KOTOBA-1045 amu-s4 レバー 3: x86_64 のループ回転（`amu#1975` `319956a8`、ノードは進行中のまま）

- ループの戻り辺が、ループ先頭の判定（`cmp` と `jcc`）をその場でもう一度出すようにした。1 回の反復で通る分岐が、先頭への `jmp` と判定の `jcc` の 2 つから 1 つになる。
- 出し直したバイト列が先頭のものと一致しないとき（fixup も含めて）は取り消し、元の `jmp` を出す。
- gad の Embench（clang -O2 比、順番を回す計測、1 分平均の負荷 7〜13）:
  - 15 回: 1.7543 → 1.7248。41 回: 1.7488 → 1.7231、1.7651 → 1.7340。
  - picojpeg-dct は約 20 % 減、sglib-hash は約 8 % 減。aha-mont64、shellsort、sha256-mix、huff-freq はどの回も 1〜3 % 増えた。
  - 共有ホストでの計測で、公式の Embench スコアではない。
- 設計判断: いまはループ回転だけ 122。ベクタキャッシュのレジスタ化を先に 111、両方を一度に 110、保留 110。ベクタキャッシュのレジスタ化は後のレバーとして残す。
- 安全基準: 固定点への repin、Mac の安全検査 6 件、F1=F2=F3（Mac root 2702fb54、gad 35ea1466）、容量の変更なし。

### KOTOBA-1045 amu ADR 0425: 総称関数と具体的な関数を一緒に export するライブラリ（`amu#1974` `9ec84d66`、スコアは変わらない）

- オーナーが item 1172 で「先に不具合を直す」（b）を選んだので、`amu-exported-any-fn-param-generic-miscompile` を直して完了とした。
- 原因は 2 つあった。
  - 取り込む側の末尾に付くスタブの順番。総称関数のスタブが具体的な関数のスタブの後ろにあると、具体的な関数のスタブが 1 つずれた FN に貼られ、呼び出しが戻らなかった。総称関数のスタブを先に出すようにした。
  - 呼ばれない総称関数の試し検査（ADR 0417）は、巻き戻しの後も書いた語を残していた。次のモジュールの読み込みがそれを拾い、パラメータのベクタが可変長と読まれて E2105 になった。試し検査が書いた範囲を 0 に戻すようにした。
- 記録の `sel-exported` は 2 を出力する（以前は 10 秒たっても終わらなかった）。export の順番を変えた 5 つの例はどれも 42 を出力する。
- 片方の修正だけを外した変異体 2 つはどちらもテストで検出された（終わらない、E2105）。
- 設計判断 2 件をスコアで決めた。保留は選択肢に入れていない（オーナーが修正を選んだため。入れると 110）。
  - 直すか拒否するか: コンパイラで直す 106。コンパイル時に拒否する 100 を上回った。
  - 残った語をどこで消すか: 試し検査が自分の範囲を 0 に戻す 106。読み込み側で全フィールドを消す 103 を上回った。
- 安全基準: 固定点への repin、Mac の安全検査 6 件、F1=F2=F3（Mac root 4f16ac2a、gad cfb46485）、容量の変更なし。

### KOTOBA-1045 amu ADR 0424: カーネルオブジェクトから :f64 の extern を呼ぶ（`amu#1973` `9d1d20f7`、スコアは変わらない）

- オーナーが item 1172 の同点 2 件に答えた（2026-12-19）。`ownerTies` に、質問したときの合計点と一緒に記録した。
  - `kotoba-1045-os-kernel-f64-call-site`: m3_entry.S から呼ぶ 122 と amu の対応を待つ 122 が同点。オーナーは B（amu を待つ）を選んだ。保留は 110。
  - `kotoba-1045-amu-s4-vs-miscompile-order-rescored`: amu-s4 を続ける 110 と保留 110 が同点。miscompile を先に直す案は 105。オーナーは b（先に不具合を直す）を選んだ。
- 新しい amu ノード `amu-x86-kernel-f64-extern-call` を `os-x86-kernel-codegen` の前提に加え、完了とした。
  - elf64-rel のカーネルオブジェクトで、`extern-*` 宣言が `:f64` を受け取り返せる。
  - `:f64` の引数は次の xmm レジスタ、それ以外の引数は整数としての位置の System V レジスタに入り、`:f64` の戻り値は xmm0 から受け取る。
  - `:f64` のない extern はバイト単位で変わらない。
  - 拒否のまま（E7102）: `:f64` と並ぶ整数引数が 7 個以上の extern、`:f32` の extern、`shared` / `pe32` / aarch64 での `:f64` の extern。
  - gad で C の呼び出し先とリンクして実行した: `o1_tsc_ns()` 2000.0、`fmix` 22337、8 引数の `h6` 747.5。カーネル上での実行ではない。
- 設計判断 3 件をスコアで決めた:
  - ABI: System V の xmm 126。汎用レジスタのビット列 117 を上回った。
  - 整数引数があふれる場合: 7 個以上は拒否 126。スタックに積む 122 を上回った。
  - 範囲: elf64-rel の `:f64` だけ 126。全モード 117 を上回った。
  - どれも同点はない。保留にすると 110。
- 安全基準: 固定点への repin、Mac の安全検査 6 件、F1=F2=F3（Mac root ff9fab1b、gad 5fae416a）、容量の変更なし。

### KOTOBA-1045 amu-s4 レバー 2 のマージ（`amu#1972` `d2048c13`、ノードは開いたまま）

- ADR 0423 が `main` に入った。両方の腕が `recur` の `if` の条件が、純粋な比較の `and` / `or`（ローカル・リテラル・定数の整数比較、またはその `not`）なら、ビット演算 1 回にまとめて分岐を 1 回にする。それ以外の `and` / `or` は変えていない。
- gad で変わったバイナリは huff-freq だけで、残り 18 本はバイト単位で同じ。huff-freq のサイクルは 58.4M から 49.7M、分岐予測ミスは半分。
- 実行順を毎ラウンド入れ替える計測（15 ラウンド、共有ホスト）での geomean: ADR 0422 前 1.7889、レバー 1 後 1.7650、レバー 2 後 1.7488。レバー 1 の 1.819 → 1.789 は実行順を固定した計測の値で、同じ組み合わせが入れ替え計測では 1.7889 → 1.7650 になった。公式スコアではない。
- 設計判断 `kotoba-1045-amu-s4-second-lever` をスコアで決めた: recur 選択の畳み込み 122。vector cache のレジスタ化 111、保留 110、48 temp 超のインライン化 108、純粋な `and` / `or` をすべて畳み込む 107（計測で nsichneu-net が 1.077 倍に悪化）、SIMD 103 を上回った。
- 安全基準: 固定点への repin、Mac の安全検査 6 件、F1=F2=F3（Mac root 67b19688、gad fadafd2f）、表の余裕 TOK 138025 / NODE 129213 / FN 1337、容量の変更なし。

### KOTOBA-1045 amu-s4 レバー 1 のマージ（`amu#1971` `eac9068b`、ノードは開いたまま）

- ADR 0422（起動時のスタック 1 回タッチ）が `main` に入った。gad の geomean は 1.819 から 1.789。安全基準: 固定点への repin、Mac の安全検査 6 件、F1=F2=F3（Mac root d608f330、gad 0af3171a）、表の余裕 TOK 138553 / NODE 129625 / FN 1344、容量の変更なし。
- 設計判断 `kotoba-1045-amu-s4-vs-miscompile-order` をスコアで決めた: amu-s4 を先に続ける 113。miscompile を先に直す 105、保留 110 を上回った。route は amu-s4 だけを順位付けし、miscompile ノードには点も依存先もない。既知の利用者（kotoba.set）は具体的な export を使うので、amu-s4 の間に影響を受けるプログラムはない。
  - 差は小さい。amu-s4 を先にする案のリスクが 0.25 以上なら保留と 110 で並び、オーナーに戻る。

### KOTOBA-1045 amu-s4 の最初のレバー（amu ADR 0422、ノードは開いたまま）

- 設計判断 `kotoba-1045-amu-s4-first-lever` をスコアで決めた: 起動時のスタック 1 回タッチ 119。48 temp 超のインライン化 108、SIMD 103、死んだベクタのインプレース更新 100 を上回った。保留にすると 110。
- gad x86_64、19 ワークロードを `clang -O2` と交互に計測した。geomean（amu / clang の時間比）は 1.819 から 1.789（−1.7 %）。空のプログラムのページフォールトは 246 から 8。共有ホスト 1 台での計測で、公式スコアではない。

### KOTOBA-1045 amu ADR 0420 で反映した `main` マージ証拠（`amu#1969` `3f4ab7b1`、スコアは変わらない）

- `amu-map-key-enumeration-and-map-keys` を完了とした。lang-s1 の amu 側の前提はすべて完了し、lang-s1 自体は Kotoba 側で閉じる。
  - `typed-map-keys` と `(keys m)` が、値の型が `:string` / `:i64` / `:bool` / `:keyword` / `:symbol` の `[:map :keyword V]` で、参照実装の表示順のキーを返す。
  - コレクションのキーは 1 段まで、要素数のあとワード単位で比べる。`clojure.set/index` の形 `[:map [:map :keyword :string] [:set [:map :keyword :string]]]` が検査と実行を通る。
  - コレクションのキーの列挙は参照実装に順序がないので、E2105 / E2104 のまま。容量は変えていない。
- 設計判断 3 件をスコアで決めた:
  - キーの順序: 表示順のライブラリ関数 126。総称 1 本 120、seed のハッシュ順 114 を上回った。
  - コレクションのキー: 1 段のワード比較 126。再帰比較 120 を上回った。
  - コレクションのキーの列挙: 拒否 127。seed の順序 118 を上回った。
  - どれも同点はない。保留にすると 110。

### KOTOBA-1045 amu ADR 0419 で反映した `main` マージ証拠（`amu#1968` `4ebbe9a7`、スコアは変わらない）

- `amu-nested-collection-element-types` を完了とした。lang-s1 の最後の前提で、lang-s1 自体は Kotoba 側で閉じる。
  - `[:set [:vector :i64]]`、`[:set [:list K]]`、`[:set [:map K K]]`（K は i64 / bool / keyword / string / symbol、1 段まで、要素数のあとワード単位で比べる）、`[:vector T]`（`[:list T]` と同じ型）、`[:fn [[:any] :bool]]`（総称関数として呼び出しごとに特殊化）が検査と実行を通る。
  - 2 段以上の入れ子と、コレクションを要素にする集合への順序を見るヘッドは E2105 のまま。
  - owner-gates rule 32 で 2 つの容量を上げた: コアの TOK `655360 -> 786432`、静的の NODE `786432 -> 851968`。heap の大きさは変わらない。
- `kotoba-1045-lang-s2-s3-roadmap-dependency` は、決めた時点の状態（このノードが open）で採点し続ける（106 対 102）。

### KOTOBA-1045 amu-s2-aarch64-smp-mmio と ADR 0418 で反映した `main` マージ証拠（`amu#1967` `50830488`、`amu#1966` `f948a99e`）

- **Amu**（Eng `94.96 -> 95.43`、Full `51.00 -> 51.20`）: Amu がコンパイルした aarch64 カーネルオブジェクトが、QEMU virt の 4 コア（EL1）で次を実行した。
  - PL011 UART へ `kernel-store-u32` と `kernel-dsb-sy` で書き込む（Kotoba の MMIO）。
  - ADR 0416 の閉じたリストにあるシステムレジスタを読み書きする（`MPIDR_EL1`、`TPIDR_EL1`、`CNTVCT_EL0`）。
  - Mac の HVF と TCG、gad の TCG で合格した。フィクスチャのオブジェクトは Mac と gad のコンパイラで一致した。
  - `isaTargetCoverage` は amu-s2 ステップ（12）の 5 分の 1 にあたる `+2.4`（`88.4 -> 90.8`）。ステップの残りは `7.2` で、オーナー判断待ちの 3 ノード（Windows、iOS、Android 実機）に 3 等分した。
  - レシートは amu の `docs/qualification/kotoba1045-s2-aarch64-smp-mmio-20261218.json`。
- **Amu**（スコアは変わらない）: `amu-x86-system-insns` を完了とした。
  - `amu#1962`（`85fce332`）が ADR 0415 の第 1 段（カーネルオブジェクト内の lidt、lgdt、CR3、CR0）を入れた。
  - `amu#1966`（`f948a99e`）が ADR 0418 の閉じた PVH エントリー（第 2 段）を入れ、gad の QEMU（KVM と TCG）で W^X の 4 KiB ページ表のまま起動した。
  - 例外スタブと COM1 / debug-exit のポートは `m3_entry.S` に残る。ポートは ADR 0400 のオーナー判断待ち。
- **Amu**（スコアは変わらない）: `amu-nested-collection-element-types`（kotoba-lang#998）の 3 件の設計判断をスコアで決めた。ノードは amu ADR 0419 の PR がマージされるまで open のまま。
  - `kotoba-1045-amu-nested-vector-spelling`: `[:vector T]`（T が `:i64` / `:f64` 以外）は `[:list T]` と同じ型とする（126 対 121 対 110）。
  - `kotoba-1045-amu-any-fn-param`: `[:fn [[:any] :bool]]` の引数を持つ関数は総称関数とし、呼び出しごとに特殊化する（126 対 119 対 110）。
  - `kotoba-1045-amu-collection-set-items`: コレクションを集合の要素にするのは 1 段までとし、要素数のあとワード単位で比べる（125 対 120 対 111 対 110）。
- **Amu s4**（スコアは変わらない）: gad で clang -O2 と比べた 19 カーネルの幾何平均は、まだ `1.20x` 以下に届いていない。2 つの変更を測ったが、どちらも採用していない。
  - ループの戻りの fuel 判定を 1 回の分岐にまとめた: 幾何平均 `1.674x -> 1.696x`、サイクル数は変わらなかった。
  - 生存区間が重ならないローカル変数でレジスタを共有した: `1.762x -> 1.772x`、サイクル数の差は約 1% 以内。
  - amu はカーネルごとに clang -O2 の 1.3〜15 倍の命令を実行しており、IPC は約 6〜8 で、時間は命令数に比例している。差を詰めるには、SIMD ベクトル化、古いベクタが不要と証明できるときのその場更新、48 一時領域の上限を超えるインライン化など、別の種類の最適化が要る。

### KOTOBA-1045 lang-s2（KOTOBA-988、`kotoba#1439` `34c9a89c`）

- **Kotoba**（Eng `90.42 -> 91.24`、Full `57.97 -> 58.40`）: LSP 0.2.3 の型ホバー（宣言型、let / loop 束縛と呼び出し位置の推論、ADR 0417 の `:any` 結果の確定）と、pin した amu `6c39b767` から生成するホスト診断カタログ（161 コード、166 ヘッド、`--check` で完全性を検査）。`diagnosticsToolingLsp 89 -> 94.33`（lang-s2 の 3 分の 2）。
- 残る 3 分の 1 は Marketplace 公開で、発行者トークンが要るため `credential-provisioning` の owner ゲートのまま。agent 経路には載らず、計上しない。roadmap の lang-s2 は `scoreDelta 2.67` だけが残る。
- 2 件の設計判断をスコアで決めた: `kotoba-1045-lsp-type-hover-source`（LSP 側推論、117 対 114 対 110）、`kotoba-1045-lsp-host-catalog-source`（pin した amu から生成、117 対 111 対 106）。
- この時点で agent 上限（Kotoba Eng 97.01 / Full 61.33）と経路の順序は変わらず、lang-s2 が経路から外れた。

### KOTOBA-1045 lang-s1 の Kotoba 側（KOTOBA-987、スコアは変わらない）

- `kotoba.lang.stdlib-set` は総称関数 `union` / `difference` / `intersection` / `subset?` / `superset?` を export する（ライブラリは総称関数を export できる、amu#1959）。テストは 4 要素型 x 1,024 組で総称版も検査し、`fn-ref` で値として渡す 3 件を加えた。
- pin した amu `6c39b767` では、入れ子のコレクション要素型（`[:set [:map :keyword :i64]]` など）と `[:fn [[:any] :bool]]` がすべて E2105 になる（`docs/evidence/kotoba-1045-k987-nested-element-types-20261218/receipt.json`）。そのため clojure.set の関係演算の半分は書けず、Q9 kotoba.set は `:blocked` のまま。新しい amu ノード `amu-nested-collection-element-types` を lang-s1 の前提に加えた。lang-s1 は open のまま。
- 2 件の設計判断をスコアで決めた。(1) `kotoba-1045-lang-s2-s3-roadmap-dependency`: lang-s2 の lang-s1 への依存を外す（106 対 102）。技術的な依存ではないため。(2) `kotoba-1045-private-metadata-on-records`: record / protocol 名は export できない（E2005）ので、`^:private` は該当なしとし、拒否ケース `record_name_not_exportable.kotoba` で条件を固定する（126 対 125 対 110）。`:declaration-metadata` の `:missing` は空になった。
- agent 上限（Kotoba Eng 97.01）は変わらない。Full Dijkstra は lang-s1 を経ずに 90 に届くようになり、`95.90 (effort=124)` から `93.02 (effort=116)` になった。

### KOTOBA-1045 ADR 0417 で反映した `main` マージ証拠（`amu#1965` `6c39b767`）

- **Amu**（スコアは変わらない）: 総称関数まわりで残っていた 6 項目を、DesignDecision のスコア（正規の重み、`gap-toc.mts` の `kotoba-1045-amu-*`）で決め、合計が最も高い案を実装した。
  - 呼ばれない総称関数を :i64 / :symbol / :string / :keyword で検査する。
  - スカラー :any の結果を、最初の :any コレクション引数の要素型に決める。
  - 相互再帰を扱う。
  - fn 型が分かる位置で `(fn-ref g)` を値として渡せる。
  - エントリーモジュールが総称関数を export できないのは、決定によるもの（E2183）。
  - `[:set :keyword]` に対する `into` は 3 を返す。
- 型変数は採らなかった。`native/native.json` を `6c39b767` に固定し直し、以前の 18 件のプローブは結果が変わらなかった。ADR 0417 のプローブを 9 件足した（`docs/evidence/kotoba-1045-amu-6c39b767-pin-20261218/receipt.json`）。
- `amu-frontend-heads` と `amu-generic-any-result` は完了とした。`lang/surface-status.edn` の `:element-type-polymorphism` は `:implemented`（`:missing []`）にした。

### KOTOBA-1045 amu-s2-wasm32-matrix で反映した `main` マージ証拠（`amu#1964` `2b5d5eba`）

- **Amu**（Eng `94.47 -> 94.96`、Full `50.79 -> 51.00`）: リリース CLI の Embench 19 カーネルを wasm32-wasi にコンパイルし、Mac の wasmtime、gad の node:wasi 24 と wasmtime で期待値どおりの結果を得た。モジュールのバイト列は Mac と gad のコンパイラで一致し、x86_64 ネイティブ（`--format static`）のレポートは fuel を含めて wasm のレポートとバイト単位で一致した。`isaTargetCoverage` は amu-s2 ステップ（12）の 5 分の 1 にあたる `+2.4`（`86 -> 88.4`）で、ステップの残りは `9.6`。レシートは amu の `docs/qualification/kotoba1045-s2-wasm32-matrix-20261218.json`。gad の node 22.23.1 は有効なモジュールの約 1% で SIGSEGV になった（node 24 と wasmtime は 400 回で 0 件）。これは失敗として数えていない。

### KOTOBA-1045 amu-s5 で反映した `main` マージ証拠（`amu#1961` `ea6ccf52`）

- **Amu**（Eng `92.66 -> 94.47`、Full `50.01 -> 50.79`）: x86_64 の `--dwarf` 共有オブジェクト（型付き本体の subprogram、関数ごとの CFI、`.eh_frame_hdr` と PT_GNU_EH_FRAME）を、glibc の `_Unwind_Backtrace` が Amu のフレームを通って辿った（`llvm-dwarfdump --verify` は警告なし。`--dwarf` なしのビルドと hdr を 0 にしたビルドは最初の Amu フレームで止まる）。CLI 内の `definition-cache-build` による DefCID キャッシュを Linux ランナー 1 台で作り、別のランナーで全量再利用した（マージコミットで `dwarf-defcid-cache` の produce と consume が SUCCESS。葉の編集で `[0,2]`、呼び出し側の編集で `[1,1]`、改ざんと loose モードは拒否）。レシートは `docs/qualification/kotoba1045-s5-dwarf-unwind-defcid-cache-live-20261218.json`。`native-typed`（`native/native.json` を amu `ea6ccf52` に固定）は `--dwarf` のプローブを `--cache-dir` 経由でコンパイルし、cache-store の後に同じバイトで cache-hit、改ざんしたエントリは `ECACHE`。`diagnosticsIncrementalBuild 84 -> 98`。Mac CLI のキャッシュはソース全体をキーとするままで、定義単位ではない。ロードマップから amu-s5 を除いた。
- 同じ固定で ab7bdea5 時点の 18 件のプローブを再実行した。15 件は変わらず、3 件が変わった: `[:set :keyword]` に対する `nth` と `first`、および `[:set :keyword]` での総称 union は、ab7bdea5 では E2104 で拒否されていたが ea6ccf52 では検査を通り実行できる（答えは 1、1、2）。`into` は測っていない。レシートは `docs/evidence/kotoba-1045-amu-ea6ccf52-pin-20261218/receipt.json`。

### KOTOBA-1045 amu-s3 で反映した `main` マージ証拠（`amu#1960` `825aca45`）

- **Amu**（Eng `91.31 -> 92.66`、Full `49.42 -> 50.01`）: seed がビルドした複数モジュールの ELF64 ET_DYN（`--soname`・`--needed`・`--system-needed`、DT_VERNEED と DT_VERDEF `AMU_1.0`）と General-Dynamic PT_TLS を、gad の Cuttlefish（Android 17）の bionic linker64 で実行した。`app_compute(20)=42`、3 スレッドが別々の TLS 値を持ち、`dlclose` は 0。dlopen の否定対照 3 件とコンパイル拒否 7 件。レシートは `docs/qualification/kotoba1045-s3-et-dyn-multimod-tls-live-20261218.json`。`abiLinkingInterop 91 -> 100`。Full が `50.01` となり、`classifyMaturityLevel` の規則（Full >= 50）で `L2 / TRL 5 -> L3 / TRL 6`。aarch64 の ET_DYN TLS と `--soname` は拒否のままで、計上しない。ロードマップから amu-s3 を除いた。`amu#1957`（容量引き上げ）は計上しない。

### KOTOBA-1045 amu-s1 で反映した `main` マージ証拠（`amu#1954` `8bd14b37`）

- **Amu**（Eng `90.53 -> 91.31`、Full `49.09 -> 49.42`）: 署名済み aarch64 F1=F2=F3（Mac コンテナ `7e531263`、ルート `642313c5`）、gad の kseed と Mac コンテナのバイト一致、gad x86 固定点 `8c5df377`、Lean 4 の 11 番目の証明パッケージ。レシートは `docs/qualification/kotoba1045-s1-signed-f1-f2-f3-crosshost-20261218.json`。`selfhostBootstrapRepro 98 -> 100`、`verificationSafetySoundness 97 -> 100`。ロードマップから amu-s1 を除いた。`amu#1955`（s2、オーナー判断待ちの sysreg を含む）と `amu#1956`（容量）は計上しない。

### KOTOBA-1045 フォローアップで反映した `main` マージ証拠（`amu#1945`–`#1951`、本リポジトリの `kotoba.lang.stdlib-set`）

- **Kotoba**（`89.69 -> 90.42`、Full `57.60 -> 57.97`）:
  - `native/native.json` を amu `ab7bdea5`（`amu#1951`）に更新。ネイティブスイート `27/27` とコンパイル拒否ケース `6/6` が `scripts/native_check.py` で通過。
  - [`native/src/kotoba/lang/stdlib_set.kotoba`](../../native/src/kotoba/lang/stdlib_set.kotoba)（`kotoba.lang.stdlib-set`）: `union`・`difference`・`intersection`・`subset?`・`superset?` を `[:set :any]` の汎用コア 1 つで記述し、`:i64`・`:symbol`・`:string` の具体型で公開する。汎用関数は公開できない（`E2183`）ため具体型で公開する。`[:set :keyword]` は `nth`・`first`・`into` が拒否される（`E2104`）ため、同じ本体を `typed-set-nth` で書き直している。
  - [`stdlib_set_test.kotoba`](../../native/test/kotoba/lang/stdlib_set_test.kotoba): 5 要素の全部分集合の組 `1,024` × 5 演算 × 4 要素型をビットマスク演算と照合して失敗 `0`。変異 4 件はそれぞれ `992`〜`4,687` 件の失敗で検出。
  - 公開面を再測定: `^:private` または `{:private true}` を持つ `defn` はなく、可視性の変化はない（[`receipt.json`](../evidence/kotoba-1045-amu-ab7bdea5-kotoba-set-20261218/receipt.json)）。
  - 加点: `specFormalSemantics 88 -> 89`（`amu#1951`）、`stdlibCoreLibraries 88 -> 90`（`stdlib-set`）、`conformanceTesting 92 -> 93`（拒否ケースと網羅スイート）。Q9 の `kotoba.set` は引き続き `:blocked`（集合のマップに対する関係演算、汎用関数の公開、32 要素の上限）。
- **Amu**（`89.64 -> 90.53`、Full `48.70 -> 49.09`。各 PR は 1 回のみ計上し、7735HS での実行は計上しない）:
  - `amu#1950`: `20261218-kotoba1045-x86opt-embench.json`（gad、clang `-O2` 比、レシートから再計算）で `x86_64-linux` 19 カーネル `1.876686x -> 1.763980x`、14 カーネル `1.693601x -> 1.642529x`。**`<= 1.20x` は未達**。`optimizationCodegenPerf 86 -> 87`。
  - `amu#1946`: `--target wasm32-wasi`、wasmtime 42.0.1 と `node:wasi` で 4 プローブを実行。`amu#1945`・`#1947`・`#1948`: gad RADV で SPIR-V エンジンカーネルを f64 参照と照合し、WGSL はヘッドレス Chrome で SPIR-V と `20/20` ビット一致。`isaTargetCoverage 84 -> 86`。
  - `amu#1949`: Android APS2 / DT_RELR ローダーとレビュー済み bionic ABI（gad の `PASS_B2_LIBC` フィクスチャ）。`abiLinkingInterop 90 -> 91`。同 PR の 7735HS 実行は `devicePassCounted=false` として計上しない。
  - `amu#1951`: `E2008`・`E6004`・`E2183` などの fail-closed 拒否と新しい F1=F2=F3（Mac コンテナ `a906a792`、gad x86 `06cb98e7`）。`verificationSafetySoundness 96 -> 97`。
- **AIUEOS**（`62.39 -> 63.07`、Full `33.61 -> 33.90`）:
  - `kotoba#1438`（`52d9e236c2c6b989ad12d7ce0d7da1cd0fb1a073`）: Intel 82574L（QEMU `e1000e`）の NIC ドライバを C なしの Kotoba で書いた（`native/o1_e1000e_driver.kotoba`、Amu `x86_64-aiueos-kernel-v1` オブジェクト経路、新しいアセンブリなし）。`KERNEL_M3_7735HS.ELF` に組み込み、PCI 探索、BAR のマップ（判定は Kotoba の `o1_mmio_map_bar`）、リセット、MAC 読み出し、RX/TX リング、QEMU ユーザーネットワーク（`restrict=on`）のゲートウェイとの ARP 1 往復を実行した。gad KVM と QEMU TCG の両方で exit `85`、`checks=154`。`-nic none` の対照起動は `drv.probe -1101` で exit `87`。変異 `11/11` を検出。
  - 加点: `hardwareDrivers 14 -> 15`。これは KOTOBA-296 の上限（`strictHardwareVerified=false` の間は `<= 15`）。virtio、割り込み、実機 NIC は対象外で、virtio は今も C のカーネル経路が動かしている。
  - KOTOBA-296 の境界（`physicalScorePct=0`、`strictHardwareVerified=false`、`devicePassCounted=false`、`requiresOwner=true`）、D6 外部ユーザー、90 日 SLO、Comet Q 事前確認はいずれも計上しない。

### 反映済み Wave 7 `main` マージ証拠（`aiueos#553`, `kotoba-lang#978`, `kotoba#1430`, `amu#1939`）

- **Kotoba (`kotoba-lang/kotoba-lang#978` `9351c2bd`, `kotoba-lang/kotoba#1430` `1a2a5ee5`, `kotoba-lang/amu#1939` `d6a4c16e`)**:
  - `kotoba-lang#978`（`9351c2bd`、マージコミットで `native-typed` SUCCESS）: [`tools/kotoba-async-io-host.mts`](../../tools/kotoba-async-io-host.mts) に Capability 制限付き `node:dns/promises`・`node:tls`（`>= TLSv1.2`）を追加（既定 egress-off、ホスト/ポート許可リスト、SSRF CIDR 拒否、`AbortController` 期限、`secretsExposed=0`、self-test `25/25` = 正例 5 + fail-closed 20）。26 番目のネイティブスイート `stdlib_dns_tls_envelope_test.kotoba` を `native/native.json` に登録。[`tools/kotoba-pkg-registry.mts`](../../tools/kotoba-pkg-registry.mts) に k-of-n クォーラム信頼ルート・鍵ローテーション/失効・`x86_64-linux` + `darwin-arm64` Ed25519 リリースエンベロープ（fail-closed 9 件、テストは一時鍵のみ）。7 ドメイン化した [`tools/kotoba-conformance-runner.mts`](../../tools/kotoba-conformance-runner.mts)（`--dual-isa` 各 ISA `35/35`）。D6 / SLO キット（[`tools/kotoba-d6-slo-kit.mts`](../../tools/kotoba-d6-slo-kit.mts)）は準備用ツールであり、`externalUserValidation: 12`・`ecosystemProductionSlo: 8` には計上しない。
  - `kotoba#1430`（`1a2a5ee5`）: LSP `serverInfo.version 0.2.2`（`kotoba/expandMacro` とホバー展開プレビュー、`kotoba.sonzai/v1` ホバー、`KTB-L001..L008`、`.kotoba` + `.cljk` 横断定義）とローカル VSIX ビルダー/検証器（`8,491 B`、`31/31`）。VS Code Marketplace 公開は未実施。
  - `amu#1939`（`d6a4c16e`）: `seed/` で `:element-type-polymorphism` と pure-form メタデータ記述子を限定的に受理（`specFormalSemantics` に 1 回だけ計上）。KOTOBA-1045 フォローアップで `native/native.json` を amu `d6a4c16e` に更新し、登録済みネイティブスイート 26 件すべてが通過。固定した `amu-cli` で測定した結果（[`receipt.json`](../evidence/kotoba-1045-amu-d6a4c16e-heads-20261218/receipt.json)）、`lang/surface-status.edn` の 2 ヘッドを `:not-yet-implemented` から `:implemented-partial` に変更した。`[:set :any]` などの引数型で 1 つの定義を複数の要素型で呼べるが、`:any` コレクションを結果型にすると拒否され（`E2105`）、型変数もない。このため `kotoba.set`（複数要素型の `set/union`）は引き続き書けず、`stdlibCoreLibraries` は `< 90`（`88`）に据え置く。`{:private true}` は有効だが `^:private` は効果なく読み飛ばされ、`:export` に挙げた関数は公開されたままになる。
- **Amu (`kotoba-lang/amu#1939` `d6a4c16e`、マージコミットで `lean-proof`・`qualify`・`qualify-x86_64`・`qualify-arm64` SUCCESS)**:
  - `bench/embench/receipts/20261216-wave7-x86opt-embench.json`（release-CLI サブセット、clang `-O2` 比、19 カーネル、`N=7`、`allIsaParityPassed=true`）: `x86_64-linux`（`gad`）unweighted 幾何平均 **`1.876686x`**（weighted `1.766035x`、サイズ比 `10.553069x`）、`aarch64-macos`（M1 Max）`1.438361x`。Wave 6 と同じ 14 カーネルで再計算すると `x86_64-linux` `1.983043x -> 1.693601x`、`aarch64-macos` `1.313202x -> 1.310238x`。**完了条件 `<= 1.20x` は未達**（`aes-mix` `5.002x`、`huff-freq` `3.095x`、`slre-match` `2.655x` が主因）。公式 Embench スコアではない。
  - `docs/qualification/wave7-f1-f2-f3-fixedpoint-20261216.json`（`f1EqF2EqF3AllVerified=true`、63 モジュール `FULL-MANIFEST`）: `aarch64-macos` コンテナ `b760542b...`（F3 は未署名イメージ `ef4b1282...` のみ観測）、`gad` `x86_64-linux` static `457c16ad...`（`7,337,856 B`、公開 x86 イメージと一致）。同レシートの境界は `physicalScorePct=0`・`strictHardwareVerified=false`・`devicePassCounted=false`・`requiresOwner=true`。
  - Lean 4.21.0 を 8 → **10 パッケージ**（`sir-fuel-vcache`, `sir-inline-copy`）に拡大、マージツリーの `proofs/` に `sorry`・`axiom` なし。`seed/` に PE32+（`x86_64-windows`）・`arm64-ios` `MH_DYLIB`・ELF64 `ET_DYN`（`PT_TLS`, RELRO）・L1 SMP アトミクス・`--dwarf`・`definition-cids` / `--cache-dir` を追加。ただし seed 生成物の実行レシートはまだないため、該当次元の加点は小幅にとどめる。
- **AIUEOS (`kotoba-lang/aiueos#553` `06803108`, `kotoba-lang/kotoba#1430` `1a2a5ee5`)**:
  - `aiueos#553`: **Gate K**（`docs/evidence/7735hs-cts-vts-oracle-20261216.json`、CID `bafyreihpxfkogcmyzor5iy7bxatri3scw7fcf6q5hjwshuxiv2lddykodi`）を `gad` Cuttlefish（`127.0.0.1:6520`, `vsoc_x86_64_only`, Android 17）で読み取り専用実行し、CTS/VTS サブセット 4 ドメイン `4/4`（Binder `365` サービス、SELinux Enforcing + `kotoba.grant` 既定拒否、`linker64` 名前空間 + `libc` `PT_TLS`、ART `dalvikvm64` + APK v2/v3、SurfaceFlinger + WebView `157.0.8103.78` + Green-Cross）を確認。**11-Gate 統合スイート**（Gates A–K、20 子レシート、CID `bafyreiaqyactu3cfck27cpl6z2qnd3ic3pbdq6qive6m6qz2uqbtarl2qe`、LineageOS 24 `31/0/5`、tools テスト `114/114`）。Comet Q Rule (1)/(8) 事前確認（`docs/evidence/7735hs-cometq-inventory-20261216.json`）は `status=blocked-unverified-inventory`・`admissibleForPhysicalFlash=false`（NVMe 書き込み・OS 書き込みなし）であり、スコアには計上しない。
  - `kotoba#1430`: O1 純 Kotoba モジュール 3 本（`o1_pmm_vmm_pt_wx`, `o1_smp_irq_sched`, `o1_gki_binder_grant_dispatch`、新規 24 エクスポート、計 17 オブジェクト / 133 エクスポート）を `x86_64` と `aarch64` の `ET_REL` に生成し、`KERNEL_M3_7735HS.ELF` を `gad` KVM（`370,912 B`、純 Kotoba `.text` `96.05%`）と macOS QEMU TCG（`96.16%`）でブート（`exit 85`、`145` チェック、変異 `11/11` 捕捉）。`m3_harness.c` は `164` → `187` 行、`m3_entry.S` `202` 行が残るため、カーネルはまだ C-free ではない。
  - **`hardwareDrivers: 14 <= 15`・`hardwareGateScore: 0`・`strictHardwareVerified: false` は KOTOBA-296 により据え置き**。
  - **訂正（`aiueos#556` `c906c6af`）**: Gate K K4 の Green-Cross 判定はメイン経路表のみを読んでいた。全経路表と ConnectivityService のネットワーク別経路を読む厳格化後、記録済み 6520 の出力にはネットワーク別の `0.0.0.0/0 -> 192.168.97.1` 既定経路があり、K4 の Green-Cross 合格は数えない（ベースライン `3/4` ドメイン、`L4.3` は Gate K の証拠から外れる）。隔離した標準 Cuttlefish（`127.0.0.1:6521`、build `17174557`）での K4 再実行は、起動時 `fail` 5/3/0、機内モードの egress-off 対照 `fail` 7/1/0（WebView `149` < `157` のみ不合格）。スコアは Green-Cross に依存しないため変更なし。後続の `aiueos#558`（`b8fdc461e`, 2026-12-29）では隔離 Awai OS RC147 `127.0.0.1:6521` で WebView `157.0.8103.78` により K4 as-booted `8/0/0`・egress-off-control `8/0/0` を確認したが、`6520` ベースラインは無効維持・スコア不変。

### Wave 7 完了条件の判定

| 項目 | 判定 | 理由 |
|---|---|---|
| KOTOBA-987: 残り 2 フロントエンドヘッド | 一部 | `amu#1939` の `seed/` で受理。`kotoba-lang` の amu ピン更新と `surface-status.edn` 更新は未実施 |
| KOTOBA-987 / 989: 外部 DNS/TLS ソケット | 達成 | `kotoba-lang#978`（self-test `25/25`、`native-typed` SUCCESS） |
| KOTOBA-989: 署名付き dual-ISA リリースエンベロープ | 達成 | `kotoba-lang#978` k-of-n エンベロープ。公開ホスト型レジストリは未運用 |
| KOTOBA-988: マクロ展開ホバー / VSIX | 一部 | `kotoba#1430` LSP 0.2.2。Marketplace 公開と完全な型ホバーは未実施 |
| KOTOBA-990: `x86_64-linux` Embench `<= 1.20x` | **未達** | 19 カーネル `1.876686x`、14 カーネル `1.693601x` |
| F1 = F2 = F3 | 達成（ホスト別） | `aarch64-macos` `b760542b...`、`gad` `457c16ad...`。`aarch64` F3 は未署名イメージのみ |
| Lean 4 10 パッケージ | 達成 | `amu#1939`、`lean-proof` SUCCESS |
| O1 C-free カーネル境界 | 一部 | O1 ポリシーは純 Kotoba 化。C ハーネス `187` 行と `m3_entry.S` が残る |
| O4 CTS/VTS 差分オラクル | 一部 | Gate K はサブセット 4 ドメイン。完全な CTS/VTS と AIUEOS ネイティブ APK 実行は未実施 |
| 7735HS 物理 P5 / D6 外部ユーザー / 90 日外部 SLO | 未達（`requiresOwner: true`） | スコアは据え置き（`physicalScorePct=0`, `devicePassCounted=false`） |

### 2026-12-16 オーナー常設判断ルール（`owner-gates-policy.mts`）と KOTOBA-296 の分離

- 2026-12-16 発効の [`owner-gates-policy.mts`](https://github.com/com-junkawasaki/west-manifest/blob/main/docs/process-cycle/ontology/gemini-policy.mts) 常設決定（`KOTOBA-296`, `KOTOBA-1036`, `KOTOBA-238`, `AWAI-18`, `KOTOBA-262`, `KOTOBA-164`, `KOTOBA-154`, `KOTOBA-160`）により、保有実機（`gad`・7735HS・登録済み Android 実機）での検証・受入実行、再現手順・生データ・ハッシュ付きベンチマーク公開、ならびに決定論的受入条件に基づくオントロジ制御の ADR / L1 デバイス記録更新は常設承認された（Hermes 依存は恒久禁止）。
- ただし、**事前承認（実行権）と完了証明（スコア計上）は厳格に分離**する。AMD Ryzen 7 7735HS 上で互換性・イメージハッシュ・停止条件・ロールバック経路を検証した物理 P5 署名レシートが実際に封印されるまでは、`physicalP5Verified: false`・`strictHardwareVerified: false`・`hardwareGateScore: 0`・`hardwareValidationSignoff: 0`・`hardwareDrivers: 15 <= 15` を引き続き厳格維持する。

### 残存 `requiresOwner` / 物理実機封印ゲート

1. **物理 AMD Ryzen 7 7735HS P5 実機ブート封印 (`KOTOBA-1036` / `KOTOBA-296`)**: `strictHardwareVerified: false`, `hardwareGateScore: 0`, `hardwareValidationSignoff: 0`, `hardwareDrivers: 15 <= 15`, `physicalScorePct=0`。`owner-gates-policy.mts` により検証実行自体は常設承認済みだが、実際の物理 7735HS P5 署名レシート（デバイス・ハッシュ・ロールバック確認・第三者 readback）が封印されるまでスコア上限を維持。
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
- [`compute.mts`](compute.mts): デュアルスコア計算・TOC ボトルネック・Dijkstra 最短工数経路・リポジトリ整合性検証（`lang/surface-status.edn`, `native/native.json` stdlib 13 スイート + ツーリング 2 スイート, `tools/kotoba-pkg-registry.mts` & `tools/kotoba-fmt-lint.mts` & `tools/kotoba-conformance-runner.mts` & `tools/kotoba-async-io-host.mts` & `tools/kotoba-d6-slo-kit.mts` 実在確認, `lang/aiueos-aosp-compat-ontology.kotoba`, `docs/maturity.md`）
- [`network-maturity.mts`](network-maturity.mts) / [`network-maturity.test.mts`](network-maturity.test.mts): Network maturity の提案専用モジュール（`codex:KOTOBA-1045`、`proposalOnly: true`、`dataIsNotAuthority: true`）。正本の Kotoba / Amu / AIUEOS の重み・スコア・`compute.mts` の式・`maturity-data.mts` は一切変更しない。10 次元（`murakumo-fleet-live` / `murakumo-model-readiness` / `kusanagi-single-node-engine` / `inga-consensus-core` / `engi-gossip-warrants` / `grant-dango-delegation` / `torihiki-exchange-state` / `kotobase-control-plane` / `independent-multi-operator` / `network-physical-and-slo`）を、観測レシート（PR・SHA・日付・live probe）付きで保守的に採点し、fail-closed（欠損・陳腐化・未来レシート、`requiresOwner` の正スコア、hypothesis の上限超過を拒否）で算術平均・厳密幾何平均（0 次元があれば 0）・床付き診断幾何平均・オーナーゲート数・陳腐化レシート検査を決定論的に返す。canonical location は `network-maturity.mts` の `NETWORK_COMPONENT_LOCATIONS` が正本である。`ingaCore` / `engi` / `grant` / `dango` / `kotobaProtocol` は退役した独立リポジトリではなく `kotoba-lang/kotoba` の `lib/kotoba.*` 配下にあり、Kusanagi（推論エンジン）は `kotoba-lang/kusanagi`、Murakumo（ネットワーク）は `kotoba-lang/murakumo` と `network-awai/cloud-murakumo`（`api.murakumo.cloud` / x402 D1）と `network-awai/cloud-murakumo-api`（kotobase.net 背後の CF Worker cljs API）と `network-awai/app-murakumo`、Yamata（フリートルーター）は `network-awai/app-itonami-yamata`、Torihiki は `kotoba-lang/torihiki`、Kotobase 制御面は `network-awai/kotobase-control-plane` である。
- [`network-maturity.test.mts`](network-maturity.test.mts): 再計算の決定性、オーナーゲートの隔離、レシート欠損・陳腐化・未来・範囲外スコア・hypothesis 膨張の fail-closed 負例、正本スコア非変更
- [`gap-toc.mts`](gap-toc.mts): 残ギャップのオントロジー（KOTOBA-1045, item 1172）。`GapNode`（スタック・次元別デルタ・工数・リポジトリとロックファイル・前提・状態・オーナーゲート）を `maturity-data.mts` のロードマップと `scoreVector`、`lang/aiueos-aosp-compat-ontology.kotoba` の 36 CompatSurface（残り 897 bp（strict 103/1000 bp）を次元ごとの余地に按分）から導出し、CRT / EC / FRT / NBR / PRT / TT を `GapNode` に結び付け、ADR-0012 型の多経路 Dijkstra（重み = 工数 ÷ 得点、待ち・競合ペナルティ付き）で agent 経路・並列レーン・スタック別上限・オーナーのみが供給できる点数を計算する。オーナーゲート付きノードと、それを推移的に前提とするノードは経路に載らず、点数にも数えない。KOTOBA-296 の上限（hardwareDrivers <= 15、hardwareGateScore = 0）は経路上でも維持する。提案専用で、権限を与えず、`maturity-data.mts` の点数も変えない
- 設計判断オブジェクト（`computeDesignDecisions`、オーナー 2026-12-18 常設指示「常に設計判断は オントロジー化して、score を計算して判断」）: west-manifest `design-decision-policy.mts`（#403、2026-12-18.1）の `DesignDecisionInput` 形状で出力する。design-default 基準の 0..10 整数スコアは、gap モデルの選択肢別指標（agent が数えられる Eng/Full 点、数えない点、工数、リスク、オーナーゲート区分）から固定写像 `canonicalScores` で導出し、重み付き合計の一意最大を採る。4 判断: (1) Wave 7 目標 = 再計算した agent 上限（現在値 Kotoba 94.78 / Amu 97.96 / AIUEOS 73.87 Eng；判断当時 97.01 / 97.96 / 74.06、オーナーゲート分は別管理で非計上）、(2) amu 静的 SIR 容量 589824 -> 655360 承認（`compiler-static-capacity-raise`、agent 規則判断）、(3) ADR 0400 ポート許可リストは当面変更なし（owner-hold）、(4) amu-s2 を agent ノード（aarch64+SMP MMIO、Wasm32）とオーナーゲート L1 ノード（Windows c、iOS b、Android 実機 b）に分割
- [`gap-toc.test.mts`](gap-toc.test.mts): 再計算の決定性、オーナーゲートの隔離（注入テストを含む）、前提順序、KOTOBA-296 非膨張、897 bp 按分の厳密性、`classifyGate` の写し、TOC ツリーの参照整合性
- [`maturity.test.mts`](maturity.test.mts): 正例・Wave 1–7 証拠整合性・リポジトリ整合性・ロードマップ上限 (`<= 100`)・Fail-Closed 負例テスト（重み != 1000 bp、スコア範囲外、KOTOBA-296 混同 3 種、Dijkstra 非正工数、依存循環）

```text
node docs/stack-maturity-osdk/compute.mts
node docs/stack-maturity-osdk/compute.mts --json
node --test docs/stack-maturity-osdk/maturity.test.mts
node docs/stack-maturity-osdk/gap-toc.mts
node --test docs/stack-maturity-osdk/gap-toc.test.mts
node docs/stack-maturity-osdk/network-maturity.mts
node --test docs/stack-maturity-osdk/network-maturity.test.mts
```

## 関連ドキュメント

- [Maturity and comparison](../maturity.md)
- [Kotoba Async Capability Host I/O](../tooling/async-capability-io.md)
- [Kotoba LSP setup and diagnostics guide](../tooling/lsp-setup.md)
- [AIUEOS × AOSP / LineageOS 24 互換性 OaC レポート](../aiueos-aosp-lineageos-compat-project-20261214.ja.md)
