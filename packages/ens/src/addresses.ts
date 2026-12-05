import type { Address } from "viem";

/** ENSv2 deployments (read from @ensdomains/ensjs chain config and checked on-chain, 5 Dec 2026). */
export const ENS_V2 = {
  sepolia: {
    chainId: 11155111,
    ethRegistrar: "0xf633e7FC17e2bbE0D0965D18ec1821dcB754a3d3",
    ethRegistry: "0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4",
    verifiableFactory: "0xDa70306C98E97eCe36F997a21368e53298572991",
    permissionedResolverImpl: "0x115eb53F0c60696633855F90b138178Fb40b2b2C",
    userRegistryImpl: "0x0822d199699f0a9D378617817a1439663234a126",
    universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
    /** Circle USDC, accepted by the rent price oracle. */
    usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  },
} as const satisfies Record<string, Record<string, Address | number>>;

export const PARENT_NAME = "sinonai.eth";
