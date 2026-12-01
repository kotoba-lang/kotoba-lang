# Disk Format / Filesystem 比較 research — Awai / Kotoba Disk Format の位置付け

- Status: **research**（2026-12-01）。設計の正本ではない。実装・性能・耐久性・本番資格の主張をしない。測定していない値は `unknown` と書く。
- Tracking: [KOTOBA-1001](https://linear.app/kotobalabs/issue/KOTOBA-1001)、親 [KOTOBA-993](https://linear.app/kotobalabs/issue/KOTOBA-993)（Kotoba FS / Kotoba Disk Format 正本 spec）。親計画 [KOTOBA-992](https://linear.app/kotobalabs/issue/KOTOBA-992)。追補 §8 は [KOTOBA-1002](https://linear.app/kotobalabs/issue/KOTOBA-1002)。
- 入力: Awai 側の設計 [AWAI-3111](https://linear.app/kotobalabs/issue/AWAI-3111) / [AWAI-4107](https://linear.app/kotobalabs/issue/AWAI-4107) / [AWAI-4118](https://linear.app/kotobalabs/issue/AWAI-4118) / [AWAI-4142](https://linear.app/kotobalabs/issue/AWAI-4142)、Kotoba 側の先行ドラフト [kotoba#1375](https://github.com/kotoba-lang/kotoba/pull/1375)。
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

