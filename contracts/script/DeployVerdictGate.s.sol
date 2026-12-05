// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {Script, console2} from "forge-std/Script.sol";
import {SinonGuardedWallet} from "../src/SinonGuardedWallet.sol";
import {SinonVerdictRegistry} from "../src/SinonVerdictRegistry.sol";

/// Deploys the verdict registry and one guarded wallet behind UUPS proxies.
///   forge script script/DeployVerdictGate.s.sol --rpc-url hedera_testnet --broadcast
/// Env: DEPLOYER_PRIVATE_KEY, ADMIN_ADDRESS (team, holds admin + upgrader), CALCHAS_ADDRESS
/// (verdict writer), SPENDER_ADDRESS (the buyer agent), USDC_ADDRESS, USDC_CAP (atomic units).
/// Associating the wallet with USDC is a separate admin call (`associate`) after deploy.
contract DeployVerdictGate is Script {
    function run() external {
        address admin = vm.envAddress("ADMIN_ADDRESS");
        address calchas = vm.envAddress("CALCHAS_ADDRESS");
        address spender = vm.envAddress("SPENDER_ADDRESS");

        vm.startBroadcast(vm.envUint("DEPLOYER_PRIVATE_KEY"));
        SinonVerdictRegistry registryImpl = new SinonVerdictRegistry();
        SinonVerdictRegistry registry = SinonVerdictRegistry(
            address(
                new ERC1967Proxy(
                    address(registryImpl),
                    abi.encodeCall(SinonVerdictRegistry.initialize, (admin, calchas))
                )
            )
        );
        SinonGuardedWallet walletImpl = new SinonGuardedWallet();
        SinonGuardedWallet wallet = SinonGuardedWallet(
            address(
                new ERC1967Proxy(
                    address(walletImpl),
                    abi.encodeCall(
                        SinonGuardedWallet.initialize, (admin, spender, address(registry))
                    )
                )
            )
        );
        vm.stopBroadcast();

        console2.log("SinonVerdictRegistry impl ", address(registryImpl));
        console2.log("SinonVerdictRegistry proxy", address(registry));
        console2.log("SinonGuardedWallet impl   ", address(walletImpl));
        console2.log("SinonGuardedWallet proxy  ", address(wallet));
    }
}
