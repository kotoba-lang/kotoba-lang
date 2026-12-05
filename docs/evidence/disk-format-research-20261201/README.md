# Disk Format / File Format / E2EE Query / L5 PoC 実験証跡 (2026-12-01)

- Tracking: [KOTOBA-1005](https://linear.app/kotobalabs/issue/KOTOBA-1005)、親 [KOTOBA-993](https://linear.app/kotobalabs/issue/KOTOBA-993)
- 本体文書: [`docs/disk-format-filesystem-research-20261201.md`](../../disk-format-filesystem-research-20261201.md) §11
- 計測環境: [`environment.json`](environment.json)（Apple M1 Max, macOS 26.4, Node v26.0.0, Babashka v1.12.218, DuckDB v1.5.1, SQLite 3.51.0, Zstd v1.5.7, Git 2.50.1）

> **位置づけ**: すべて **hosted ローカル観測値**（開発機上の単一スレッド中心、3 回試行中央値）であり、Kotoba / Amu Native（selfhost）の資格、Android / WebView の性能、または本番 SLO ではない。未測定の項目は本体文書で `unknown` と明記している。

## 構成と再現手順

リポジトリ根から以下を順に実行する（作業一時ファイルは `.agent-output/exp-tmp/` に生成され、git 管理外）。

```sh
node docs/evidence/disk-format-research-20261201/run_e1_formats.mjs
node docs/evidence/disk-format-research-20261201/run_e2_e2ee_query.mjs
node docs/evidence/disk-format-research-20261201/run_e3_timeseries_media.mjs
node docs/evidence/disk-format-research-20261201/run_e4_l5_sdk_mcp_poc.mjs
```

| ID | 内容 | 入力 / 出力ファイル |
|---|---|---|
| **E1** | L1 ファイル形式定量比較（`.awai` / CARv2 vs JSON / CSV / SQLite / Parquet / RDF Turtle / Git Pack, N=100, 1,000, 10,000） | `run_e1_formats.mjs`, `run_e1_awai.clj` → [`e1-format-comparison.json`](e1-format-comparison.json) |
| **E2** | E2EE クライアント検索 vs 公開 SQLite B-tree 索引境界（N=1K, 10K, 50K, cold/warm/10% 暗号シャード, 1-bit 改竄負例） | `run_e2_e2ee_query.mjs` → [`e2-e2ee-query-boundary.json`](e2-e2ee-query-boundary.json) |
| **E3** | Time Series 100,000 点の 4 配置比較＋1% 範囲検索 ＆ Media Sets 16 MiB（65 ブロック）二段読み＋チャンク #32 改竄負例 | `run_e3_timeseries_media.mjs` → [`e3-timeseries-media.json`](e3-timeseries-media.json) |
| **E4** | Schema CID 起点の `.kotoba` / `.mts` / Builder・Consumer MCP 決定的生成と T1–T7 正負検証（Node 26 `.mts` 実実行含む） | `run_e4_l5_sdk_mcp_poc.mjs` → [`e4-l5-sdk-mcp-results.json`](e4-l5-sdk-mcp-results.json), [`generated/`](generated/) |

## 注意事項

- `run_e1_awai.clj` は `network-awai/awai-format`（commit `ba225f2567479db1146974dcdf20da79be9b05f1`）の `src/` を Babashka クラスパスへ渡して実行するため、同リポジトリのチェックアウトが必要。
- E2 / E3 の AEAD 測定は Node.js 組み込み `chacha20-poly1305`（12-byte IETF nonce）を使用している。WNFS 本番フォーマットは 24-byte XChaCha20-Poly1305 を用いるため、暗号プリミティブの wire 同一性ではなく、262,104 B ブロック単位の CID 検証＋AEAD 復号コストのホスト側近似として扱う。
- E1 の Parquet 計測および Git Pack 計測にはそれぞれ `duckdb` / `git` サブプロセス起動費用が含まれる。
