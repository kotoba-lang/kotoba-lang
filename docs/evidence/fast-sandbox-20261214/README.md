# KOTOBA-1041 Wave 1–2 統合実測証跡バンドル（F0–F4 / G1–G5, 2026-12-14）

- **Tracking:** Linear [`KOTOBA-1041`](https://linear.app/kotobalabs/issue/KOTOBA-1041)（配下: `KOTOBA-1042` Track A / `KOTOBA-1043` Track B / `KOTOBA-1044` Track C · Orca Bot Item `1083`）
- **Machine-Readable Receipt Bundle:** [`consolidated-receipt.json`](./consolidated-receipt.json)（`schema: "kotoba.fast-sandbox-evidence-bundle.v1"`）
- **Integrity Manifest:** [`SHA256SUMS.txt`](./SHA256SUMS.txt)
- **Companion Documents:**
  - 設計仕様: [`docs/kotoba-amu-fast-sandbox-design-20261214.ja.md`](../../kotoba-amu-fast-sandbox-design-20261214.ja.md)
  - 比較リサーチ: [`docs/fast-sandbox-research-20261214.ja.md`](../../fast-sandbox-research-20261214.ja.md)
  - 正規 S-form オントロジー: [`lang/fast-sandbox-ontology.kotoba`](../../../lang/fast-sandbox-ontology.kotoba)（DAG-CBOR CIDv1: `bafyreihl6msmi6kz7bguugwkjqiknxwyiaspu7qdbq64apw63dey6jmsf4`, `44,089` bytes, `101` 宣言, SHA-256 `c8cf2adf7dc93ef9975f4cd671f869f709853c0b0b75a873e833caab9ea81603`）

> **証拠境界・非主張（Honest Epistemic Boundary）**  
> 本バンドルは 2026-12-14 に 3 リポジトリ（`kotoba-lang/kotoba-lang`, `kotoba-lang/amu`, `cloud-itonami/itonami`）で実際にビルド・実行・CI 通過・`main` マージされた一次レシートのみを統合したものである。以下は **引き続き未実装（`future`）または未測定（`unknown`）** として明確に分離する:
> - **Tier 2 AIUEOS 汎用 RW チェックポイントスロット（`future`）:** `0x221000` 拡張および 512 KiB `AIUP` 再起動継続スロットは未実装。
> - **凍結 `seed/FULL-MANIFEST` 内コンパイラ挿入 `.kotoba.safepoints`（`future`）:** Track B（`amu#1924`）は凍結済み `F1=F2` ピンおよび Darwin 常駐ピンを無変更に保ちつつ、追加ランタイム（`seed/runtime/fast-sandbox-wire.kotoba` + `seed/tests/fast-sandbox-resident.kotoba`）で F2 `KRS1` Safepoint を実証した。
> - **ベンダー横断同一ハードウェア・同一イメージ p95 ベンチマーク（`unknown`）:** OpenSandbox / Cloudflare Sandbox / Kotoba を同一条件で並列計測したベンチマークは未実施。
> - **外部リポジトリ不具合（範囲外）:** `kotoba-lang/org-babashka-nbb` の未クォート `cproc/execSync`（`src/nbb/impl/deps.cljs:35-38,46`・`lib/nbb_deps.js:5:165`）により、スペースを含むパス（`Extreme SSD`）下でローカル `kbb`/`nbb` 実行が失敗する既知問題が残存。

---

## §1. F0–F4 完了 PR・マージ SHA・一次成果物一覧

| フェーズ / トラック | リポジトリ / Ticket | PR URL | Merge Commit SHA (`main`) | Merged At (UTC) | 主要検証サマリ |
|---|---|---|---|---|---|
| **F0（設計＆OaC ベースライン）** | `kotoba-lang/kotoba-lang` (`KOTOBA-1041`) | [#946](https://github.com/kotoba-lang/kotoba-lang/pull/946) | `59d2a76f73aa6b656300e7e5b80a0c44c05ca209` | 2026-12-14 | CI `4/4` green · `lang/fast-sandbox-ontology.kotoba` `44,089` B / `101` 宣言 / CIDv1 固定・コメント不変性 `true` |
| **Track A（Amu Native Core & OaC Conformance）** | `kotoba-lang/kotoba-lang` (`KOTOBA-1042`) | [#949](https://github.com/kotoba-lang/kotoba-lang/pull/949) | `bab40e59b4c716cfe35fe4448f061bf054d317d4` | `2026-12-14T14:12:13Z` | `native_check.py` `6/6` Amu suites `ok/0`（`fast_sandbox_test.kotoba` `138` assertions）· OaC conformance `19/19 PASS` · Fast Sandbox conformance `18/18 PASS`（正例 `2` / 負例 `9` フィクスチャ）· CI `4/4` `SUCCESS` |
| **Track B（F1 Linux 常駐 & F2 `KRS1` 異種 ISA 再開）** | `kotoba-lang/amu` (`KOTOBA-1043`) | [#1924](https://github.com/kotoba-lang/amu/pull/1924) | `6eb6ccc07709f8d3c95a6bfcecba23ba7c9c4890` | `2026-12-14T14:58:12Z` | G1 **PASS** · G2 **PASS**（両方向 `5/5`, 負例 `18/18`）· `merge_group` 含む全 CI 通過（`selfhost-native` `26/26`, `mac-selfhost-aiueos`）· `seed/FULL-MANIFEST` / Darwin 常駐ピン無変更 |
| **Track C（F3/F4 OSDK 射影・Warm Pool・Awai OS `KSB1`）** | `cloud-itonami/itonami` (`KOTOBA-1044`) | [#78](https://github.com/cloud-itonami/itonami/pull/78) | `e06773d777c588e551c5ef66e50968fe05ddb2d4` | 2026-12-14 | OSDK 射影 0 drift（`78` ObjectTypes / `59` LinkTypes / `107` ActionTypes TS+Rust）· G3 **PASS**（`100/100`）· G4 **PASS** · G5 **PASS**（`gad` Android 17 / WebView `157.0.8103.78`）· `tsc --noEmit` 0 errors · Vitest `146/146` files / `862/862` tests · `toc:test` `15/15` · `ci:osdk-gate` `9/9`（94.0s, Rust `osdk_bridge` `11/11`） |

### 1.1 一次ファイル SHA-256 ピン留め

- **`kotoba-lang/kotoba-lang`（F0 / Track A）:**
  - `lang/fast-sandbox-ontology.kotoba`: `c8cf2adf7dc93ef9975f4cd671f869f709853c0b0b75a873e833caab9ea81603`（DAG-CBOR CIDv1 `bafyreihl6msmi6kz7bguugwkjqiknxwyiaspu7qdbq64apw63dey6jmsf4`）
- **`kotoba-lang/amu@6eb6ccc07709f8d3c95a6bfcecba23ba7c9c4890`（Track B, pre-squash `db13c062e9ebfb2f3543ecd345d0aa001f27614b`, primary receipt `773e3806ded2a1e85682bfc4d9c1fad096b1da64` / `2026-12-14T13:55:07Z`）:**
  - `seed/runtime/fast-sandbox-wire.kotoba`: `63043c67d4e8a2930b0b8bfc3b7322d1b7e4ac3bc64ca6a198dddf476b0d20f9`
  - `seed/tests/fast-sandbox-resident.kotoba`: `81c877b1fb1c92b2ccee798b3ba51625204c10b50a1101cc64f8b899f7c4fcc6`
  - `scripts/seed/check-fast-sandbox-cross-isa.py`: `fb754b5faefc020e8f76850413dc4894bdbbd1cc83836fcdef0509e0713df160`
  - `docs/evidence/fast-sandbox-f1-f2-20261214/receipt.json`: `3760a0c96020b2ff720673b3f42334682eec8042792c635a3250c524d09dc9b6`
  - `docs/evidence/fast-sandbox-f1-f2-20261214/README.md`: `034ce9b79f8c165805c7ea061fb955162b2208e40e552948fcbc1e285cd5c1f6`
- **`cloud-itonami/itonami@e06773d777c588e551c5ef66e50968fe05ddb2d4`（Track C, pre-squash `abacd523fa84d39d263c805e915b053c80aca775`）:**
  - `docs/evidence/fast-sandbox-f3-f4-20261214/receipt.json`（`capturedAt: 2026-12-14T14:06:30.550Z`）: `evidenceDigestSha256 = sha256:e80d0da6999a3f3e77e5790c73709c06da85908d4daec364268a1970bf3f1bdf`
  - 生成 OSDK `.mts` 出力 SHA-256: `318ba8d4c763524cde81434b0473f003c9ac80ee6b6f3eef176eb323af98edd1`（入力 `sourceSha256`: `c8cf2adf7dc93ef9975f4cd671f869f709853c0b0b75a873e833caab9ea81603`, `driftDetected: false`, `5 datatypes / 11 classes / 58 properties / 11 relations / 8 actions / 7 invariants / 1 projection`）
  - `ci:osdk-gate` レシート SHA-256: `sha256:9bc1cc5c163adbd583639856637286e5983e421122c5cf4cc3fd9c9f9f53f504`

---

## §2. 反証可能ゲート G1–G5 実測結果サマリ

| ゲート | 判定 | 実行環境・対象 | 正例・決定性証跡 | 負例・セキュリティ隔離証跡 |
|---|---|---|---|---|
| **G1（F1 Linux 常駐隔離）** | **PASS** | `gad` ベアメタル KVM (`x86_64-linux`, `/dev/shm/amu-fs-2675654`) · static ELF `553,472` B (`e5905dc5...`, compile `526.922 ms`) | `SO_PEERCRED` (`peer_pid: 2675688, uid: 0, gid: 0, peercred_ok: true`), `/proc/pid/exe` SHA-256 一致, `open_fds: [0,1,2,3]`, `NoNewPrivs: 1`, `Seccomp: 2`, `Seccomp_filters: 1`, `pong: "PONG\|isa=1"`, `selftest: "selftest:ok"`, `fs35_escape_refused: "escape:refused"` | **4/4 拒否**: 改ざんバイナリ (`237349d9...`, `turns_dispatched: 0`), 余剰 FD `7` (`[0,1,2,3,7]`, `turns_dispatched: 0`), `amu-sandbox-probe` seccomp 遮断 (`exit=120`, `KEXE_TRAP {:kind :signal :signal :SIGSYS}` / BPF socket `-31`), 失効グラント `refuse:grant-revoked` ＆ 未知ターン `refuse:unknown-turn` (`provider_calls: 0`)。`gad_disk_safety`: `staging_dir_removed: true`, `leftover_amu_fs_dirs_after: []`, `harness_writes_to_gad_root_bytes: 0` |
| **G2（F2 `KRS1` 異種 ISA 再開）** | **PASS** | `gad` (`x86_64-linux`) ↔ `21mbp` (`macOS-26.4-arm64`, Mach-O `149,568` B `b631d0f2...`, `codesign_strict_verified: true`, compile `255.222 ms`) | 両方向 **`5/5` 反復一致** · `safepoint_id: 5` · チェックポイントペイロード **`268` B**（`linux->macos` `52799fa5...`, `macos->linux` `0b2b3d32...`）· ビット完全一致 `value_cid: b384339e85d6137fb977956fc972d365223c59a63be25926fea40e5ac31e73b2`, `acc: 2681791612323806`, `remaining_fuel: 400`, `journal_head: a71fd6ef...`, `provider_calls_on_resume: 0` | **18/18 拒否（各 ISA `9/9`）**: 失効グラント、予算水増し、生 Handle フラグ／ペイロード、秘密漏洩フラグ／ペイロード、不正プログラムダイジェスト、切り詰めチェックポイント、未確定 `:unknown` ターン |
| **G3（失効・生 Handle・秘密 Fail-Closed）** | **PASS** | `cloud-itonami/itonami` FastSandbox 制御プレーン (`#78`) | `receiptCount: 200`（全試行の因果レシート記録） | **100/100 拒否**: 失効後 Resume `25/25`、失効後 Fork `25/25`、生 Handle 混入 `25/25`、秘密混入 `25/25` |
| **G4（Warm Pool・O(1) CoW Fork・Splash RAM 退避）** | **PASS** | `cloud-itonami/itonami` `FastSandboxPool` (`#78`) | `createLatency` (`n=25`), `pauseLatency` (`n=25`), `forkLatency` (`n=50`) 実測 · `generationCeilingRecycled: true` · `splashRamFailoverToGad: true` · `reclaimedSlotsTotal: 26` | `namespaceCollisions: 0` · `siblingLeakCount: 0` |
| **G5（`KSB1` Awai OS Android 17 実機委任 & OSDK Round-Trip）** | **PASS** | ベアメタル KVM `gad` (`100.82.98.110`) 上 Awai OS Android `17` (SDK `37`, `x86_64`, `com.android.webview` `157.0.8103.78`, ADB `adb-LXYMQR720265220-xFybnY._adb-tls-connect._tcp`) | `ksb1RoundTripMs: 254.169` · `artifact.sha256: sha256:8debff4c52ffe029de2027f4e341a8e7eecf1ef7835f08ecb15175846e29afed` (`475` B) · `receiptCid: sha256:a91878d0...` · `admissionCid: sha256:04ffc20c...` · OSDK `VALIDATE_ONLY -> VALIDATE_AND_EXECUTE` committed | `hostMountsCount: 0`, `macosWorktreesCreated: 0`, `networkPolicy: egress-off`, `shmAvailGiB: 38.08`, `revokedResumeRefusedFailClosed: true`, `retiredLinuxVmRefusedFailClosed: true` |

---

## §3. 実測レイテンシ表（サンプル数 `n`・ハードウェア明記）

### 3.1 Amu Native 常駐・`KRS1` Pause / 異種 ISA Resume（Track B `amu#1924`）

- **ハードウェア:** Darwin `21mbp` (`macOS-26.4-arm64-arm-64bit-Mach-O`, `amu-cli.macho` `5f1a22d6...`, profile `amu-command-fs35`) / Linux ベアメタル KVM `gad` (`x86_64-linux`, `amu-linux-x86_64` `75eba86b...`, `/dev/shm`)

| 計測項目 | `n` | `min` (ms) | `p50` (ms) | `p95` (ms) | `max` (ms) | 注記 |
|---|---:|---:|---:|---:|---:|---|
| `cold_start_aarch64_macos` | 5 | 2.687 | **2.97** | 112.425 | 139.762 | 初回 codesign コールド `139.762 ms`、2 回目以降ウォーム実行 `2.687–3.077 ms` |
| `cold_start_x86_64_linux` | 5 | 1.177 | **1.403** | 2.154 | 2.296 | `gad` 静的 ELF (`553,472` B) |
| `warm_turn_x86_64_linux_resident` | 10 | 0.841 | **0.872** | 1.265 | 1.584 | `gad` 常駐プロセス（FDs `[0,1,2,3]`, Seccomp mode 2） |
| `krs1_pause_x86_64_linux` | 5 | 2.623 | **3.316** | 3.466 | 3.483 | `safepoint_id: 5`, チェックポイント `268` B |
| `krs1_pause_aarch64_macos` | 5 | 3.391 | **3.909** | 4.639 | 4.819 | `safepoint_id: 5`, チェックポイント `268` B |
| `cross_isa_resume_linux_to_macos_exec` | 5 | 3.278 | **3.35** | 6.699 | 7.457 | SSH 転送込み E2E: `p50 14.57 ms` / `p95 19.178 ms` |
| `cross_isa_resume_macos_to_linux_exec` | 5 | 1.375 | **1.565** | 2.42 | 2.505 | SSH 転送込み E2E: `p50 14.982 ms` / `p95 15.376 ms` |

### 3.2 Itonami `FastSandboxPool`・失効検証・`KSB1` Awai OS 委任（Track C `itonami#78`）

- **ハードウェア / 実行面:** 制御プレーン計測（`itonami` TS/OSDK `FastSandboxPool`）、および `KSB1` ライブ委任はベアメタル KVM `gad` (`100.82.98.110`) 上の Awai OS Android 17 Cuttlefish（`x86_64`, WebView `157.0.8103.78`, `shmAvailGiB: 38.08`）

| 計測項目 | `n` | `min` (ms) | `p50` (ms) | `p95` (ms) | `max` (ms) | 注記 |
|---|---:|---:|---:|---:|---:|---|
| `revocationCheckLatency` (G3) | 25 | 0.0563 | **0.0743** | 0.1464 | 0.4864 | `100/100` fail-closed 拒否、`receiptCount: 200` |
| `createLatency` (G4 Warm Pool) | 25 | 0.0313 | **0.0339** | 0.0408 | 0.0485 | `FastSandboxPool` スロット専門化 |
| `pauseLatency` (G4 Warm Pool) | 25 | 0.0365 | **0.0387** | 0.0448 | 0.0477 | プール側チェックポイント休止 |
| `forkLatency` (G4 O(1) CoW Fork) | 50 | 0.0423 | **0.0447** | 0.0586 | 0.0728 | `namespaceCollisions: 0`, `siblingLeakCount: 0` |
| `ksb1RoundTripMs` (G5 Awai OS ライブ委任) | 1 | — | **254.169** | — | — | 実機 `gad` Android 17 Cuttlefish + OSDK `VALIDATE_ONLY -> VALIDATE_AND_EXECUTE`, `475` B artifact |

---

## §4. 残余スコープと誠実な未解決境界

1. **Tier 2 AIUEOS 汎用 RW チェックポイントスロット（`future`）:** `x86_64-aiueos-user-v2` の `0x221000` 汎用 RW 拡張と 512 KiB `AIUP` 再起動継続は次段タスクのまま維持する。
2. **凍結 `seed/FULL-MANIFEST` 内のコンパイラ挿入 `.kotoba.safepoints`（`future`）:** Track B では既存の凍結済みセルフホストピンと Darwin 常駐ピンを無変更に保ち、追加ランタイム経由で F2 `KRS1` を実証した。コンパイラ lowering（`seed/30-lower.kotoba` / `seed/41-a64gen.kotoba` / `seed/70-x86_64-linux.kotoba`）のピン更新を伴う統合は将来フェーズとする。
3. **ベンダー横断同一ハードウェア p95 ベンチマーク（`unknown`）:** OpenSandbox / Cloudflare Sandbox との同一ハードウェア・同一ワークロード横断 p95 比較は未計測のため `unknown` を維持する。
4. **外部 `kotoba-lang/org-babashka-nbb` スペース含むパス不具合（範囲外）:** `src/nbb/impl/deps.cljs:35-38,46`・`lib/nbb_deps.js:5:165` の未クォート `cproc/execSync` により、`Extreme SSD` のようにスペースを含むパス配下ではローカル `kbb`/`nbb` が失敗する（本リポジトリの Amu native・Babashka `bb` 経路には影響しない）。
