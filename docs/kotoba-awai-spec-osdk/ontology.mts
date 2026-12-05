// OSDK view of the Kotoba and Awai specifications (KOTOBA-1027).
// Same frame as docs/amu-constraints-osdk/ and docs/agents-ci-osdk-review-20261205.ja.md:
// objects, links and actions over what the documents and the code say. Nothing
// here is a gate, a grant or a decision; owner decisions stay in the documents.
import { defineCreateObjectAction, defineLink, defineObject } from "@osdk/maker";

const string = { type: "string" } as const;
const integer = { type: "integer" } as const;
const boolean = { type: "boolean" } as const;

/** A specification document at one pinned revision. */
export const specDocument = defineObject({
  apiName: "SpecDocument",
  displayName: "Spec Document",
  pluralDisplayName: "Spec Documents",
  primaryKeyPropertyApiName: "docId",
  titlePropertyApiName: "title",
  properties: {
    docId: string,
    title: string,
    system: string, // kotoba | awai | workspace
    repo: string, // org/repo, or "workspace" for the untracked github/AGENTS.md
    path: string,
    revision: string, // git commit, or sha256 prefix for an untracked file
    kind: string, // contract | adr | agents | index | decision | edn-spec | prose-spec | code
    status: string, // as the document states it (accepted, proposed, guide, ...)
  },
});

/** One rule that the specifications state, independent of where. */
export const specRule = defineObject({
  apiName: "SpecRule",
  displayName: "Spec Rule",
  pluralDisplayName: "Spec Rules",
  primaryKeyPropertyApiName: "ruleId",
  titlePropertyApiName: "summary",
  properties: {
    ruleId: string,
    summary: string,
    topic: string, // app-boundary | consent | runtime-closure | platform | classification | separation | naming | authority
    decidedBy: string, // owner decision reference as written, or "unknown"
  },
});

/** Where a document states a rule, and how that statement relates to the canonical one. */
export const ruleStatement = defineObject({
  apiName: "RuleStatement",
  displayName: "Rule Statement",
  pluralDisplayName: "Rule Statements",
  primaryKeyPropertyApiName: "statementId",
  titlePropertyApiName: "excerpt",
  properties: {
    statementId: string,
    ruleId: string,
    docId: string,
    lines: string, // "16" or "39-46"
    role: string, // canonical | summary | copy | origin | reference | implementation
    excerpt: string, // paraphrase, not a quote
    agreement: string, // agrees | diverges | stale | scope-differs | omits | unknown
    note: string,
  },
});

/** A part of the Kotoba or Awai system, with its role in the five-role split. */
export const component = defineObject({
  apiName: "Component",
  displayName: "Component",
  pluralDisplayName: "Components",
  primaryKeyPropertyApiName: "componentId",
  titlePropertyApiName: "name",
  properties: {
    componentId: string,
    name: string,
    system: string, // kotoba | awai
    role: string, // static-hosting | browser-runtime | remote-service | bot-fleet | build-release | control-plane | language | os | store-host
    lineage: string, // native | otehon | shared | product
    specDocId: string,
  },
});

/** A dependency of one component on another, as a document or the code states it. */
export const dependency = defineObject({
  apiName: "Dependency",
  displayName: "Dependency",
  pluralDisplayName: "Dependencies",
  primaryKeyPropertyApiName: "dependencyId",
  titlePropertyApiName: "summary",
  properties: {
    dependencyId: string,
    fromComponentId: string,
    toComponentId: string,
    summary: string,
    evidence: string, // repo:path:line
    toStatus: string, // status of what is depended on (implemented | proposed | ...)
  },
});

/** A product category of JUN-1416: Itonami dapp, Awai app, or neither. */
export const productClass = defineObject({
  apiName: "ProductClass",
  displayName: "Product Class",
  pluralDisplayName: "Product Classes",
  primaryKeyPropertyApiName: "classId",
  titlePropertyApiName: "name",
  properties: {
    classId: string,
    name: string,
    hasBot: boolean,
    requiresWalletAndDid: boolean,
    form: string,
  },
});

/** One product repository, classified by the JUN-1416 rule from its tree (computed). */
export const product = defineObject({
  apiName: "Product",
  displayName: "Product",
  pluralDisplayName: "Products",
  primaryKeyPropertyApiName: "repo",
  titlePropertyApiName: "repo",
  properties: {
    repo: string,
    revision: string,
    hermesProfiles: integer,
    itonamiProfiles: integer,
    tauriFiles: integer,
    classId: string,
  },
});

/** A claim in a document that the code can confirm or refute (Code first). */
export const codeCheck = defineObject({
  apiName: "CodeCheck",
  displayName: "Code Check",
  pluralDisplayName: "Code Checks",
  primaryKeyPropertyApiName: "checkId",
  titlePropertyApiName: "claim",
  properties: {
    checkId: string,
    ruleId: string,
    docId: string,
    lines: string,
    claim: string,
    probe: string, // path-exists | path-absent | grep | blob-equal
    repo: string,
    target: string, // path, or path|pattern for grep
    expect: string, // what the document implies
    result: string, // computed: holds | fails | unknown
    observed: string, // computed
  },
});

const one = (apiName: string, displayName: string) =>
  ({ apiName, displayName, pluralDisplayName: displayName + "s", visibility: "NORMAL" }) as const;

export const ruleStatements = defineLink({
  apiName: "ruleStatements",
  one: { object: specRule, metadata: one("rule", "Rule") },
  toMany: { object: ruleStatement, metadata: one("statements", "Statement") },
  manyForeignKeyProperty: "ruleId",
});

export const documentStatements = defineLink({
  apiName: "documentStatements",
  one: { object: specDocument, metadata: one("document", "Document") },
  toMany: { object: ruleStatement, metadata: one("documentStatements", "Document Statement") },
  manyForeignKeyProperty: "docId",
});

export const ruleCodeChecks = defineLink({
  apiName: "ruleCodeChecks",
  one: { object: specRule, metadata: one("checkedRule", "Checked Rule") },
  toMany: { object: codeCheck, metadata: one("codeChecks", "Code Check") },
  manyForeignKeyProperty: "ruleId",
});

export const componentSpec = defineLink({
  apiName: "componentSpec",
  one: { object: specDocument, metadata: one("specDocument", "Spec Document") },
  toMany: { object: component, metadata: one("components", "Component") },
  manyForeignKeyProperty: "specDocId",
});

export const dependencyFrom = defineLink({
  apiName: "dependencyFrom",
  one: { object: component, metadata: one("dependent", "Dependent") },
  toMany: { object: dependency, metadata: one("dependsOn", "Depends On") },
  manyForeignKeyProperty: "fromComponentId",
});

export const dependencyTo = defineLink({
  apiName: "dependencyTo",
  one: { object: component, metadata: one("dependedOn", "Depended On") },
  toMany: { object: dependency, metadata: one("dependedBy", "Depended By") },
  manyForeignKeyProperty: "toComponentId",
});

export const classProducts = defineLink({
  apiName: "classProducts",
  one: { object: productClass, metadata: one("productClass", "Product Class") },
  toMany: { object: product, metadata: one("products", "Product") },
  manyForeignKeyProperty: "classId",
});

export const recordStatement = defineCreateObjectAction({ objectType: ruleStatement });
export const recordCodeCheck = defineCreateObjectAction({ objectType: codeCheck });
