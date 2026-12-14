# Awai ネットワークプロトコル & トランスポート比較オントロジー (`kotoba/oac/v1`)

- **Orca Bot Item / Handan TOC Scope**: `item:1103` / `codex:awai-network-protocol-oac`
- **観測基準日**: `2026-12-15`
- **正本 S-form オントロジー**: [`lang/awai-network-protocol-ontology.kotoba`](../lang/awai-network-protocol-ontology.kotoba)
- **適合性マニフェスト**: [`lang/awai-network-protocol-conformance/manifest.kotoba`](../lang/awai-network-protocol-conformance/manifest.kotoba)（正例 2 件 + Fail-Closed 負例 9 件）
- **検証チェッカー**: [`scripts/check-awai-network-protocol-oac.bb`](../scripts/check-awai-network-protocol-oac.bb)（Babashka ホステッドツール、L0 + L1 + 7 不変条件）
- **決定論的 CIDv1（オントロジー本体）**: `bafyreiaz2tt7iblanfn5gm4frrkdxmcop6n4wahdrkdioigzkglszyutde`
- **厳格 DAG-CBOR バイト長（オントロジー本体）**: `84945` bytes（宣言数 `138`、コメント・空白不変性確認済み）
- **決定論的 CIDv1（適合性マニフェスト）**: `bafyreidhqtqwccdj4b5sgjsm4v3cwbvzx5tdjwn32f7rwyehtmc7ewcbyi`（全 11 ケース）

> [!NOTE]
> 本 PR は純粋な追加変更（additive-only）であり、`network-awai-apex` 本番デプロイ前に [`lang/research-portfolio-ontology.kotoba`](../lang/research-portfolio-ontology.kotoba) 側の `awai:overlay-networking-and-privacy-transport` を公開済みへ先行変更しない。

---

## 1. スキーマ概要（`kotoba/oac/v1` 純粋 Kotoba S-form）

[`lang/pure-form.ipldsch`](../lang/pure-form.ipldsch)・[`lang/pure-form.edn`](../lang/pure-form.edn) に厳格準拠（EDN リーダタグなし・Clojure リーダマクロなし・ホスト相互運用なし）し、[`lang/ontology-as-code.kotoba`](../lang/ontology-as-code.kotoba) をインポートする。

### 1.1 互いに素な型付き CID データ型（3 種）
- `:cid/network-protocol` — `NetworkProtocol` 宣言ブロックの CIDv1（ルーティング・外部通信権限を付与しない）
- `:cid/protocol-comparison` — `ComparisonDimension` / `ProtocolCapabilityClaim` 比較評価ブロックの CIDv1
- `:cid/transport-profile` — `TransportProfile` 記述ブロックの CIDv1（ソケット開設や Green-Cross バイパス権限を付与しない）

### 1.2 クラス（7 種）
1. `:netproto/NetworkProtocol` — トランスポート／オーバーレイプロトコル（10 種）および暗号化データ／パッケージング／同期フォーマット（5 種）
2. `:netproto/TransportProfile` — ワイヤートランスポート・暗号モデル・匿名性モデル・NAT 越え・`fallback-to-direct-allowed`・Green-Cross デフォルト egress ポリシー（10 種）
3. `:netproto/ProtocolLayer` — `:transport-layer` / `:overlay-layer` と `:data-layer` を厳密分離するアーキテクチャ層（6 層）
4. `:netproto/ComparisonDimension` — 層分離・IP/メタデータ匿名性・フォールバック安全性・NAT/オフライン同期・レンジ読取効率・実証成熟度の比較軸（6 軸）
5. `:netproto/ProtocolCapabilityClaim` — 根拠ティア（`:e0`..`:e5`）・実測有無・一次ソース・敗北開示を必須とする有界主張（6 件）
6. `:netproto/ThreatBoundary` — 攻撃者モデル別の防御範囲と非防御限界（`TB01`..`TB06`、6 件）
7. `:netproto/ProtocolDefeat` — 未実測・未着地・未監査・相関攻撃限界などの必須敗北記録（`DF01`..`DF09`、9 件）

