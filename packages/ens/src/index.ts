// Browser-safe entry: viem and zod only. Anything that needs Node (node:crypto, the Hedera SDK,
// HCS) lives in "@sinon/ens/node". src/entry.test.ts keeps it that way.
export { ENS_V2, PARENT_NAME } from "./addresses.ts";
export {
  ERC8004_ABI,
  ERC8004_IDENTITY_REGISTRY,
  fromDataUri,
  type SinonRegistrationInput,
  sinonRegistrationFile,
  toDataUri,
} from "./erc8004.ts";
export {
  type EvolutionAction,
  type EvolutionPolicy,
  evolve,
  FLEET,
  type FleetMember,
  type VariantScore,
  variantNumber,
} from "./fleet.ts";
export {
  evmAddressOf,
  type GateNetwork,
  type GateStatus,
  gateStatusCode,
  HEDERA_GATE,
  type HederaVerdict,
  longZeroAddress,
  readHederaVerdict,
  VERDICT_REGISTRY_ABI,
  writeHederaVerdict,
} from "./gate.ts";
export {
  type AccountProof,
  agentRegistrationKey,
  encodeAccounts,
  erc7930,
  paymentPreference,
  recordCalls,
  signAccountProof,
  verifyAccountProof,
} from "./identity.ts";
export { ensPublicClient, readEnsData, readVerdict, readVerdictTexts } from "./read.ts";
export { createSubname, multicall, SUBNAME_OWNER_ROLES, subnameExists } from "./registry.ts";
export {
  effectiveStatus,
  textsToVerdict,
  VERDICT_KEYS,
  Verdict,
  type VerdictKey,
  verdictToTexts,
} from "./verdict.ts";
export { writeVerdict } from "./write.ts";
