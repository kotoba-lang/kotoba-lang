# ADR — typed .mts OSDK lowering と dual-boundary Capability Kit

- Status: Proposed
- Date: 2026-12-21
- Tracking: Linear KOTOBA-1034, related AWAI-4602, KOTOBA-1012, KOTOBA-985, JUN-1841
- Primary key: kotoba-lang/kotoba-lang:docs/adr/ADR-typed-mts-osdk-lowering-and-capability-kit.md
- Builds on: ADR-target-portable-canonical-form.md, ADR-safe-capability-language.md, ADR-portable-effect-host-profile.md, ADR-wasi-0.3-wit-component-platform.md, ADR-kotoba-code-identity-and-abilities.md
- Research: docs/research/kotoba-osdk-ts-lowering-research-20261221.ja.md
- Specification: lang/typed-mts-osdk.edn

## Context

Kotoba は正準形を pure な IPLD form とし、定義の同一性を checked typed KIR 上の Definition CID に置く。2026-12-07 の比較研究は、.kotoba から薄い型付き .mts への lowering が OSDK-TS の型推論を tsc --noEmit --strict で検査でき、診断を元の行へ戻せることを実測した。AWAI-4602 は maker 0.103.0 の exact pin と 38 projections の zero IR drift を示し、同時に vite-plugin-oac の blockData と ontology の key mismatch が pinned 版と latest 版の双方で再現することを示した。

三つの scored DesignDecision がこの ADR の前提である。kotoba.target-branching は a-pure-single-canonical を 115 of 130 で選び、同一 source に target branch を持たせない。kotoba.transpile-strategy は a-thin-typed-mts-lowering を 112 of 130 で選ぶ。kotoba.capability-kit-security は c-dual-boundary-capability-kit を 118 of 130 で選ぶ。design-default@2026-12-18.2 の cost-performance は言語設計では未計測であり、missing-score として正直に記録する。スコアは proposalOnly であり、実行許可を与えない。

## Decision

### 1. Pure single S-Form input

入力は lang/pure-form.ipldsch と lang/pure-form.edn が定める pure form である。reader macro, #? 形式の target conditional, #?@ splice は入力に含めない。lam, app, ref は pure form の範囲で扱う。prototype dialect の while, set!, kit-* helper は canonical input ではない。amu 側の bounded desugar が pure form へ落とす場合だけ lowering の入力になる。

source block CID と Definition CID は別物である。form は lang/form-ontology.edn の boundary に従い、source form の CID は出典を指し、checked meaning の CID は lang/code-identity.edn の payload v2 が指す。generated .mts の CID はどちらでもない。

### 2. :typed-mts and :restricted-mts lowering contract

lowering は checked typed KIR から薄い .mts を出す。OSDK の WhereClause<T>, Osdk.Instance<T>, applyAction の型は @osdk/client と生成 SDK の .d.ts に委ね、Kotoba 側で再実装しない。import は exact に列挙し、ambient JavaScript, globalThis, Node 固有 import, fetch の直接参照, dynamic import() を生成物に入れない。出力拡張子は .mts であり、.mjs を出さない。

二つの profile を置く。:typed-mts は型検査と診断を主目的とする生成物であり、実行は host の admission を経る。:restricted-mts は :typed-mts に加えて forbidden token scan と capability declaration の同時検証を課す生成物である。どちらも Definition CID を主張しない。behavior parity を主張できるのは conformance corpus を通過した場合だけである。

ADR-target-portable-canonical-form.md は Priority Deferred のままである。本 ADR は S1 から S5 を完了したことにも、D1 から D7 を変更したことにもならない。typed-mts は D4 の非必須 tier に置き、Amu selfhost と Kotoba native gate を required route とする決定を変えない。

### 3. :form/r span to v3 SourceMap and tsc diagnostic reverse mapping

入力 form の span は :form/r の span として保持される。lowering は generated .mts の行と列から入力 .kotoba の行と列へ戻る v3 SourceMap を出す。tsc --noEmit --strict の diagnostic は generated position で受け、SourceMap で original position へ写す。写像できない diagnostic は generated-wrapper error として区別し、user source error として扱わない。

2026-12-07 の実測では、行対応表だけでも E1 の TS2353 と TS2551、E2 の TS2322、E3 の TS2322 の二件を元の行 13, 16, 13, 12 へ戻せた。本 ADR は列精度までを要求する。requirement は lang/typed-mts-osdk.edn の :source-map contract に置く。

### 4. Dual-boundary Capability Kit