### 1.3 リレーション（7 種、n 項 Incidence `:roles` 付き）
- `:netproto/operates-at-layer`（`NetworkProtocol` → `ProtocolLayer`）
- `:netproto/uses-transport-profile`（`NetworkProtocol` → `TransportProfile`、`:data-format` には禁止）
- `:netproto/supports-data-format`（`NetworkProtocol` [transport] → `NetworkProtocol` [data-format]）
- `:netproto/has-capability-claim`（`NetworkProtocol` → `ProtocolCapabilityClaim`）
- `:netproto/bounded-by-threat`（`NetworkProtocol` → `ThreatBoundary`）
- `:netproto/discloses-defeat`（`NetworkProtocol` → `ProtocolDefeat`）
- `:netproto/compared-against`（`NetworkProtocol` → `NetworkProtocol`）

### 1.4 Kinetic ActionContracts（3 種、`Data != Authority`）

| Action | Modes | Authority Source | Receipt Required | 役割と境界 |
|---|---|---|---|---|
| `:netproto/RegisterNetworkProtocol` | `VALIDATE_ONLY`, `VALIDATE_AND_EXECUTE` | `:host-grant-intersection` | `true` | 層分離・フォールバック禁止・ADR-0011・所有組織・敗北開示を満たすプロトコル登録 |
| `:netproto/RecordTransportMeasurement` | `VALIDATE_ONLY`, `VALIDATE_AND_EXECUTE` | `:host-grant-intersection` | `true` | 型付き `:cid/evidence` と敗北開示を伴う実測記録（自動昇格や egress 開放は不可） |
| `:netproto/EvaluateProtocolComparison` | `VALIDATE_ONLY` | `:pure-no-authority` | `false` | 決定論的比較・不変条件検証のみを実行する純粋評価器（権限ゼロ） |

---

## 2. 7 つの Fail-Closed 不変条件と負例適合性テスト

| # | 不変条件コード | 強制内容 | 対応負例フィクスチャ |
|---|---|---|---|
| 1 | `:netproto/no-silent-hidden-to-direct-fallback` | 秘匿プロファイル（`:onion-multi-hop`, `:garlic-multi-hop`, `:layer/hidden-anonymity-overlay`）は `:fallback-to-direct-allowed false` と `:fail-closed-no-direct-fallback` を必須とし、直接クリアネットへのサイレント降格を拒否 | `negative/hidden_to_direct_fallback.kotoba` |
| 2 | `:netproto/wnfs-is-data-layer-not-transport` | WNFS 0.3.0（CARv1 / CARv2 `0x0401`）・`awai-graph-v1`・`snapshot/v2`・DNA 同期は `:protocol-role :data-format` かつ `:layer-kind :data-layer` に固定し、`:transport-profile-ref` やトランスポート誤分類を拒否 | `negative/wnfs_classified_as_transport.kotoba` |
| 3 | `:netproto/no-unmeasured-empirical-claim` | `:e3`..`:e5` の主張は `:empirical-measured true`・非空 `:measurement-source`・非未着地／非シミュレーション状態を必須とし、未実測プロトコル（Tor/QUIC/HTTPS/Kekkai 等）の `:e3+` 詐称を拒否 | `negative/unmeasured_empirical_claim.kotoba` |
| 4 | `:netproto/defeats-required` | すべての `NetworkProtocol` に非空 `:defeat-refs` + `:known-defeats`、すべての `ProtocolCapabilityClaim` に非空 `:known-defeats` を必須化 | `negative/missing_defeats.kotoba` |
| 5 | `:netproto/no-retired-linux-vm-premise` | ADR-0011 に従い VM 前提は `:awai-vm-android`（Android OS / Cuttlefish）または `:not-applicable` のみ許可し、廃止済み Linux/NixOS ゲスト VM 前提を拒否 | `negative/retired_linux_vm_premise.kotoba` |
| 6 | `:netproto/scope-owned-orgs-only` | `:owning-repos` は所有 4 組織（`kotoba-lang`, `network-awai`, `cloud-itonami`, `com-junkawasaki`）、`:linear-refs` は Kotoba Labs（`AWAI`, `KOTOBA`, `JUN`）のみ許可し、対象外トークンを拒否 | `negative/scope_unowned_org.kotoba` |
| 7 | `:netproto/data-is-not-authority` | 副作用アクションは `:host-grant-intersection`・`:receipt-required true`・非空 `:capabilities`・`:validate-only` 併用を必須とし、CID 所持からの権限発行（`:cid-possession`）を拒否 | `negative/authority_mint_from_cid.kotoba` |

