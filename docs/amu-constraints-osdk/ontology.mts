// OSDK view of the amu native-compiler constraints met by the KOTOBA-1017
// native incidence port. Same frame as docs/agents-ci-osdk-review-20261205.ja.md:
// objects, links and actions over the observations; nothing here is a gate.
import { defineCreateObjectAction, defineLink, defineObject } from "@osdk/maker";

const string = { type: "string" } as const;
const integer = { type: "integer" } as const;
const boolean = { type: "boolean" } as const;

/** One constraint of the amu native typed compiler, as met in practice. */
export const amuConstraint = defineObject({
  apiName: "AmuConstraint",
  displayName: "Amu Constraint",
  pluralDisplayName: "Amu Constraints",
  primaryKeyPropertyApiName: "constraintId",
  titlePropertyApiName: "summary",
  properties: {
    constraintId: string,
    summary: string,
    kind: string, // limit | unlowered | diagnostic | control-flow | reader | toolchain
    source: string, // where amu states it (file:line) or "observed"
    earlierClaim: string, // what the 2026-12-05 session report said
    verdict: string, // confirmed | corrected | narrowed
  },
});

/** A probe program and its outcome on one amu revision. */
export const constraintProbe = defineObject({
  apiName: "ConstraintProbe",
  displayName: "Constraint Probe",
  pluralDisplayName: "Constraint Probes",
  primaryKeyPropertyApiName: "probeRunId",
  titlePropertyApiName: "probe",
  properties: {
    probeRunId: string, // <amu>/<probe>
    probe: string,
    constraintId: string,
    amuRevision: string,
    cliSha256: string,
    checkResult: string,
    runResult: string,
    constraintHolds: boolean,
  },
});

/** How kotoba.lang.incidence lives with a constraint, and what it costs. */
export const workaround = defineObject({
  apiName: "Workaround",
  displayName: "Workaround",
  pluralDisplayName: "Workarounds",
  primaryKeyPropertyApiName: "workaroundId",
  titlePropertyApiName: "summary",
  properties: {
    workaroundId: string,
    constraintId: string,
    summary: string,
    location: string,
    sourceLines: integer,
    removableWhen: string,
  },
});

export const constraintProbes = defineLink({
  apiName: "constraintProbes",
  one: { object: amuConstraint, metadata: { apiName: "constraint", displayName: "Constraint", pluralDisplayName: "Constraints", visibility: "NORMAL" } },
  toMany: { object: constraintProbe, metadata: { apiName: "probes", displayName: "Probes", pluralDisplayName: "Probes", visibility: "NORMAL" } },
  manyForeignKeyProperty: "constraintId",
});

export const constraintWorkarounds = defineLink({
  apiName: "constraintWorkarounds",
  one: { object: amuConstraint, metadata: { apiName: "constraint", displayName: "Constraint", pluralDisplayName: "Constraints", visibility: "NORMAL" } },
  toMany: { object: workaround, metadata: { apiName: "workarounds", displayName: "Workarounds", pluralDisplayName: "Workarounds", visibility: "NORMAL" } },
  manyForeignKeyProperty: "constraintId",
});

export const recordProbe = defineCreateObjectAction({ objectType: constraintProbe });