compile-time boundary は exact imports と classification lattice である。各 effect descriptor は :public, :internal, :confidential, :restricted のいずれかを宣言する。宣言の欠落と、lattice で順位付けできない未知のラベルは fail-closed で拒否する。正本は lang/capability-catalog.edn であり、呼び出し側が分類を渡す形にしない。ADR-2607280100 D5 が求める宣言必須と一致する。

runtime boundary は host revalidation である。host は target, operation, quota, deadline, revocation, receipt を再検証する。delegation は dango の attenuation only であり、委譲する能力は発行元の交差を広げない。秘密は ADR-0093 に従い keystore に置き、生成物と log へ出さない。拒否は :capability/refused という名前の trap として返し、データとして返さない。環境要因の失敗とは区別する。OS, VM, Wasm の isolation は optional な強化として置き、言語境界の代わりにはしない。

## Conformance

規範は lang/typed-mts-osdk.edn に置く。positive parity は tsc strict 0 error, runtime parity, CID preserved を要求する。E1 は property typo statsu と titl に対する TS2353 と TS2551 の写像である。E2 は filter type mismatch に対する TS2322 である。E3 は action arg type mismatch に対する TS2322 の二件である。

security negative tests は S1 から S7 である。S1 undeclared capability, S2 missing or unknown classification, S3 ambient JavaScript, S4 reader macro, S5 tampered generated .mts の CID mismatch, S6 host revocation, quota, deadline, wrong target の :capability/refused, S7 write attempt against mithril-lang or non-owned scope refused である。

## Elaboration pipeline reflection

lang/elaboration-pipeline.edn の :vendored-consumers は resources/kotoba/lang/elaboration-pipeline.edn と ../amu/resources/kotoba/lang/elaboration-pipeline.edn を名指しする。lang/vendored-copies.edn も同じ二件を registry に置く。local vendor copy は authority と byte-match しなければならないため、本 PR で authority だけを変更すると multivector が drift する。amu 側の copy も本 PR の範囲外である。

したがって本 PR は lang/elaboration-pipeline.edn を変更しない。:typed-mts と :restricted-mts の pipeline entry, :contract-versions の扱い, :target-lowering の targets 拡張は lang/typed-mts-osdk.edn の :status :proposed として記録し、後続の vendored 同期 PR で反映する。同期 PR は authority と resources copy と amu copy を同一 commit で揃え、contract version の採番規則に従う。

## Implementation slices

本 PR は仕様と設計だけを置く。実装は後続 PR で行う。

| Slice | Owner repo | Content | Exit evidence |
| --- | --- | --- | --- |
| S-A | kotoba-lang/amu | pure form から :typed-mts lowering と v3 SourceMap 生成 | E1 から E3 の reverse mapping, negative control |
| S-B | kotoba-lang/amu | :restricted-mts の forbidden token scan と exact imports 検証 | S3, S4 の拒否 |
| S-C | kotoba-lang/kotoba | Capability Kit の compile-time classification 検証 | S1, S2 の拒否 |
| S-D | kotoba-lang/kotoba | host revalidation と :capability/refused trap | S6 の trap, receipt |
| S-E | kotoba-lang/kotoba-lang | elaboration-pipeline vendored 同期 | byte-match, grammar authority check |

## Residual risks

- 生成した .mts を直接 Node で実行する経路は host admission を迂回しうる。実行は admission 済み artifact だけに限定する運用が要る。
- @osdk/* の npm supply chain は exact pin と lockfile で固定する。floating range を置かない。
- generated .mts が改ざんされると SourceMap と CID の前提が崩れる。verify は source block CID と generated hash の照合を要求する。
- @osdk/vite-plugin-oac の blockData mismatch は上流未修正である。plugin を既定経路にしない。
- cost-performance は未計測であり、費用対効果の主張はできない。

## Alternatives considered

SIR ESM は閉じた計算には適するが、OSDK の高階型を検査する目的では runtime が厚く診断が遠くなる。Squint は oracle として有用だが strict 0 error に手動 JSDoc が要る実測がある。Mithril AST の手書きは冗長で strict と両立しない出力になった実測がある。ambient interop は classification と exact imports を崩すため採用しない。

## Sources

- docs/research/kotoba-osdk-ts-lowering-research-20261221.ja.md
- docs/osdk-ts-kotoba-mith-squint-research-20261207.ja.md
- lang/pure-form.ipldsch, lang/pure-form.edn, lang/capability-catalog.edn, lang/code-identity.edn, lang/form-ontology.edn
- network-awai/network-awai-apex#522, cloud-itonami/itonami#360