上記に加え、L0/L1 コア境界として `:oac/cid-kind-conflation`（`negative/cid_kind_conflation.kotoba`）と `:oac/non-pure-form-syntax`（`negative/non_pure_form_syntax.kotoba`）を含め、**負例 9 件すべてが互いに異なる拒否コード**を検証する。

---

## 3. 比較サマリー：暗号化データ層 vs トランスポート／オーバーレイ層

### 3.1 トランスポート／オーバーレイプロトコル（10 種 — すべて未実測 `:e0`）

| プロトコル | 層 | 匿名性モデル | 実装状態 | 根拠ティア | 主な特徴と限界 |
|---|---|---|---|---|---|
| Awai v0.1 `public-web` | Public Transport | `:none` | `:proposed` | `:e0` | Trustless HTTP / 公開配信。IP・レンジ取得パターン露出、A1/A2 未実装 |
| Awai v0.1 `direct` | Public Transport | `:none` | `:proposed` | `:e0` | 直接 P2P 低遅延。IP 露出、Murakumo QUIC アダプタ未着地、A1/A2 未実装 |
| Awai v0.1 `hidden-interactive` | Hidden Overlay | `:onion-multi-hop` | `:proposed` | `:e0` | 対話型秘匿プロファイル。直接フォールバック禁止（Fail-Closed）、GPA 相関限界 |
| Awai v0.1 `hidden-async` | Hidden Overlay | `:onion-multi-hop` | `:proposed` | `:e0` | 非同期ストア＆フォワード秘匿。直接フォールバック禁止、カバートラフィック未実測 |
| Kekkai | Private Overlay | `:relay-mediated` | `:prototype` | `:e0` | Noise IK + 署名済み netmap + 人間承認 G2 + DERP 風リレー。リレー／netmap に IP 露出 |
| HTTPS (`HTTP/2 & HTTP/3 / TLS 1.3`) | Public Transport | `:none` | `:external-reference` | `:e0` | 汎用 Web 基準・CARv2 レンジ読取親和。IP/SNI 匿名性ゼロ |
| QUIC (`RFC 9000`) & Murakumo Seam | Public Transport | `:none` | `:unlanded-seam` | `:e0` | UDP 多重化基準 + 未着地 Murakumo QUIC/Noise 接続点（`ADR-2607023100`） |
| Tor (`v3 Onion Service`) | Hidden Overlay | `:onion-multi-hop` | `:external-reference` | `:e0` | 成熟した 6 ホップランデブー秘匿。Fail-Closed 必須、GPA 相関限界 |
| I2P (`Garlic Routing`) | Hidden Overlay | `:garlic-multi-hop` | `:candidate` | `:e0` | 後継秘匿候補（単方向トンネル＋ガーリック束ね）。Fail-Closed 必須、未実測 |
| libp2p / IPFS (`Bitswap + GossipSub + Public DHT`) | P2P Content Routing | `:public-dht` | `:external-reference` | `:e0` | コンテンツルーティング P2P。Public DHT・wantlist で IP と CID 関心メタデータが漏洩 |

### 3.2 暗号化データ／パッケージング／同期フォーマット（5 種 — 厳密に `:data-layer`）

| フォーマット | 層 | 実装状態 | 根拠ティア | 実測有無 | 主な位置づけと限界 |
|---|---|---|---|---|---|
| WNFS 0.3.0 CARv1（`awai-fs`） | Encrypted Data Packaging | `:measured-library` | `:e3` | `true` | 逐次 CARv1 基準。内蔵バイトオフセット索引なし、現行 `app-drive` 未切替 |
| WNFS 0.3.0 CARv2 `0x0401`（`awai-fs#49/#50`） | Encrypted Data Packaging | `:measured-library` | `:e4` | `true` | 10k ファイル / 30k タグ / 29,970 リンク実測。任意のレンジ対応トランスポート上で搬送可能 |
| `awai-graph-v1`（単一所有者暗号化 B+ 木） | Encrypted Data Packaging | `:prototype` | `:e1` | `false` | 単一所有者グラフ索引レイアウト。複数ユーザー／エージェント共有（`AWAI-2815`）未対応 |
| Yataverse `snapshot/v2`（Selective Prolly + Column DAG + Paged CSR + Per-Page Zstd/AEAD over CARv2 `0x0401`） | Encrypted Data Packaging | `:measured-library` | `:e4` | `true` | ローカル 6-Arm + Backblaze B2 WAN 実測（100k entities / 1.412M datoms / 126.78 MiB、Zstd `-79.66%`、AEAD 復号率 `0.14%`） |
| DNA 3-message 単調同期（`heads`/`want`/`entries`, `ADR-0004`） | Encrypted Data Sync | `:simulation-only` | `:e2` | `false` | シミュレーション検証のみ（`:e2`）。実 WAN・パケットロス・敵対ピア未実測、搬送層のメタデータ特性を継承 |

