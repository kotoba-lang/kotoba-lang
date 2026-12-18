# Research Portfolio OSDK モデル (`kotoba.research-portfolio-osdk/v1`)

- **対象範囲**: `awai.network` および `kotoba-lang.org`（全 2 サイト・12 ピラー・44 研究テーマ）
- **観測基準日**: `2026-12-16`（Wave 1 同期: `KOTOBA-1054`, `AWAI-4479`）
- **Orca Bot Item / Handan TOC Scope**: `item:1101` / `codex:research-portfolio-oac`
- **正本 S-form SSOT**: [`lang/research-portfolio-ontology.kotoba`](../../lang/research-portfolio-ontology.kotoba)（`kotoba/oac/v1`）
- **実装形式**: 純粋 `.mts`（ゼロ `.sh`・ゼロ `.mjs`・ゼロ外部依存、Node 22/26 ネイティブ TypeScript 実行対応）

## 1. 概要とガバナンス境界

本ディレクトリは、[`lang/research-portfolio-ontology.kotoba`](../../lang/research-portfolio-ontology.kotoba) と **1:1 同型** の Palantir OSDK 整合 TypeScript モデルおよび決定論的評価器を提供する。

- **Data != Authority**: 研究テーマ・充足判定・ギャップ・OSDK アクションの宣言は、実行・公開・デプロイ・予算・適格性認証の権限を一切付与しない。`handan-deploy-policy.mts` / `KOTOBA-160` 対象の可逆な所有サイト公開（既存ルート・deploy-gate・ロールバック・ライブ検証付き）は自律実行可能（`requiresOwner: false`）として分離し、DNS/カスタムドメイン切替および独立第三者監査は `requiresOwner: true` として厳格に維持する。
- **Owned Orgs Only**: 許可された所有 GitHub 組織（`kotoba-lang`, `network-awai`, `cloud-itonami`, `com-junkawasaki`）および Kotoba Labs Linear ワークスペース（`AWAI`, `KOTOBA`, `JUN`）のみをスコープとし、外部・対象外トークンは Fail-Closed で拒否する。
- **ADR-0011 準拠**: すべての VM は Android OS（`Awai OS` / Android 17 Cuttlefish, `awai-vm-android`）を前提とする。公開ページ上に残存する旧 Linux / NixOS ゲスト VM 記述は `:retired-premise-drift` として明示的にフラグ付けし、現行アーキテクチャや `:sufficient` としては受理しない。

## 2. 7 つの Fail-Closed 不変条件

| # | OaC 不変条件コード | OSDK エラーコード | 強制内容 |
|---|---|---|---|
| 1 | `:research/no-unqualified-sufficiency` | `NO_UNQUALIFIED_SUFFICIENCY` | `:sufficient` は `qualified=true` かつ `:e3`..`:e5` の根拠を必須とし、`qualified=false` 根拠を拒否 |
| 2 | `:research/missing-theme-has-no-public-page` | `MISSING_THEME_HAS_PUBLIC_PAGE` | `:missing` テーマは公開ページおよび非空 `publicUrl` を持てない |
| 3 | `:research/sufficient-requires-defeats-disclosed` | `SUFFICIENT_MISSING_DEFEATS` | `:sufficient` テーマとその根拠は非空の `knownDefeats`（敗北・限界開示）を必須とする |
| 4 | `:research/no-retired-linux-vm-premise` | `RETIRED_LINUX_VM_PREMISE` | ADR-0011 違反の旧 Linux/NixOS VM 前提は `:retired-premise-drift` としてのみ記録し `:sufficient` を禁止 |
| 5 | `:research/scope-owned-orgs-only` | `SCOPE_OWNED_ORGS_ONLY` | 所有 4 組織・Kotoba Labs Linear 以外の組織/トークンを拒否 |
| 6 | `:research/dag-acyclic` | `DAG_CYCLE_DETECTED` | `dependsOnTheme` の循環参照および未定義参照を Kahn 法で拒否 |
| 7 | `:research/data-is-not-authority` | `DATA_IS_NOT_AUTHORITY` | 副作用アクションは `host-grant-intersection`・`receiptRequired=true`・`VALIDATE_ONLY` 併用を必須とする |

## 3. 成熟度スコア (`maturityBp`) と TOC / Dijkstra 優先順位

- **`maturityBp`（整数 `0..10000`）**:
  - `:sufficient` = `10000`
  - `:insufficient` = `:e2` `3500` / `:e1` `2000` / `:e0` `1000`（ただし `retiredPremiseDrift=true` は上限 `1500`）
  - `:missing` = `0`
- **2026-12-16 Wave 1 確定スナップショット（[`computed.json`](computed.json)）**:
  - 全体 44 テーマ: `sufficient=9`, `insufficient=20`, `missing=15`, `overallMaturityBp=3182`
  - `awai.network`（22 テーマ）: `4 / 11 / 7`, `maturityBp=3000`, `/research/` あり, `retiredPremiseDrift=0`（`network-awai-apex#421/#428/#446/#450` 反映）
  - `kotoba-lang.org`（22 テーマ）: `5 / 9 / 8`, `maturityBp=3364`, `/research/` あり（`KOTOBA-1054` Wave 1 索引追加）, `retiredPremiseDrift=0`
  - Cross-Site Bridge（12 本）: `linked=0`, `partial=6`, `disconnected=6`（`activeOrPartialBp=5000`）
  - ギャップ（22 件）: 自律実行可能 `19` 件 / `requiresOwner: true` `3` 件（Wave 1: 8 / Wave 2: 7 / Wave 3: 7）

## 4. ファイル構成と検証コマンド

- [`ontology.mts`](ontology.mts): `OsdkObjectTypeDef` / `OsdkLinkTypeDef` / `OsdkActionTypeDef` および 7 不変条件仕様
- [`portfolio-data.mts`](portfolio-data.mts): 2 サイト・12 ピラー・44 テーマ・13 根拠・21 ギャップ・12 ブリッジの一次観測データ
- [`compute.mts`](compute.mts): S-form 44/44 パリティ検査、7 不変条件検証、`maturityBp` 算出、TOC/Dijkstra ランキング、`--write` / `--check` 実行器
- [`computed.json`](computed.json): `--write` で生成される決定論的スナップショット
- [`research-portfolio.test.mts`](research-portfolio.test.mts): 正例・44/44 パリティ・8 種 Fail-Closed 負例テスト

```text
# 1. 既存コア OaC 適合性検証
bb scripts/check-ontology-as-code-conformance.bb check

# 2. Research Portfolio S-form OaC 適合性検証（正例 2 + 負例 10）
bb scripts/check-research-portfolio-oac.bb check

# 3. OSDK 決定論的評価 & computed.json ゼロドリフト検証（44/44 S-form パリティ）
node docs/research-portfolio-osdk/compute.mts --check

# 4. OSDK 正例・負例 Fail-Closed テストスイート
node --test docs/research-portfolio-osdk/research-portfolio.test.mts

# 5. スナップショット再生成（データ更新時）
node docs/research-portfolio-osdk/compute.mts --write
```

## 関連ドキュメント

- [Research Portfolio ギャップ分析レポート（2026-12-15）](../research-portfolio-gap-analysis-20261215.ja.md)
- [Kotoba OaC 仕様（`kotoba/oac/v1`）](../lang/ontology-as-code.md)
- [正本 S-form オントロジー](../../lang/research-portfolio-ontology.kotoba)
