# Disk Format / Filesystem 比較 research — Awai / Kotoba Disk Format の位置付け

- Status: **research**（2026-12-01）。設計の正本ではない。実装・性能・耐久性・本番資格の主張をしない。測定していない値は `unknown` と書く。
- Tracking: [KOTOBA-1001](https://linear.app/kotobalabs/issue/KOTOBA-1001)、親 [KOTOBA-993](https://linear.app/kotobalabs/issue/KOTOBA-993)（Kotoba FS / Kotoba Disk Format 正本 spec）。親計画 [KOTOBA-992](https://linear.app/kotobalabs/issue/KOTOBA-992)。追補 §8 は [KOTOBA-1002](https://linear.app/kotobalabs/issue/KOTOBA-1002)。追補 §9 は [KOTOBA-1003](https://linear.app/kotobalabs/issue/KOTOBA-1003)。追補 §10 は [KOTOBA-1004](https://linear.app/kotobalabs/issue/KOTOBA-1004)。追補 §11 は [KOTOBA-1005](https://linear.app/kotobalabs/issue/KOTOBA-1005)。
- 入力: Awai 側の設計 [AWAI-3111](https://linear.app/kotobalabs/issue/AWAI-3111) / [AWAI-4107](https://linear.app/kotobalabs/issue/AWAI-4107) / [AWAI-4118](https://linear.app/kotobalabs/issue/AWAI-4118) / [AWAI-4142](https://linear.app/kotobalabs/issue/AWAI-4142)、Kotoba 側の先行ドラフト [kotoba#1375](https://github.com/kotoba-lang/kotoba/pull/1375)、Awai Format（`network-awai/awai-format` `specs/awai-file-format.md` / `docs/awai-fs-format-views.md` / `docs/awai-fs-ipld-domain-views.md`）、Ayatori（`kotoba-lang/kotoba` `lib/kotoba.ayatori`、`ADR-2608300200` / `ADR-2809041500`）、`awai-fs`（`network-awai/awai-fs` WNFS 0.3.0）、Palantir Foundry OSDK / MCP（OMCP・PMCP） / SuperRepo（`.mts`） / Media Sets / Time Series 一次資料（2026-12-01 取得）、ローカル実証証跡 [`docs/evidence/disk-format-research-20261201/`](evidence/disk-format-research-20261201/README.md)。
- 目的: 「disk format も設計しているはず」という問いに対し、一般の disk format / filesystem と Awai / Kotoba Disk Format を同じ軸で比べ、KOTOBA-993 の正本 spec が引き継ぐべき点と、引き継いではいけない点を分ける。

## 1. 用語 — 4つの層を混ぜない

この文書では次の4層で比べる。層を混ぜた比較（例: ext4 と `.awai` を直接比べる）はしない。

| 層 | 決めること | 代表例 |
|---|---|---|
| L1 文書・交換 format | 意味と交換 bytes。CID が識別する | Awai Format (`.awai` / CARv2)、IPLD DAG-CBOR、Git object |
| L2 論理 filesystem / 名前空間 | 名前・権限・履歴・検索の意味 | Awai FS / WNFS、Kotobase datom、POSIX 名前空間 |
| L3 Disk Format | 1ノード内で block をどの記録・順序で永続化するか | Awai Disk Format v1/v2/raw、ext4 on-disk、BlueStore layout |
| L4 Disk System / 運用 | 確定・回復・配置・scrub・GC・公開をどう動かすか | fsync 順序、CRUSH 配置、GC、NBD 公開 |

Awai の保存はこの4層に分かれる（[awai-disk-format.md](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-disk-format.md) §1）。Kotoba Disk Format は L3/L4 であり、L1 の CID や L2 の検索意味を再定義しない。

## 2. 比較の軸（8つ）

| # | 軸 | 見ること |
|---|---|---|
| A1 | identity | 名前・パス・inode か、内容ハッシュ (CID) か。物理位置が identity に混ざるか |
| A2 | on-disk layout | in-place 更新か、CoW か、追記 (log / segment) か。allocator を誰が持つか |
| A3 | 索引・検索 | 名前 lookup、block lookup (CID→位置)、内容検索の3つを分ける。索引は正本か派生か |
| A4 | crash consistency | journal / CoW 原子切替 / WAL frame 鎖。応答 (ack) の時点で何が永続か |
| A5 | 暗号化 | 誰の鍵で、どの層で守るか。保存ノードが平文を見られるか |
| A6 | snapshot / clone | 共有の単位と、clone 後に鍵・nonce が分かれるか |
| A7 | 分散 | 複数ノードの配置・修復・fencing を format が持つか、上位が持つか |
| A8 | GC / scrub / 書込み増幅 | 死んだ領域の回収、全体検証、1回の書込みが何倍の書込みになるか |

## 3. 対象ごとの要約

### 3.1 カーネル filesystem（L3+L4 を1つで持つ）

| 対象 | A1 identity | A2 layout | A4 確定 | A6 snapshot |
|---|---|---|---|---|
| ext4 | inode 番号＋パス | in-place＋extent、jbd2 journal | journal commit 後に ack | なし（LVM 等の別層） |
| XFS | inode 番号＋パス | in-place、B+tree 配置 | log (journal) | なし（reflink は共有） |
| btrfs | subvolume＋パス | CoW B-tree、全て checksum | CoW の root 切替 | subvolume snapshot が中核 |
| ZFS | dataset＋パス | CoW、transactional、pool 統合 | uberblock 切替が確定点 | snapshot / clone が中核 |
| APFS | volume＋パス | CoW、clone 共有 | CoW checkpoint | snapshot / clone が中核 |
| F2FS | inode＋パス | log-structured、flash 向け GC | roll-forward 回復 | なし |

出典: ext4 は [kernel.org ext4 journal](https://www.kernel.org/doc/html/latest/filesystems/ext4/journal.html)、btrfs は [Btrfs design](https://btrfs.readthedocs.io/en/latest/dev/dev-btrfs-design.html)（CoW B-tree、checksum tree、snapshot は root 共有）。

読み取れること:

- カーネル FS は A1 が全て位置・名前ベースで、内容同一性を持たない。同じ内容の2ファイルは無関係な inode になる。Awai / Kotoba が CID を identity にする点は、ここが根本的に違う。
- crash consistency は journal 型 (ext4/XFS) と CoW 型 (btrfs/ZFS/APFS) に大別できる。Awai Disk Format v2 の「WAL frame 鎖＋group commit」は journal 型に近く、raw の checkpoint の輪＋slot 切替は CoW 型に近い。両方を1つの format に持つ設計であり、どちらの系譜かで負例が変わることを spec に書く必要がある。
- snapshot を中核に持つ FS (btrfs/ZFS/APFS) は、CoW で「古い root を残す」ことが snapshot そのものになる。Awai の A/B root slot と checkpoint の輪は同じ発想だが、世代管理と TRIM の規則 (参照が全 ring から消えてから) は Awai 独自に固定が要る。

### 3.2 オブジェクト / ブロックストア（L3 のみ、名前空間を持たない）

| 対象 | A2 layout | A3 索引 | 備考 |
|---|---|---|---|
| Ceph BlueStore | raw block device を直接管理、metadata は RocksDB (LSM) | object 名→block 位置は RocksDB | FS を作らず raw を使う判断の代表例 |
| Git packfile | 追記 pack＋delta、`.idx` は派生 | object hash→offset は `.idx` (派生) | 内容アドレス＋派生 index の最小例 |
| RocksDB 等 LSM | 追記 SSTable＋compaction | MemTable / block index | 書込み増幅は compaction が決める |

出典: BlueStore は [Ceph storage devices](https://docs.ceph.com/en/reef/rados/configuration/storage-devices/)（raw device 直接管理、RocksDB で object→位置を管理）。

読み取れること:

- BlueStore は「カーネル FS を作らないが、raw device は直接使う」という Awai の raw container と同じ判断を先にしている。違いは、BlueStore は metadata DB (RocksDB) を正本の一部に含めるが、Awai Disk Format は index を「捨てて作り直せる派生」に限定する (D6)。この差は scrub / index 再構築時間の測定で裏付ける必要があり、現時点は `unknown`。
- Git pack は「不変 pack＋派生 `.idx`」という Awai の Pack＋`cidx` と同型の最小先例である。delta 圧縮を Awai が持たない点だけが違う。

### 3.3 内容アドレス / IPLD 系（L1+L2、L3 は借りる）

| 対象 | A1 | A5 暗号 | A3 検索 | L3 の扱い |
|---|---|---|---|---|
| IPFS UnixFS / CAR | CID (DAG-PB / raw) | なし (平文が前提) | 名前は IPNS 等の別層 | ローカル FS に block を置く、形式は決めない |
| WNFS | CID、private forest root | 中核 (XChaCha、ratchet、HAMT) | 復号した client の中だけ | CAR で運ぶ、disk 形式は決めない |
| Tahoe-LAFS | capability (暗号化された参照) | 中核 (client 暗号＋erasure) | client の中だけ | サーバは暗号文 shard を置くだけ |
| JuiceFS | パス (POSIX) | 任意 (基盤に委任) | metadata engine (SQL/Redis 等) | object storage に chunk を置く |

読み取れること:

- IPLD 系は L1/L2 を決めても L3 を決めないものが大半で、「IPLD ベースだから disk storage として検索可能」という主張はこの層だけでは成り立たない。Awai が Disk Format (L3) を別に設計したのは、この空白を埋める作業として位置付けられる。
- WNFS と Tahoe は「保存側は暗号文だけ、検索は client」という分離で一致する。Awai FS の private query も同じ分離 ([awai-fs format-views](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-fs-format-views.md) §7) であり、Disk Format の `closure/` 保護域 (namespace closure は退避しない) は、この分離を disk 側で支える仕組みである。

## 4. Awai / Kotoba Disk Format の位置

### 4.1 実装済み v1 (hosted-file)

`awaivol.cljc` + `node_store.cljc` が実装し、範囲は [VOLUME.md](https://github.com/network-awai/network-awai-apex/blob/main/oracle/awai-fs-format/v1/VOLUME.md) が定める。A/B root slot、SHA-256 名の不変管理記録、indexless CARv2 Pack (上限 16 MiB)、取引ごとの checkpoint、Pack→WAL→checkpoint→root の fsync 順序。比較の言葉では「Git pack 型の不変 pack＋journal 型の確定」を既存 FS の上に載せた形で、allocator は ext4/APFS 等に借りている。

### 4.2 v2 案 (hosted-file、§4)

`AWAI-DISK` ラベル (UUID/lineage/profile)、WAL frame の digest 鎖＋group commit、open segment→Pack 封、派生 index `cidx` (CID→位置)、writer epoch＋lease の fencing、Local-Meta (既定) と Portable-USB v3 (暗号化 container) の2 profile。索引は3種に分かれる: 名前は L2 (WNFS/Kotobase)、block lookup は `cidx` (派生)、内容検索は client / Kotobase の datom 索引であり、disk 層は内容検索を持たない。

### 4.3 raw container 案 (§14–§16、R0/R1)

installer が一度だけ割り当てた区画を自前 allocator で使う。4 KiB record を原子単位とし各 unit を digest/AEAD で覆う、label を両端に置く、FLUSH/FUA の順序、checkpoint の輪、未封 extent の封、応答の3語 (local-durable / intent-durable / policy-satisfied)。bytes は [raw-v1 SPEC](https://github.com/network-awai/network-awai-apex/blob/main/oracle/awai-disk-format/raw-v1/SPEC.md) と golden corpus で固定され、R1 参照実装 ([PR #377](https://github.com/network-awai/network-awai-apex/pull/377)) まで進んでいる。製品の既定ではない。

### 4.4 索引方式の決定 — Prolly tree を採らない理由 (R2)

Kotoba 側の従来方針は Prolly Tree (内容で境界が決まる B-tree) だったが、raw の object の地図については [R2 設計](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-disk-format-r2-design.md) が copy-on-write B+tree を採り、Prolly を退けた。理由は「node が物理位置と session を持つため、同じ内容なら同じ木になる利点が出ず、同じ上限では平均の詰まりが約43%で、8 GiB で段が1つ増える」という計算である。これは Prolly 自体の否定ではなく、置く層の違いである: 論理 manifest (L2、内容だけで決まる) では Prolly の利点が残り、物理地図 (L3、位置と session を含む) では残らない。KOTOBA-993 の spec では、この層の区別を索引の決定として明記すべきである。

## 5. 横断の所見（KOTOBA-993 への入力）

1. **identity の分離は Awai の新規性であり、弱点でもある。** カーネル FS は位置、IPLD 系は内容を identity にする。Awai Disk Format D3 は「block CID / 容器 digest / 物理位置」を混ぜないとし、再梱包で CID を変えない。このため disk 層の索引 (`cidx`、ブロック表) は全て派生にでき、index 破損で data を失わない。一方で、正本の鎖 (root→checkpoint→WAL→Pack) の検証費用と index 再構築時間が受入の測定項目になる。現時点の再構築時間は `unknown`。
2. **確定の語を FS の系譜ごとに分ける。** journal 型 (ext4) の ack は「journal に書いた」、CoW 型 (ZFS) の ack は「新 root が有効になった」、LSM 型の ack は「WAL が fsync した」。Awai の応答3語はこの区別を分散まで広げたもので、hosted-file は local-durable、raw の未封 extent は intent-durable と使い分ける。spec では、どの ack がどの系譜の何に対応するかを表で固定し、混ぜた実装を負例にすべきである。
3. **暗号化は3層を混同しない。** OS の disk 暗号 (LUKS/FBE/FileVault)、Awai raw/Portable-USB の container 暗号、block の E2EE は守る相手が違う (端末盗難 / 可搬媒体の紛失 / 保存先不信)。「ディスクが暗号化されているから pin 先でも安全」という主張は3層を混ぜた誤りであり、D8 がこれを形式の段階で分けている点は、カーネル FS の fscrypt (ファイル単位暗号) とも、WNFS の E2EE とも違う Awai の決定として spec に残す価値がある。
4. **検索可能は disk 層の性質ではない。** カーネル FS の directory 索引は名前 lookup であり内容検索ではない。Awai/Kotoba でも、名前は WNFS の HAMT、内容は Kotobase の datom 5-index (EAVT/AEVT/AVET/VAET/TEA) と Datalog、物理は `cidx` と分かれる。「検索可能な disk storage」という表現は、この3つが揃った系全体の性質としてだけ使うべきで、Disk Format 単体の受入条件に内容検索を入れてはいけない。
5. **書込み増幅の比較軸を先に固定する。** v2 は segment と Pack に2回書くため約2倍、CoW FS は root までの経路分、LSM は compaction 分が増幅になる。代案「小さい Pack に直接書く」との選択は AWAI-532 の測定行列で決める設計であり、Kotoba 側も同じ corpus・同じ機器で比べるまでは既定を主張しない。現時点の増幅の実測は `unknown`。
6. **raw は BlueStore と同じ判断だが、同じ結論ではない。** raw device を直接使う点は BlueStore の先例が支えるが、metadata を RocksDB に置く BlueStore と、派生 index に限定する Awai では、index 再構築と scrub の費用構造が違う。Kotoba が AIUEOS で raw-block を扱う場合 (K2 の分離) も、この差を測定なしに同一視しない。
7. **hosted-first は後退ではない。** ext4/f2fs/APFS の allocator・journal・TRIM・不良セクタ処理を借りる hosted-file が既定で、raw は測定と受入 (DF/R の門) を通るまで既定にしない、という D1 の併存は、ZFS/BlueStore のように全てを自前にする系譜と比べた意識的な選択である。[kotoba#1375](https://github.com/kotoba-lang/kotoba/pull/1375) の Q3「hosted profile で足りるか、独立 format が要るか」は、この research では「L3 は hosted を正とし、raw は R6 (`/data` 置換) の仮説として門の後ろに置く」と読むのが、既存の決定 (D1、§17) と矛盾しない。

## 6. 未測定・未決定（research が埋めていないこと）

- v2 の group commit、raw の FLUSH/FUA、媒体別 (NVMe/SATA/HDD/USB) の性能と電源断試験: 全て `unknown`。Awai 側の受入表 (AWAI-4118 の負例17件＋R3暗号) もほぼ全件が未測定のままである。
- AEAD の選択 (AES-256-GCM-SIV か XChaCha20-Poly1305)、外部暗号レビュー、keyslot の生命周期: R0 で固定する前であり、この research は選択をしない。
- Kotobase の datom 5-index と Prolly の native (Kotoba/Amu selfhost) 適合: KOTOBA-993/994/995/996 の範囲で、本書は比較の入力に留める。
- 数値の上限 (Pack 16 MiB、record 4 KiB、ブロック 4 MiB 等) は全て仮置きであり、比較表の順位を数値で主張しない。

## 7. 参照

### Awai / Kotoba の正本・ドラフト

- [Awai Disk Format / Disk System](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-disk-format.md)（AWAI-3111/4107/4118/4142、設計ドラフト）
- [Awai FS storage architecture](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-fs-storage-architecture.md)（分散 CAS 基盤、Ceph 対応表）
- [raw container R0 SPEC](https://github.com/network-awai/network-awai-apex/blob/main/oracle/awai-disk-format/raw-v1/SPEC.md) と golden corpus、[R2 設計](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-disk-format-r2-design.md)（Prolly vs B+tree の計算）
- [Otehon volume v1 VOLUME.md](https://github.com/network-awai/network-awai-apex/blob/main/oracle/awai-fs-format/v1/VOLUME.md)、[awai-fs README](https://github.com/network-awai/awai-fs/blob/main/README.md)（WNFS 実装範囲と未資格の境界）
- [kotoba#1375 ADR draft](https://github.com/kotoba-lang/kotoba/pull/1375)（hosted profile、K1–K5、Q1–Q7。本書はその Q3 への入力）

### 外部の一次資料

- ext4: [The Linux Kernel — ext4 journal (jbd2)](https://www.kernel.org/doc/html/latest/filesystems/ext4/journal.html)
- btrfs: [Btrfs design](https://btrfs.readthedocs.io/en/latest/dev/dev-btrfs-design.html)（CoW B-tree、checksum、snapshot）
- Ceph BlueStore: [Storage Devices — Ceph Documentation](https://docs.ceph.com/en/reef/rados/configuration/storage-devices/)（raw device、RocksDB metadata）
- IPLD: [IPLD specifications](https://ipld.io/specs/)（DAG-CBOR、Selectors、CAR、ADL/HAMT/FBL）、[UnixFS](https://specs.ipfs.tech/unixfs/)
- WNFS: [wnfs-wg/spec](https://github.com/wnfs-wg/spec)（private forest、HAMT、ratchet。本書の実装 profile は awai-fs の `source-lock.json` が固定する revision に従う）

ZFS / APFS / F2FS / XFS / JuiceFS / Tahoe-LAFS の各行は、各プロジェクトの公開設計資料に基づく要約であり、個別の出典 URL は KOTOBA-993 の spec 化の際に版を固定して足す。本書の段階では、順位付けや性能の数値主張には使わない。

## 8. 追補 — Palantir Foundry Ontology SDK を L5 として読む（KOTOBA-1002）

一次資料: [Ontology SDK (OSDK) Overview](https://www.palantir.com/docs/foundry/ontology-sdk/overview/) と [Ontology Overview](https://www.palantir.com/docs/foundry/ontology/overview/)（いずれも 2026-12-01 取得）。Foundry は製品であり仕様の正本ではないため、本節は設計パターンの比較としてだけ使う。SDK の生成物や性能は未検証で `unknown`。

### 8.1 OSDK が実際に提供するもの

- **Ontology は運用層である。** 統合済み dataset / table / model の上に、現実の対象に対応する object・property・link の意味要素 (semantic) と、action・function・動的 security の運動要素 (kinetic) を置き、digital twin として扱う。
- **OSDK は Ontology から生成される型安全な client である。** TypeScript (npm) / Python (pip/Conda) / Java (Maven) / OpenAPI (他言語) があり、生成される型と関数は「利用者に関係する Ontology の subset」だけから作られる。editor 上で property 名や説明をそのまま探索できる。
- **書き戻しは action 経由である。** 読みは Object Set の query、書きは action type の適用として型付けされ、function が任意の複雑さの業務 logic を担う。生の table 更新を client に開放しない。
- **governance は読みの時点で効く。** row/column の access control、restricted view、object/property security policy が、OSDK 経由の読みを権限のない data に届かせない。ただし OSDK の応答 payload の先の下流保護は marking 等の別機構が要る、と一次資料自身が注意する。
- **Ontology-as-code と生成の反復。** Ontology を UI でなく code で定義する場合は SuperRepo で object/link/action と function と frontend を1つの repo に置き、OSDK をローカル生成して定義変更のたびに再生成する。中央で管理される Ontology と、利用側の subset 生成の分離が中核である。
- **変更の購読。** TypeScript OSDK の subscription と WebSocket 購読で Ontology の変更を受け取る。永続化の ack とは別の、変更通知の面である。

### 8.2 Awai / Kotoba への写像（同一視しない）

| Foundry の概念 | 役割 | Kotoba / Awai の対応候補 | 差異（同一視できない点） |
|---|---|---|---|
| Object type / Property | 意味の型と項目 | Kotoba Form / IPLD Schema、datom の attribute | Kotoba は CID で版を識別する。Foundry の型は中央 Ontology の版管理に乗る |
| Link type | object 間の関係 | datom (EAV) の参照、IPLD Link (tag-42) | Foundry の link は意味関係、IPLD Link は bytes の参照。層が違う |
| Interface | 共通の形を持つ型の多態 | Form の共通 shape、protocol | 対応は概念のみ。wire の互換を主張しない |
| Action type | 検証付きの書き戻し | Awai の commit 取引、WAL ack (local-durable 等) | Foundry の action は業務検証、Awai の ack は永続化の語。両方を1つの取引境界で束ねる設計が要る |
| Function | 業務 logic | Kotoba の純粋関数、DefCID で識別 | Foundry は server 実行が前提。Kotoba は capability と来歴 (DefCID) を分ける |
| Object Set / query | 型付きの集合問い合わせ | Kotobase Datalog、datom 5-index の走査 | Foundry は backend が索引を持つ。Kotoba の private query は client 復号が前提で、索引を保存側に渡せない |
| Governance (row/column, marking) | 読みの時点で権限で絞る | dango capability、E2EE、操作別同意 | Foundry は中央の policy が絞る。Awai は保存ノードに鍵を渡さず、絞る主体が client になる |
| OSDK 生成 (subset) | 利用側の型生成 | Form/IPLD Schema からの `.kotoba` 型・client 生成 | Kotoba に同等の生成系は未実装。`unknown` |
| Subscription | 変更通知 | signed commit / frontier の通知 | 通知は正本の選択ではない (storage architecture の原則と同じ) |

### 8.3 この研究への進展 — L5 を層に足す

§1 の4層に、第5層を足して読むのが本追補の結論である。

| 層 | 決めること | Foundry での対応 | Kotoba / Awai での対応 |
|---|---|---|---|
| L5 Ontology / 意味 SDK | 型・関係・action・権限で絞った読み書きを、利用言語の型として生成する | Ontology + OSDK | Form / IPLD Schema + datom/Datalog + dango から生成する client (未実装) |

進展の要点は3つに絞る。

1. **OSDK は disk format の代替ではない。** OSDK は L5 の生成パターンであり、L3 の on-disk layout、FLUSH 順序、allocator には触れない。したがって「Ontology があるから disk storage の検索性が解ける」という主張は、§5-4 と同じ混同である。Object Set の query が速いかどうかは、その下の索引 (Foundry では backend の索引、Kotoba では datom 5-index と `cidx`) が決める。
2. **取り込む価値があるのは生成と取引境界の2点である。** (a) schema の subset から利用言語の型を生成し、未知の型や権限外の項目を生成時点で落とすこと。(b) 書きを action のような名前付き取引に限定し、その ack を §5-2 の永続化の語 (local-durable 等) と分けて二段で返すこと。この2点は KOTOBA-993 の spec で、Kotoba 固有契約として検討する価値がある。Foundry の中央集権的な backend、location ベースの identity、平文を backend が持てる前提は取り込まない。
3. **governance の効く位置が逆である。** Foundry は backend が読みを絞るので、保存側が平文と policy を両方持つ。Awai は保存側に鍵を渡さないため、同じ「権限で絞った読み」を client 側の復号と検証で実現するしかない。OSDK の「応答の先は marking が要る」という注意は、Awai では「export した平文の回収は保証しない」という既存の注意と同型であり、L5 の spec ではこの限界を生成 SDK の契約に明記すべきである。

### 8.4 次の研究課題（未着手）

- Form / IPLD Schema の subset から `.kotoba` の型と client を生成する最小実験と、生成物が CID / DefCID の版とどう結び付くかの固定。現時点は `unknown`。
- action 相当の取引で、業務検証の失敗と永続化の失敗 (intent-durable のまま封に失敗する等) を分けて返す負例の設計。
- private な Object Set 相当の query で、索引を client のみに置いた場合の走査費用と、公開 data で保存側索引を使う場合の境界の測定。いずれも未測定。

出典の版: 上記2つの Palantir docs は取得日 2026-12-01 の内容に基づく。製品文書は予告なく変わるため、KOTOBA-993 の spec 化では取得日と URL を証跡として再固定する。

## 9. 追補 — L1 ファイル形式比較・Ayatori クエリ統合・5 層実現ロードマップ（KOTOBA-1003）

本節は、§1–§8 のうち L3/L4（Disk Format / Disk System）および L5（Ontology SDK）の分析を受け、上位の「**分散・暗号化・IPLD ベースの形式を Ayatori でクエリ可能にし、任意フォーマットのグラフ／オントロジー検索・フォルダ管理・データ管理・分散保存を統合する**」という構想について、(1) 5 層統合モデルと 5 つの Identity 分離、(2) L1 ファイル・データ交換フォーマットとの比較、(3) 外部グラフ DB / オントロジー基盤との比較補完、(4) Ayatori クエリプレーンの現在地と統合境界、(5) 実現ロードマップを整理する。本節も research であり、未実装の経路や未測定の性能を実装済み・検証済みとして主張しない。

### 9.1 5 層統合モデル（L1〜L5）と 5 つの Identity 分離

§5-4 と §8.3 のとおり、「任意フォーマットのグラフ・オントロジー検索」と「暗号化・分散保存」の両立は L3（Disk Format）単体の機能ではなく、クライアント側の信頼境界と保存側のゼロトラスト境界を分けた **L1〜L5 の結合** によって成立する。

```mermaid
flowchart TB
    subgraph CLIENT["Client 側信頼領域 (鍵・平文・意味解釈を保持)"]
        L5["L5: Ontology SDK / 型安全 Client (未実装)"]
        AY["Ayatori: Datalog・SPARQL・Cypher Query (G3 未接続)"]
        L1["L1: .awai Projection Codec & Staging (flat table 実装済)"]
        WNFS["L2: WNFS 0.3.0 Decrypt & HAMT フォルダ (実装済)"]
        DB["L2: Kotobase datom 5-index (EAVT/AEVT/AVET/VAET/TEA)"]
        L5 --> AY
        L5 --> L1
        AY --> DB
        L1 --> WNFS
        DB --> WNFS
    end
    subgraph STORAGE["Zero-Trust 保存・ネットワーク境界 (暗号文ブロックのみ保持)"]
        CAS["L2: Yataverse + Kura 分散 CAS (設計 / 一部実証)"]
        L3["L3: Awai Disk Format v1・v2・raw + 派生 cidx"]
        L4["L4: Disk System (fsync / scrub / GC / lease)"]
        CAS --> L3 --> L4
    end
    WNFS -- "CID / AEAD 検証・暗号文ブロック授受 (鍵・平文は渡さない)" --> CAS
```

この構造を破綻させないため、システム全体で次の **5 つの Identity** を明確に分離して扱う（混ぜない）。

| # | Identity | 属する層 | 役割と不変条件 |
|---|---|---|---|
| 1 | `file ID` | L1 / L2 | 名前変更・形式変換（`.json` / `.csv` / `.kotoba` / `.awai`）・版更新をまたぐ論理文書の識別子 |
| 2 | `commit / basis (frontier)` | L2 | 読み書きの基準点となる署名付き履歴集合。`latest` の曖昧さを排し、同一 basis からの各形式ビューの一貫性を保証する |
| 3 | `block CID` (`ValueCID` / `DefCID`) | L1 / L2 | 正規化済み bytes の内容識別子。同じ内容なら場所・コンテナを変えても同一（L3 再梱包で不変） |
| 4 | `container digest` | L1 交換 / L3 | CARv2 / Pack / segment など物理箱の SHA-256 等。section 順や圧縮・repack で変わり得る |
| 5 | `physical offset` | L3 | 媒体・Pack 内の配置位置。派生索引 `cidx` のみが保持し、正本（L1/L2）には含めない |

### 9.2 L1 ファイル・データ交換フォーマットとの比較

§3 で比較したカーネル FS・オブジェクトストア・IPLD 保存層に対し、ここでは L1（文書・データ交換フォーマット）を同じ観点で比較する。`.awai`（CARv2 内の typed IPLD payload + IPLD Schema DMT + manifest）は「1 ファイル＝1 形式の静的な箱」ではなく、**単一の正本から複数形式の Projection を生成し、許可された可逆範囲で書き戻せる**点に主眼がある（[awai-fs-format-views.md](https://github.com/network-awai/awai-format/blob/main/docs/awai-fs-format-views.md)）。

| 形式 | 正本と多形式変換 | Identity / 履歴・部分検証 | グラフ・オントロジー横断 | 暗号化（E2EE） | Awai Format (`.awai`) との違い |
|---|---|---|---|---|---|
| **Awai Format (`.awai` / CARv2 + DAG-CBOR)** | 型付き IPLD payload が唯一の正本。JSON / CSV / `.kotoba` / 専門形式は同一 `file ID`・`basis` からの Projection（可逆範囲で書き戻し可） | `block CID`（内容）＋ `parentBasis`（履歴参照）＋ closure 自己検証 | IPLD Link + Schema DMT + Kotobase / Ayatori 投影で複数文書を横断グラフ化 | `AwaiFileRoot` で `envelope` 保護をネイティブ表現（復号前 manifest/schema 非公開） | L1 正本と L2/L5 クエリ・E2EE・L3/L4 永続化を共通の CID モデルで接続する前提の設計 |
| **JSON / CSV / XML / YAML** | テキスト表現そのものが正本。別形式へは手動変換・二重管理になりやすい | ファイル名・パス依存。標準では内容ハッシュや履歴鎖・部分検証を持たない | 形式ごとに孤立（ID・参照解決はアプリ固有） | 標準外（ファイル全体の外側暗号化のみ） | 空白・改行・列順の差で別表現になり、スキーマ制約と履歴の一貫性をフォーマット自体が保証しない |
| **Parquet / Apache Arrow / HDF5** | 列指向・配列の物理レイアウト特化。他形式への可逆ビュー編集は主目的ではない | パス・オブジェクト名ベース（履歴は Iceberg / Delta 等の別層が担う） | 表・テンソル演算に最適。汎用グラフ走査やオントロジー推論は主用途外 | 一部列暗号はあるが分散 E2EE / capability 統合はない | 分析・数値 I/O のスループットは極めて高いが、フォルダ管理・グラフ結合・E2EE 分散所有の統一正本ではない（Kotoba/Awai では密配列・分析用表現として境界を分けて利用する） |
| **SQLite (`.db`)** | 単一ファイルの可変 B-tree ページ集合 | ファイルパス依存、in-place / WAL 上書き | リレーショナル表（グラフ・オントロジーは表・JOIN へ写像） | 拡張（SQLCipher 等）はあるが、内容アドレスによる部分配布・分散 CAS には不向き | 単一ノードのローカル組込み DB としては成熟しているが、不変ブロック共有・分散検証・E2EE 部分配信を構造的に持たない |
| **RDF (Turtle / JSON-LD) / OWL** | グラフ・オントロジー記述（トリプル・公理）に特化 | IRI（場所・名前ベース）。内容ハッシュ・chunk 境界・closure 検証は標準外 | オントロジー公理・推論・SPARQL に特化 | 標準外 | `.awai` は OWL+RDF を専門 Projection の 1 つとして位置付けられ、さらに表・バイナリ・履歴・E2EE・CARv2 運搬を下層で統一する |
| **Git Object / Packfile** | テキスト・ツリーのスナップショット（不変 Pack + `.idx`） | 内容ハッシュ（SHA-1/SHA-256）＋ commit DAG（最も近い先例） | ソース木・差分中心。型付きデータスキーマや宣言的クエリ言語を持たない | なし（リポジトリ全体の平文前提） | 不変 Pack と派生 `.idx` の構造は Awai と同型。Awai はそれを型付き IPLD・E2EE・多形式 Projection・Ayatori 検索へ広げる |

**実装範囲の境界（誇張しないための固定）**: `network-awai/awai-format` の現行実装は **public flat table（標準 CARv2 内の JSON / CSV 相互読み書き、独立 `@ipld/schema` parse/DMT 検査 11 件）** に限られる。[domain views 設計](https://github.com/network-awai/awai-format/blob/main/docs/awai-fs-ipld-domain-views.md) に挙げた専門形式（XMILE / MDL / STMX / ALP / Insight Maker / DYNAMO、ValueFlows、GraphML / GEXF、BIF、PMML / ONNX、SDMX / Frictionless、GeoJSON / TopoJSON、OWL+RDF、定性文書）および private envelope 統合、Selector / Patch / Graphsync の全面適合は **設計段階（未実装・未資格）** である。

### 9.3 外部グラフ DB・オントロジー基盤との比較補完（L5 × L2）

§8（Palantir Foundry OSDK）を補完し、他のグラフ・オントロジー・不変データ基盤との設計パターン上の違いを整理する。なお Neo4j / RDF Triplestore / Datomic の列は各系の公開アーキテクチャに基づく構造比較であり、実測ベンチマークや性能順位ではない（比較実測は `unknown`）。

| 対象 | データ所有・配置 | 検索・オントロジーの実行場所 | 権限（Governance）の効く位置 | フォルダ管理・多形式ファイルビューとの統合 |
|---|---|---|---|---|
| **Kotoba / Awai + Ayatori + L5 SDK（構想）** | ローカルファースト＋参加型分散 CAS（`CID` / `DefCID` 識別） | 公開データは保存側索引も利用可。**private データは許可クライアントが復号して実行** | **クライアント側の鍵・dango capability・操作別同意**（保存ノードに平文と policy を渡さない） | WNFS 暗号化フォルダ＋`.awai` 多形式 Projection＋Ayatori 横断クエリを同一モデルで接続予定 |
| **Palantir Foundry + OSDK**（§8） | 中央集権クラウドのデータセット・テーブル | 中央 backend の索引とサーバー実行 | 中央サーバーが row/column policy で読みを絞る（backend が平文を保持） | Object/Link/Action の型安全 SDK 生成は強力だが、ファイルシステムやゼロトラスト分散保存ではない |
| **Neo4j（LPG）** | サーバー管理の専用グラフストア（ノード・リレーション・プロパティ） | DB サーバー内の専用索引・Cypher エンジン | DB サーバー側のロール・グラフ単位権限 | 汎用ファイルシステム（フォルダ階層・任意ファイル E2EE・多形式書き戻し）は対象外 |
| **RDF Triplestore（SPARQL / OWL）** | トリプル／クワッドストア（サーバー／組込み） | サーバー／エンジン内のトリプル索引・推論器 | グラフ単位またはサーバー認証 | セマンティック Web 語彙・推論に強いが、バイナリ・表・フォルダ・E2EE 分散ブロック保存は別基盤 |
| **Datomic（datom / Datalog）** | 不変 datom ログ＋外部ストレージ＋ピア/サーバー索引 | ピアまたはクエリサーバー上の 4/5 索引 + Datalog | データベース接続・トランザクション管理側 | Kotobase の datom 5-index 設計の参考元だが、Datomic 自体は WNFS/CARv2 や多形式 `.awai` Projection を持たない |

### 9.4 Ayatori クエリプレーンの現在地と統合境界

`kotoba-lang/kotoba` の `lib/kotoba.ayatori` は IPLD グラフと IPNI provider 発見・CARv2 pack 読み・Datalog/query bridge を担うが、**単体で実装・検証された範囲** と **本番・AwaiFS へ接続済みの範囲** は明確に分かれている（`ADR-2608300200` / `ADR-2809041500`、`awai-fs-storage-architecture.md` §8 G3）。

| コンポーネント | 現在の状態（確認済み） | 未接続・未測定の境界 |
|---|---|---|
| `ayatori.query`（`kotobase.query.bridge` alias） | Datalog / SPARQL / Cypher / Gremlin / GraphQL の query surface へ接続する bridge。本番 query surface は `arrangement` の 4 covering index と `prolly-tree` で稼働（`ADR-2608300200`） | `ayatori.query` 経由から `ayatori.discovery` および `ayatori.remote` への到達経路は未接続（`ADR-2608300200` D3） |
| `ayatori.discovery` | IPNI ルータ応答の輸送層注入テスト済み（404/空リスト・死活ルータ分離・クオラム判定、`ADR-2809041500`） | 本番の request path 上では未稼働 |
| `ayatori.pack` | CARv2 Range 読み（header/index 2 RT + 隣接 index 境界からの厳密 frame range 読み）。in-memory Range サーバ計測で **RT 1.50x 削減・転送量 parity**、index 無しや Range 非対応構成を事前拒否（`ADR-2809041500`） | write 側（commit 時の Pack 生成）の統合と、実オブジェクトストアに対するレイテンシ／帯域計測は未実施（`unknown`） |
| **AwaiFS / WNFS 統合（G3）** | `awai-fs` 側で WNFS 0.3.0 `.cljc`・CARv1 Pack・lazy reader（2/4 GiB e2e）が単体実装済み | exact commit/frontier 上での Ayatori private query、競合解決、失効時のキャッシュ無効化・旧権限拒否、metadata 漏洩評価は **未接続（G3 未着手）** |

**E2EE × Query のアーキテクチャ境界**:
- **公開データ**: 保存ノード側・gateway 側の派生索引、IPNI、CARv2 Range 読み（`ayatori.pack`）を利用して部分取得・検索高速化が可能。
- **Private データ**: 保存ノードへ復号鍵や平文索引を渡さないため、許可クライアントが WNFS forest / `.awai` closure を取得し、CID と AEAD を検証して復号した上で、クライアントローカルの datom 索引と Ayatori によりグラフ／オントロジー検索を実行する。このクライアント限定走査のメモリ・遅延コストは現時点 **`unknown`**（§8.4 と同課題）。

### 9.5 実現ロードマップ（Research → 正本 Spec → 最小実装 → 測定・適合）

本構想を研究から実稼働へ進める段階は、既存の tracking と整合する次の 6 段で管理する（実装は `.cljc` / `.kotoba` のみとし、`.cljk` 禁止・G3 `noCljk` および Otehon と Native の分離に従う）。

| 段階 | 対象層・内容 | 主たる repo / tracking | 完了と数える証拠（受入） | 現在地 / 未測定境界 |
|---|---|---|---|---|
| **P0** | 5 層整理・他 FS/L1/L5 比較・Ayatori 統合境界の research（本書 §1–§9） | `kotoba-lang/kotoba-lang`<br>KOTOBA-1001 / 1002 / 1003 | 文書マージ・全参照 URL と未測定 `unknown` の明記 | **§1–§8 完了、§9 本追補で完了**（文書のみ） |
| **P1** | **正本 Spec 確定**: Kotoba FS（WNFS 互換）＋ Kotoba Disk Format（v2 / raw R0–R2 / Portable-USB v3）＋ `kotoba#1375` 統合・置換 | `kotoba-lang/kotoba-lang`<br>KOTOBA-993 | `AwaiSpec` / `Kagishi` / `Kura` 整合照合・EDN/schema 検証通過・バイト列/CID フォークなし | In Progress |
| **P2a** | **L1 多形式 Projection 拡張**: `.awai` V0–V3（flat table 書き戻し・typed patch・限定 query）→ 専門ドメイン（OWL+RDF / ValueFlows / GraphML / GeoJSON / SD 等）adapter | `network-awai/awai-format`<br>AWAI-2943 / AWAI-2947 | 形式ごとの正負 fixture、lens law（非対象保持・非単射 readonly）、stale basis 拒否、CARv2/IPLD 相互運用 | public flat table 読み書きのみ実装済、他は未実装・`unknown` |
| **P2b** | **L2/L5 Ayatori × WNFS 統合（G3）**: WNFS exact frontier 上の Ayatori query 接続・`ayatori.pack` 本番接続・失効制御 | `kotoba-lang/kotoba` + `network-awai/awai-fs`<br>AWAI-161 / AWAI-173 / KOTOBA-992 | exact frontier クエリ・実オブジェクトストア Range 測定・失効後拒否・metadata 漏洩評価 | 未着手・`unknown` |
| **P2c** | **L3/L4 Disk Format 実装・暗号・実媒体検証**: DF1 bytes 固定、R2 CoW B+tree 実装、R3 外部暗号レビュー（L4 オーナー承認）→ AEAD/keyslot、実媒体電源断・書込み増幅計測 | `network-awai/network-awai-apex` + `kotoba-lang/kotoba` / `amu`<br>AWAI-3111 / 4107 / 4118 / 4142 | R0/R1 基盤＋R2 検査＋R3 入口/出口＋実機 NVMe/SATA/HDD/USB 電源断と増幅実測 | R0/R1 完了、R2 設計完了・未実装、R3 以降未着手・実測 `unknown` |
| **P3** | **L5 Ontology SDK 最小実験・性能境界実測**: Schema subset → `.kotoba` 型安全 client 生成、Action 取引の負例設計、private vs 公開索引コスト比較 | `kotoba-lang/kotoba-lang` / `kotoba`<br>KOTOBA-993 後続 | 生成 PoC と CID/DefCID 版固定、業務失敗 vs 永続失敗分離の負例、走査/遅延の実測 | 未着手・`unknown` |

### 9.6 KOTOBA-993 正本 spec への追加インプットと一次参照

§5 および §8.3 に加え、本追補から `KOTOBA-993` 正本 spec へ引き継ぐべき契約は次の 5 点である。

1. **5 つの Identity の非混同**: `file ID` / `commit・basis` / `block CID` / `container digest` / `physical offset` を単一の識別子に潰さないことを仕様上の禁止事項として固定する。
2. **Projection の可逆性境界**: 書き込みは `expected basis` と `lens law`（非表示 field・未解釈 extension・原文 `sources` の保持、非単射クエリの `read-only` 強制）を満たす範囲に限定し、silent last-writer-wins を禁止する。
3. **未対応形式の opaque 保存と意味クエリの分離**: 任意の拡張子・未対応形式を CARv2 / WNFS に opaque 保存・転送できることと、その内部を構造解析・可逆編集・オントロジー検索できることを仕様上明確に分ける。
4. **Ayatori × E2EE 統合の境界（G3）**: private データの検索索引はクライアント側のみに保持し、権限失効時には管理下キャッシュを破棄する一方、既に export 済みの平文回収は保証できない限界を明記する。
5. **ソース形式と資格の分離**: Clojure 系共有ソース規約は `.cljc` / `.kotoba`（`.cljk` 禁止、G3 `noCljk`）とし、Otehon（`.cljc`）の通過を Native（Kotoba/Amu selfhost）適合と混同しない。

#### 参照（Awai / Kotoba 正本と周辺資料）

- Awai Format 仕様・Projection 設計: [awai-file-format.md](https://github.com/network-awai/awai-format/blob/main/specs/awai-file-format.md)、[awai-fs-format-views.md](https://github.com/network-awai/awai-format/blob/main/docs/awai-fs-format-views.md)、[awai-fs-ipld-domain-views.md](https://github.com/network-awai/awai-format/blob/main/docs/awai-fs-ipld-domain-views.md)、[awai-format README](https://github.com/network-awai/awai-format/blob/main/README.md)
- Awai FS（WNFS 0.3.0 `.cljc` / CARv1 Pack）: [awai-fs README](https://github.com/network-awai/awai-fs/blob/main/README.md)、[awai-fs-storage-architecture.md](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-fs-storage-architecture.md)
- Ayatori（`kotoba-lang/kotoba` `lib/kotoba.ayatori`）: `ADR-2608300200`（query bridge の所有権移動と未接続経路の境界）、`ADR-2809041500`（CARv2 pack plane と IPNI discovery テスト）

#### 参照（外部フォーマット一次資料）

- JSON / CSV: [RFC 8259 (JSON)](https://www.rfc-editor.org/rfc/rfc8259)、[RFC 4180 (CSV)](https://www.rfc-editor.org/rfc/rfc4180)
- 列指向・分析: [Apache Parquet File Format](https://parquet.apache.org/docs/file-format/)、[Apache Arrow Columnar Format](https://arrow.apache.org/docs/format/Columnar.html)
- 組込み B-tree DB: [SQLite Database File Format](https://www.sqlite.org/fileformat2.html)
- オントロジー・RDF: [W3C RDF 1.1 Turtle](https://www.w3.org/TR/turtle/)、[W3C OWL 2 Overview](https://www.w3.org/TR/owl2-overview/)
- 不変 Pack・IPLD: [Git Pack Format (`gitformat-pack`)](https://git-scm.com/docs/gitformat-pack)、[IPLD Specifications](https://ipld.io/specs/)（CARv2 / Schema / Selectors / Patch）

## 10. 追補 — OSDK × MCP（Builder/Consumer 分離）・Ontology-as-Code（`.mts`）・Media Sets / Time Series（KOTOBA-1004）

本節は、§8（Palantir Foundry OSDK）および §9（5 層統合モデル）を拡張し、Foundry OSDK 周辺の 3 つの設計要素——**(1) MCP の Builder / Consumer 二層分離（Palantir MCP vs Ontology MCP）**、**(2) Ontology-as-Code（`.mts` / SuperRepo）による決定的ローカル SDK 生成**、**(3) Media Sets（非構造化メディア）および Time Series（時系列プロパティ）**——を Kotoba / Awai の L1〜L5 へ写像する。Foundry の文書は製品設計の参照であり仕様の正本ではなく、本節の生成系・MCP 統合・時系列チャンク最適化は未実装・未検証で `unknown` である。

### 10.1 MCP の Builder / Consumer 二層分離（Palantir MCP vs Ontology MCP）

Foundry は AI エージェントとオントロジーを接続する MCP（Model Context Protocol）サーバーを、利用者の役割と書き込み境界に応じて 2 系統に分離している。

| 軸 | Palantir MCP (PMCP) | Ontology MCP (OMCP) | Kotoba / Awai への写像（同一視しない） |
|---|---|---|---|
| 主対象 | Builder / 開発者（IDE・コード環境） | Consumer / 外部 AI エージェント（運用環境） | **Builder**: Form / IPLD Schema / `DefCID` 変更者。<br>**Consumer**: client 信頼領域内の AI エージェント |
| 扱える対象 | リポジトリ・変換・Ontology **構造/型定義** | 公開許可された **Object / Query / Action** の subset | **Builder**: Schema DMT / `.awai` projection descriptor。<br>**Consumer**: 復号済み graph subset + Ayatori query + Action |
| 書き込み境界 | **構造提案（proposal）のみ。本番データ直接書込み不可** | **事前定義 Action 経由のみ**で本番データを読み書き | **Builder**: 新 Schema CID / `DefCID` の提案生成のみ（本番 WNFS 鍵なし）。<br>**Consumer**: `expected basis` 付き typed patch / Action 取引のみ |
| 権限・ガバナンス | 人間の承認（review）を経て反映 | アプリ制限 × ユーザー権限の積集合（中央 backend 強制） | クライアント側 **`dango` capability × 操作別同意 × WNFS 復号鍵**（保存ノードに中央 MCP を置かない） |

**設計上の要点**:
- Foundry OMCP は中央サーバー（Developer Console アプリ）が平文と権限判定を保持して AI へ露出する。対照的に Kotoba / Awai では、private データの復号・Ayatori 検索・Action 検証を実行する **Consumer MCP 境界をクライアント側の信頼領域内に置く**。保存ノードやゲートウェイに鍵や平文を渡して MCP サーバーを動かさない。
- Builder と Consumer の能力分離は、そのまま `dango` capability と L5 SDK 生成の契約に落とせる: スキーマ変更提案（Builder）から本番データ操作権（Consumer）を導出せず、逆に Consumer MCP からスキーマ改変や無制限 export を許可しない。

### 10.2 Ontology-as-Code（`.mts` / SuperRepo）と決定的なローカル型安全 SDK 生成

Foundry の **SuperRepo** は、UI ではなく TypeScript モジュール（例: `ontology/src/ontology.mts`）で Object Type / Interface / Link / Action をコード定義し、定義変更のたびにローカルで OSDK を再生成して、`SEED_ONLY`（ローカル閉域プレビュー）または `REMOTE_ONLY` モードで検証し、署名付きパッケージとして配布するパターンを採る。

Kotoba / Awai での写像と境界は次の通りである。

| SuperRepo / `.mts` の要素 | Kotoba / Awai での対応方針 | 差異と守るべき境界 |
|---|---|---|
| `ontology.mts`（コードによる型・Action 定義） | **Kotoba Form（`.kotoba`）＋標準 IPLD Schema DMT（`.ipldsch`）** を正本にする | Foundry は中央レジストリ上の名前・版に乗る。Kotoba は **`DefCID` / Schema CID** で定義のバイト列・意味を内容アドレス固定する |
| ローカル OSDK 自動再生成（TS / Python 等） | **Schema CID 起点の決定的クライアント生成**（`.kotoba` 型・Consumer MCP ツール・外部利用向け `.mts` / `.ts` 型生成候補） | 生成物に元 Schema CID / `DefCID` を刻印し、実行時に版不一致を拒否する。なお TypeScript `.mts` は消費側の生成ターゲットであり、Kotoba/Awai の共有正本ソース規約（`.cljc` / `.kotoba`、`.cljk` 禁止）は変えない |
| `SEED_ONLY` ローカルプレビュー | **合成データ／空キャッシュ再読出し検証**（実鍵・実マウント・外部通信なしの閉域テスト） | 実ユーザーデータや実ノードへ接続せずに、スキーマ変更・Action 負例・非単射拒否をローカル検証できる |
| 署名付き Marketplace 配布 | **署名付き CID パッケージ / `kotoba.lock.edn`** による検証済み配布 | 配布パッケージのハッシュ検証と、アプリ側の操作別同意（`kotoba-client-runtime.js` 契約）を混同しない |

### 10.3 Media Sets（非構造化メディア）と Time Series（時系列）の L1〜L5 写像

現実のファイル・データ管理では、構造化テーブルやグラフだけでなく **大容量の非構造化メディア（PDF・画像・音声・動画・DICOM 等）** と **高頻度・時系列データ（センサー・ログ・市場/計測時系列）** を扱う必要がある。Foundry の Media Sets と Time Series（TSP）の設計分離は、Kotoba / Awai の 5 層と極めて整合的である。

| 領域 | Foundry OSDK / Ontology のパターン | Kotoba / Awai (L1〜L5) への写像と境界 | 未測定 / 未実装項目 |
|---|---|---|---|
| **Media Sets**<br>（非構造化ファイル） | オブジェクト上の `Media Reference` プロパティで参照し、OSDK で **`fetchMetadata()`** と **`fetchContents()`**（Blob 取得）を分離。編集時は `uploadMedia` で注入 | **L1 (`.awai`)**: `AwaiDocumentManifest` の `sources` attachment または payload 内 IPLD Link（raw chunk DAG / UnixFS 互換）でメタデータと本体を分離。<br>**L2 (WNFS)**: private メディアは外部暗号化ブロック群とし、全量メモリ展開せず **`Uint8Array` streaming（`private-node/stream-file`）** で復号・検証する（現行資源上限 `max-file-blocks` 65536 ≒ 16 GiB）。<br>**L3 (Disk)**: Pack / raw extent に格納（L3 はメディア形式を解釈しない） | メディア種別ごとの `.awai` `sources` プロファイル固定、L5 SDK での二段取得（metadata 先読み＋streaming 本体取得）API は未実装（`unknown`） |
| **Time Series**<br>（時系列プロパティ TSP） | 通常オブジェクト型の直接返却には制約を置き、**時系列メタデータ（Object / TSP 定義）** と **時系列点列のストア・`foundryts` / 集計関数** を分離 | `docs/lang/physical-model-and-ipld.ja.md` および `KOTOBA-984`（行DAG・列DAG 境界）の方針に従い、高頻度計測点を 1 点ずつ datom に分解しない。<br>**L2/L1**: 系列メタデータ・単位・系列間リンク・時間区間索引 `[t_min, t_max]` のみを Kotobase datom / `.awai` manifest に保持。<br>**L1/L3**: 実点列は時間窓ごとの **密な列チャンク（Parquet / Arrow 等）の CID リンク** として保存。<br>**L5 (Ayatori / SDK)**: 時間範囲プルーニングで対象チャンク CID のみ CARv2 Range / WNFS 取得→復号→連続バッファ上で集計 | 最適な時間窓チャンク粒度、暗号化チャンクの復号・Range 取得遅延、datom 索引との結合コストは未測定（**`unknown`**） |

### 10.4 KOTOBA-993 正本 spec・P2/P3 への追加インプットと検証済み一次資料

§5・§8.3・§9.6 に加え、本追補から `KOTOBA-993` 正本 spec および P2/P3 実装計画へ引き継ぐべき項目は次の 4 点である。

1. **Builder / Consumer MCP の capability 分離**: スキーマ・Form 定義の提案（Builder）とデータ読み書き・Action 実行（Consumer）を権限・ツール面で分離し、Consumer MCP をクライアント側信頼領域（復号後）に限定する。
2. **Schema CID 起点の決定的生成（`.kotoba` / `.mts` 等）**: 型安全クライアントや MCP ツール定義を Schema CID / `DefCID` から決定的に生成し、未知フィールド・権限外項目・版不一致をコンパイル／生成時および実行時に拒否する。
3. **Media Reference の二段読みと streaming 必須化**: 非構造化メディアは manifest/メタデータ照会と暗号化本体（WNFS 外部ブロック）の streaming 検証を分離し、大容量メディアで一括オンメモリ展開を許さない。
4. **Time Series の列チャンク分離**: 時系列メタデータ・範囲索引（datom / IPLD manifest）と、高密度点列チャンク（CID 参照される連続列バッファ）の境界を仕様化し、点単位の datom / ブロック爆発を防ぐ。

#### 次の未着手実験課題（いずれも `unknown`）

- Schema CID / IPLD Schema DMT から `.kotoba` および消費側 TypeScript（`.mts`）の型安全クライアント・Consumer MCP ツール定義を生成する最小 PoC。
- Consumer MCP 経由での E2EE クライアント復号＋`expected basis` 付き Action 失敗（業務検証エラー vs `intent-durable` 永続化失敗）の負例テスト。
- 時間窓ごとの暗号化列チャンク（Parquet / Arrow 相当）に対する CARv2 Range / WNFS 取得遅延と復号スループットの実測。

#### 参照（Palantir Foundry 一次資料、取得日 2026-12-01）

以下はいずれも 2026-12-01 時点で公開 URL（HTTP 200）を確認した一次資料であり、設計パターンの比較参照としてのみ使用する（製品文書は予告なく変更され得るため、spec 化時は取得日・URL を証跡として再固定する）。

- [Ontology SDK (OSDK) Overview](https://www.palantir.com/docs/foundry/ontology-sdk/overview)
- [Ontology MCP (OMCP) Overview](https://www.palantir.com/docs/foundry/ontology-mcp/overview)
- [Palantir MCP (PMCP) Overview](https://www.palantir.com/docs/foundry/palantir-mcp/overview)
- [SuperRepo Overview](https://www.palantir.com/docs/foundry/superrepo/overview)
- [Media Sets](https://www.palantir.com/docs/foundry/data-integration/media-sets)
- [Time Series Overview](https://www.palantir.com/docs/foundry/time-series/time-series-overview)

## 11. 追補 — 実証実験・定量測定・L5 SDK/MCP 最小 PoC（E1–E4、KOTOBA-1005）

§1–§10 の設計仮説と未測定課題（§5-4, §8.4, §9.4, §10.4）を検証するため、決定論的合成データを用いた **4 本の再現可能実験（E1〜E4）** を実施し、スクリプト・生成物・生計測 JSON を [`docs/evidence/disk-format-research-20261201/`](evidence/disk-format-research-20261201/README.md) に固定した。

- **計測環境**（[`environment.json`](evidence/disk-format-research-20261201/environment.json)）: Apple M1 Max / macOS 26.4 (arm64)、Node `v26.0.0`、Babashka `v1.12.218`、DuckDB `v1.5.1`、SQLite `3.51.0`、Zstd `v1.5.7`、Git `2.50.1`、`network-awai/awai-format`（`ba225f25`）。数値は **3 回試行の中央値**（`min–max` は JSON 側参照）。
- **境界の明記**: すべて **hosted ローカル計測の観測値** であり、Kotoba / Amu Native（selfhost）資格、Android / WebView 実機性能、電源断耐久性、または本番 SLO ではない。E1 の Parquet / Git 計測にはサブプロセス起動費用が含まれ、E2 / E3 の AEAD は Node 組み込み `chacha20-poly1305`（12-byte IETF nonce、WNFS 本番は 24-byte XChaCha20-Poly1305）によるブロック境界近似である。

### 11.1 E1 実測: L1 ファイル形式の定量比較（`.awai` / CARv2 vs 他形式）

同一の決定論的 7 列テーブル（`id`, `name`, `category`, `active`, `score`, `parent_id`, `updated_at`、N = 100 / 1,000 / 10,000）を 7 形式で生成・検証した（[`e1-format-comparison.json`](evidence/disk-format-research-20261201/e1-format-comparison.json)）。N = 100 / 1,000 の Awai 形式は `awai-format` の実装 `awai.fs.document`（`encode` / `decode` / `csv` / `table-from-csv`）をそのまま呼び出している。

#### N = 1,000 行（`corpus_json_sha256`: `18ef25d8...993f1`、一致件数 37 件）

| 形式 | 非圧縮 / 原bytes | Zstd bytes | B / row（最小表現） | 書込 / 生成 (ms) | 条件検索 (`sensor` & `active`) (ms) |
|---|---|---|---|---|---|
| **Awai `.awai` (`awai.fs.document` v1)** | 109,762 B | 15,118 B | 15.12 B (Zstd) | 412.292 (`encode`) | 356.180 (`decode`) + 0.080 (filter) |
| **JSON** | 143,561 B | 14,404 B | 14.40 B (Zstd) | 0.263 | 0.435 (parse + filter) |
| **CSV** | 69,348 B | 12,809 B | 12.81 B (Zstd) | 0.952 | 0.371 (scan + filter) |
| **SQLite 3**（B-tree 索引付き） | 118,784 B | — | 118.78 B | 3.201 | **0.346**（全件走査 1.351） |
| **Parquet (DuckDB Zstd)** | **8,788 B** | （内蔵 Zstd） | **8.79 B** | 44.525（CLI 含む） | 22.776（CLI 含む） |
| **RDF Turtle** | 166,398 B | 14,793 B | 14.79 B (Zstd) | 0.509 | 0.378 |
| **Git Packfile**（`pack` + `.idx`） | 171,958 B (`142,802 + 29,156`) | — | 171.96 B | 69.590 | 8.520（1 object `cat-file`） |

#### N = 10,000 行（`corpus_json_sha256`: `2ad246ad...09f6`、一致件数 517 件）と境界挙動

- **v1 単一文書の上限拒否（負例）**: N = 10,000 を `awai.fs.document/encode` に渡すと期待どおり **`"row bound"`**（`max-rows = 1000`）で拒否された。
- **チャンク分割 + `MultihashIndexSorted` 付き CARv2（`awai.fs.car`）**: 10 チャンク（カテゴリ分割）＋ manifest root で標準 CARv2 を構成したところ、非圧縮 **1,092,547 B**（JSON `1,442,984 B` より 24.3% 小）、Zstd **159,030 B**（15.90 B/row、Zstd JSON `149,924 B` の +6.1%、Parquet `75,828 B` の 2.10 倍）。
- **CARv2 索引付き選択読みの効果**: 全 10 チャンクの検証復号・走査 **445.508 ms** に対し、CARv2 `MultihashIndexSorted` で `'sensor'` の 1 チャンクのみ選択復号・検索すると **43.406 ms**（**10.26 倍高速化**）。
- **Projection 可逆性の実測**: N = 100 / 1,000 の両方で `encode → csv → table-from-csv → encode` の root CID (`basis`) が完全一致し（N=100: `bafyreib5ndk2vtnup7ytxcdhq6fps6hb4ey3ftqpvc4c43um2a5i32qlzi`、N=1,000: `bafyreifthvbuvzgxse4b4q3pwjs4amnbpadbxwyoc3wnybpmfczvmvsana`）、1 セル変更で `basis` が確実に変化することを確認した。
- **ボトルネックの発見**: Babashka 上の `awai.fs.car` / `document`（整数ベクタ表現）では `encode` に 412 ms (1K) / 3,588 ms (10K) を要した。`awai-fs` 側が `Uint8Array` 化で約 36–100 倍高速化した事実（`awai-fs/bench/RESULTS-20261118.md`）と合わせ、**`awai-format` の L1 実装も整数ベクタから連続バイトバッファへ移す必要が定量的根拠付きで確定**した。

### 11.2 E2 実測: E2EE クライアント検索 vs 公開索引検索の境界

N = 1,000 / 10,000 / 50,000 エンティティ（5 地域・10 カテゴリ・親子エッジ付き）を 262,104 B 上限の暗号化ブロックへ詰め、**Q1（属性フィルタ・約 5% 選択率）** と **Q2（2-hop グラフ結合: `active` 子 → `active` 親 → `tokyo` 祖父母）** を比較した（[`e2-e2ee-query-boundary.json`](evidence/disk-format-research-20261201/e2-e2ee-query-boundary.json)）。

| 規模 (N) | 暗号ブロック数 / 総 bytes | Mode A: 公開 SQLite 索引<br>Q1 / Q2 (ms) | Mode B: E2EE Cold 全復号<br>Q1 / Q2 (ms) | Mode C1: E2EE Warm 索引<br>Q1 / Q2 (ms) | Mode C2: 10% 暗号シャード<br>読込 bytes / Cold Q1 (ms) |
|---|---|---|---|---|---|
| **1,000** | 1 / 110,397 B | 0.104 / 0.296 | 0.970 / 1.089 | ~0.000 / 0.060 | 11,076 B (-89.97%) / 0.113 |
| **10,000** | 5 / 1,104,125 B | 0.222 / 1.684 | 7.777 / 8.850 | ~0.000 / 0.576 | 110,462 B (-90.00%) / 0.582 |
| **50,000** | 22 / 5,519,706 B | 0.172 / 13.878 | **34.715 / 40.393** | **0.003 / 2.146** | **551,999 B (-90.00%) / 3.970** |

#### N = 50,000 の Cold 全復号コスト内訳（Mode B）

| 処理段階 | 中央値 (ms) | 全体 (Cold Q1 `34.715 ms`) に対する比率 | 設計上の意味 |
|---|---|---|---|
| I/O 読込 (`io_read`) | 1.949 | 5.6% | ローカル disk 読込自体は小さい |
| CID SHA-256 検証 | 2.507 | 7.2% | 全 22 ブロック検証は ~2.5 ms |
| AEAD 復号 (`chacha20-poly1305`) | 4.050 | 11.7% | **暗号＋CID 検証の合計は 18.9% のみ** |
| **JSON デコード (`json_decode`)** | **15.753** | **45.4%** | **最大のボトルネック（暗号の約 2.4 倍）** |
| **Client datom 索引構築** | **8.283** | **23.9%** | `EAVT` / `AVET` / `VAET` 構築 |
| Q1 / Q2 実行 | 0.000–0.003 / 5.679 | 0.01% / (Q2 時) | 索引構築後は高速 |

- **発見 1（暗号ではなくデコードが支配）**: N = 50,000 の Cold E2EE 検索では、CID 検証＋AEAD 復号（`6.557 ms`）よりも **テキスト/JSON デコード＋索引構築（`24.036 ms`、約 70%）が支配的**だった。これは「計算の内側を連続バイナリ/列バッファに保つ」（`docs/lang/physical-model-and-ipld.ja.md` / `KOTOBA-984`）方針の定量的裏付けになる。
- **発見 2（Warm 索引とパーティション暗号の効き）**: 一度クライアント側に datom 索引を乗せた **Mode C1** では、2-hop グラフ結合 Q2 が **2.146 ms** となり、SQLite の B-tree 2-hop JOIN（`13.878 ms`）より **6.47 倍高速** だった。またカテゴリ別 10% 暗号シャード（**Mode C2**）により、Cold 実行でも読込バイト数を **90.0% 削減**（`34.715 ms → 3.970 ms`、**8.74 倍高速化**）できた。
- **負例（改竄拒否）**: 暗号ブロックの 1 bit を反転させると CID 検証（`cid-mismatch`）および独立の AEAD 認証（`aead-auth-failed`）の両方が 0 件出力で拒否することを確認した。

### 11.3 E3 実測: Time Series チャンク粒度と Media Sets 二段読み

[`e3-timeseries-media.json`](evidence/disk-format-research-20261201/e3-timeseries-media.json) より。

#### Part 3A: Time Series 100,000 点（10 センサー × 10,000 点）と 1% 範囲検索（`s_03`, 1,000 点）

| 配置方式 | ブロック数 | Manifest | 暗号化総容量 (B / point) | 1% 範囲検索 (読込チャンク / 復号量 / 時間) |
|---|---|---|---|---|
| **1 点 1 ブロック**（1K 点実測からの 100 倍線形外挿） | 100,000 (外挿) | ~10.10 MB (外挿) | ~9.50 MB (95.0 B/pt) | （ブロック・manifest 爆発により非現実的） |
| **`L_small_100`**（100 点/ブロック, 非圧縮 JSON） | 1,000 | 191,838 B | 6,829,000 B (68.29 B/pt) | 10 chunks / 68,290 B / 1.260 ms |
| **`L_json_1k_zstd`**（1,000 点/チャンク, JSON+Zstd） | **100** | **19,441 B** | **242,260 B (2.42 B/pt)** | **1 chunk / 2,258 B / 0.490 ms** |
| **`L_json_10k_zstd`**（10,000 点/チャンク, JSON+Zstd） | 10 | 2,012 B | 137,435 B (1.37 B/pt) | 1 chunk / 13,748 B / 2.295 ms |
| **`L_parquet_10k_zstd`**（10,000 点/チャンク, DuckDB Parquet） | 10 | 2,045 B | 167,469 B (1.67 B/pt) | 1 chunk / 16,752 B / 24.011 ms（DuckDB CLI 含む） |

- **Time Series の設計示唆**: 100,000 点規模では **`1,000 点/チャンク + Zstd`** が容量（2.42 B/pt、1 点 1 ブロック外挿比 **約 39 倍小**・manifest 含め約 75 倍小）と 1% 部分範囲検索（**1 チャンク・2,258 B 復号・0.490 ms**）の最良バランスを示した。10,000 点 Parquet は小チャンクでは footer 分だけ Zstd JSON（137 KB）より大きく（167 KB）、より大規模・列射影中心のワークロード向けであることが明確になった。

#### Part 3B: Media Sets 16 MiB（16,777,216 B、262,104 B 上限 × 65 ブロック）の二段読み

| 操作 | 読込バイト数 | 実行時間 (ms) | 備考 / 検証結果 |
|---|---|---|---|
| **`fetchMetadata`（manifest のみ）** | **9,839 B** | **0.040 ms** | 本体読込比 **1,705 分の 1** の転送量 |
| **`fetchContents` streaming（256 KiB 境界）** | 16,779,036 B | 31.088 ms (**514.67 MiB/s**) | 65 ブロック逐次 CID + AEAD 検証、元 SHA-256 完全一致。最終試行 `heapUsed` 増分 `222,704 B`（※単発 heap 増分は `--expose-gc` なしの参考値） |
| **`fetchContents` 一括バッファ** | 16,779,036 B | 31.290 ms (511.35 MiB/s) | 全チャンク保持後に結合・検証 |
| **負例（チャンク #32 を 1 byte 改竄）** | — | — | チャンク #32 で **`cid-mismatch`** により即時中断、`final_hash_emitted: false` |

### 11.4 E4 実証: Schema CID 起点の `.kotoba` / `.mts` / MCP 決定的生成 PoC

§10 の設計を検証するため、IPLD Schema DMT の正規化バイト列から算出した実 **CIDv1 SHA-256**（`bafyreiebrj5jzvewyau7xdzsgrpulwrcvdzyhrr6zvhcsltl3uoivcxyhq`）と `subset_policy_digest`（`18e9e893...7c42`）を入力に、4 つの成果物を決定的に生成し、T1〜T7 の全試験を通過した（[`run_e4_l5_sdk_mcp_poc.mjs`](evidence/disk-format-research-20261201/run_e4_l5_sdk_mcp_poc.mjs)、[`e4-l5-sdk-mcp-results.json`](evidence/disk-format-research-20261201/e4-l5-sdk-mcp-results.json)）。

- **生成成果物（[`generated/`](evidence/disk-format-research-20261201/generated/)）**: [`client.kotoba`](evidence/disk-format-research-20261201/generated/client.kotoba) / [`client.mts`](evidence/disk-format-research-20261201/generated/client.mts) / [`builder-mcp.json`](evidence/disk-format-research-20261201/generated/builder-mcp.json) / [`consumer-mcp.json`](evidence/disk-format-research-20261201/generated/consumer-mcp.json)。

| 試験 ID | 検証対象 | 結果・確認した挙動 |
|---|---|---|
| **T1** | 決定的生成 | 2 回連続実行で 4 ファイルの SHA-256 が完全一致 |
| **T2** | Subset 刈り込み | 制限属性 `internalCost` は 3 つの consumer 生成物に一切現れず、実行時 filter 指定も `forbidden-field:internalCost` で拒否 |
| **T3** | Schema CID ピン留め（負例） | 異なる Schema CID でのクエリ要求を `schema-cid-mismatch` で拒否 |
| **T4** | Builder / Consumer MCP 分離（負例） | Builder MCP からの `exec_record_observation` を `capability-denied:builder-no-data-write`、Consumer MCP からの `propose_schema_change` を `capability-denied:consumer-no-schema-write` で拒否 |
| **T5** | 二段 Ack 分離（§8.4 #2 負例） | 業務検証失敗 → `action-rejected`（`walWritten: false`）、WAL 後 Pack 封失敗 → `intent-durable`（`sealed: false`）、ローカル確定 → `local-durable`（`policySatisfied: false`）、旧 basis 競合 → `conflict:stale-basis`（`walWritten: false`） |
| **T6** | Lens law と非単射ビュー拒否 | no-op 書き込みで隠し属性・`hiddenExtension` 不変、集計ビュー `AssetSummaryByCategory` への書き込みを `read-only:non-injective-view` で拒否 |
| **T7** | `.mts` 実コード実行（Node 26） | `node --experimental-strip-types` で生成済み `client.mts` を直接 `import` し、`queryAssets` / `fetchMediaMetadata` / `execRecordObservation`（`local-durable` と 2 回目 `conflict:stale-basis`）の動作を確認 |

### 11.5 実測から確定した設計結論（KOTOBA-993 / P2–P3 への定量的根拠）

1. **L1 `awai-format` の `Uint8Array` / 連続バッファ移行は必須**: 実 `awai.fs.document` / `car` は機能・可逆性・CARv2 索引付き部分読込（10.26 倍高速化）で狙いどおり動作する一方、整数ベクタ表現のため 10K 行の encode に 3.59 s を要する。P2a でバッファ表現へ改める。
2. **E2EE クライアント検索高速化の主戦場は「暗号」ではなく「デコード回避とシャード分割」**: N = 50,000 で暗号＋CID 検証は全体の 18.9% に過ぎず、JSON デコード＋索引構築が約 70% を占めた。バイナリ直読・クライアント内 Warm キャッシュ（Q2 で SQLite 比 6.47 倍速）・カテゴリ/時間窓シャード（読込 90% 減）が有効である。
3. **Time Series は「datom 時間範囲索引＋1K〜数K 点 Zstd/列チャンク CID」の二層を採る**: 1 点 1 ブロック化は 10 万点で ~19.6 MB（manifest 含む）へ膨張するのに対し、1,000 点/チャンク + Zstd は 242 KB（manifest 19 KB）・1% 検索 0.490 ms に収まる。
4. **Media Sets は manifest 先読み＋streaming 検証を標準契約にする**: `fetchMetadata`（9.8 KB / 0.04 ms）と 256 KiB 単位 streaming 検証（514.67 MiB/s、チャンク改竄で即時中断）により、メモリ膨張を抑えつつ改竄を確実に止められる。
5. **L5 Schema CID 起点の二層 MCP・二段 Ack は最小構成で機械検証できる**: T1〜T7 により、同一 Schema CID から `.kotoba` / `.mts` / Builder・Consumer MCP を決定的に生成し、業務失敗・basis 競合・`intent-durable`・`local-durable` を混同せず返す契約が実装可能であることを確認した。

### 11.6 残る未測定（`unknown`）

以下は本追補の実験スコープ外であり、依然 **`unknown`** である（次段 P2–P3 で実機計測する）。

- Android / WKWebView 上での JS/Wasm 復号・streaming・label 計算性能（特に `awai-fs` 側 `hash-to-prime` 並列化を含む）。
- 実機 NVMe / SATA / HDD / USB における `FLUSH`/`FUA` 電源断耐性と v2 / raw R2 書込み増幅の実測。
- R3 暗号仕様（AEAD 選定・keyslot・nonce 境界）の外部暗号レビュー。
- Kotoba / Amu Native（selfhost）ビルドでの E1〜E4 同等計測。
- Yataverse / Kura を跨ぐ実ネットワーク環境での分布配置・部分取得（Graphsync / Trustless Pathing）・repair 遅延。




## 12. 追補　開発用小ファイル、raw R1、IPLD メタデータ（KOTOBA-1008 / KOTOBA-1009）

1 KiB の合成ファイル1万件を同じ内容で作り、ファイルシステムの名前・属性操作、パックの範囲読取、raw R1 のブロック検証、メタデータ索引の効果を測った。実測値は試験経路ごとの観察値である。APFS や exFAT のマウント越しの処理には名前空間のコストが含まれ、Git Pack、Awai Pack、raw R1 の API 計測には各方式の検証粒度と呼び出し回数が反映される。

| 試験 | 実測結果 |
|---|---|
| 同じ Mac の APFS / exFAT イメージで列挙＋stat | 49.3 / 124.9 ms。exFAT では AppleDouble 10,020件を含む |
| ネイティブ APFS / Git Pack / Awai Pack で全件読取＋ハッシュ | 324 / 123 / 140 ms |
| Awai Pack の同じランダム1,000件を個別 / Pack単位で集約 | 506 / 74.3 ms |
| Awai Pack の1,000件編集に伴う20 Pack再発行 | 19.829 s、書き直したペイロードは10,240,000 B |
| 同じ Linux ゲストの ext4 / Btrfs / EROFS の全件読取＋ハッシュ | 106 / 109 / 102 ms |
| Awai raw R1 のイメージからの全件 / ランダム1,000範囲の読取＋ハッシュ | 17.9 / 10.8 ms。20不変オブジェクト、各5回のウォーム中央値 |
| 同じ R1 イメージをファイル / 読取専用仮想ブロックとして読み、全件 / ランダム1,000範囲を検証 | 全件 18.74 / 18.72 ms、ランダム 8.49 / 9.27 ms。順序を交互にした5組の中央値 |
| SQLite インメモリの属性検索、全走査 / 索引 | 0.419 / 0.059 ms。1万件から同じ100件を返す |
| SQLite インメモリの名前検索1,000回、全走査 / 索引 | 236.6 / 1.34 ms。同じ結果の読出し |

IPLD のファイルリビジョンには本文 CID と属性を置ける。POSIX の名前検索には親IDと名前の順序索引を使い、ファイルIDを安定させる。属性検索は別の索引を使い、名前空間と同じ権限付きスナップショットに揃える。本文の位置索引は CID・範囲の解決を担当する。この分離により本文を読まずに属性を参照でき、ディレクトリ移動で子孫のフルパスを全件書き換える必要がなくなる。複数索引の一貫性、キャッシュの失効、rename・unlink・fsync の耐久性は実装と試験で確かめる必要がある。

Kotoba ネイティブでは、Amu で組んだ Forest file I/O テストが64 KiBブロックの検証と破損などの拒否に通った。プロセス起動とテスト一式の中央値は40.55 ms。別ビルドの期待ダイジェスト改変対照も所定の拒否を返した。Kotoba POSIX マウントでのファイル操作、物理デバイスへの raw 書込みと電源断、コールドキャッシュ、実プロジェクトのビルドは未測定である。

- [1万ファイル比較の実測・再現コード](evidence/small-file-filesystem-20261201/README.md)
- [raw R1・仮想ブロック・ネイティブ I/O・IPLD 索引の実測と再現コード](evidence/raw-ipld-metadata-20261201/README.md)