---

## 4. 明示された敗北・限界（`DF01`..`DF09`）

1. **`DF01` 未実測トランスポート（`e0`）**: Tor / I2P / QUIC / HTTPS / Kekkai / libp2p / Awai v0.1 を横断する再現可能なトランスポート実測ベンチマークは未実施であり、10 プロトコルすべてを `:e0` に留める。
2. **`DF02` Murakumo QUIC/Noise アダプタ未着地**: `ADR-2607023100` の Murakumo QUIC/Noise オーバーレイアダプタ接続点は未着地であり、出荷済みトランスポートとして主張しない。
3. **`DF03` Awai `v0.1` の `proposed` 状態**: Awai v0.1 は提案段階であり、A1/A2 マイルストーン未実装かつスラッシング無効である。
4. **`DF04` 稼働中 `app-drive` の `owner-store` `object-v2` 継続**: 稼働中の `app-drive` は依然として `owner-store` `object-v2` で動作しており、WNFS CARv2 `0x0401` / `awai-graph-v1` / `snapshot/v2` への本番切替は未完了である。
5. **`DF05` DNA 同期のシミュレーション限定**: `ADR-0004` の DNA 3-message 単調同期（`heads`/`want`/`entries`）はシミュレーション検証のみ（`:e2`）で、実ネットワーク測定が存在しない。
6. **`DF06` グローバル受動攻撃者（GPA）による相関攻撃限界**: 低遅延オニオン／ガーリック／リレー網（Tor v3, I2P, `hidden-interactive`, Kekkai）は GPA によるエンドツーエンドの時刻・流量相関攻撃を防御できず、`hidden-async` も検証済みカバートラフィックを持たない。
7. **`DF07` 直接 IP・SNI・Public DHT メタデータ露出**: `public-web`, `direct`, HTTPS, QUIC, libp2p/IPFS（Bitswap + GossipSub + Public DHT）はクライアント IP や要求 CID メタデータを観測者へ露出する。
8. **`DF08` 第三者暗号監査・マルチユーザー共有未完了**: すべての暗号化データフォーマットについて第三者暗号監査は未実施であり、複数ユーザー／エージェント共有（`AWAI-2815`）および書き込みクラッシュ耐性マトリクスも進行中である。
9. **`DF09` ADR-0011 Android OS VM 境界と降格回帰テスト未着地**: VM 実行および Green-Cross（`ADR-2608130100`）デフォルト egress-off 隔離は厳格に **ADR-0011 Android OS（`Awai OS` / Android 17 Cuttlefish, `awai-vm-android`）** を前提とし、旧 Linux/NixOS ゲスト VM 前提を一切排除する。一方、秘匿回線失敗時のゼロ平文パケット漏洩を自動検証する Cuttlefish パケットキャプチャ回帰テストは未着地である。

---

## 5. 検証コマンド

```text
# 1. コア OaC 適合性検証
bb scripts/check-ontology-as-code-conformance.bb check

# 2. Research Portfolio OaC 適合性検証
bb scripts/check-research-portfolio-oac.bb check

# 3. Awai Network Protocol OaC 適合性検証（L0 + L1 + 7 不変条件 + 正例 2 / 負例 9）
bb scripts/check-awai-network-protocol-oac.bb check

# 4. Research Portfolio OSDK ゼロドリフト検証
node docs/research-portfolio-osdk/compute.mts --check

# 5. Native typed チェック（.github/workflows/native-typed.yml 同一コマンド）
PYTHONDONTWRITEBYTECODE=1 python3 -I scripts/native_check.py --work /tmp/native-typed-netproto-check
```
