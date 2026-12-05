// The browser-safe part of @sinon/ens, imported module by module. The package index also exports
// the verdict publisher, which pulls in @sinon/hedera (Node only: node:fs, the Hedera SDK), so the
// console must not import the index. Switch back to "@sinon/ens" once it offers a browser entry.
export { ENS_V2, PARENT_NAME } from "../../../../packages/ens/src/addresses.ts";
export { FLEET, type FleetMember } from "../../../../packages/ens/src/fleet.ts";
export { readEnsData } from "../../../../packages/ens/src/read.ts";
export {
  effectiveStatus,
  textsToVerdict,
  VERDICT_KEYS,
  type Verdict,
  type VerdictKey,
} from "../../../../packages/ens/src/verdict.ts";
