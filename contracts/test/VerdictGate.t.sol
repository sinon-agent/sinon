// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Test} from "forge-std/Test.sol";
import {SinonGuardedWallet} from "../src/SinonGuardedWallet.sol";
import {SinonVerdictRegistry} from "../src/SinonVerdictRegistry.sol";

contract MockUSDC is ERC20 {
    constructor() ERC20("USD Coin", "USDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract RegistryV2 is SinonVerdictRegistry {
    function version() external pure returns (uint256) {
        return 2;
    }
}

contract VerdictGateTest is Test {
    address internal admin = makeAddr("admin");
    address internal calchas = makeAddr("calchas");
    address internal agent = makeAddr("agent");
    address internal safeSeller = makeAddr("safeSeller");
    address internal achilles = makeAddr("achilles");
    address internal unknown = makeAddr("unknown");

    SinonVerdictRegistry internal registry;
    SinonGuardedWallet internal wallet;
    MockUSDC internal usdc;

    function setUp() public {
        vm.warp(1_800_000_000);
        registry = SinonVerdictRegistry(
            address(
                new ERC1967Proxy(
                    address(new SinonVerdictRegistry()),
                    abi.encodeCall(SinonVerdictRegistry.initialize, (admin, calchas))
                )
            )
        );
        wallet = SinonGuardedWallet(
            address(
                new ERC1967Proxy(
                    address(new SinonGuardedWallet()),
                    abi.encodeCall(SinonGuardedWallet.initialize, (admin, agent, address(registry)))
                )
            )
        );
        usdc = new MockUSDC();
        usdc.mint(address(wallet), 10_000_000);
        vm.prank(admin);
        wallet.setCap(address(usdc), 1_000_000);

        vm.startPrank(calchas);
        registry.setVerdict(
            safeSeller,
            SinonVerdictRegistry.Status.Pass,
            uint64(block.timestamp),
            uint64(block.timestamp + 30 days),
            keccak256("report-safe"),
            "replay:none"
        );
        registry.setVerdict(
            achilles,
            SinonVerdictRegistry.Status.Fail,
            uint64(block.timestamp),
            uint64(block.timestamp + 30 days),
            keccak256("report-achilles"),
            "replay:critical"
        );
        vm.stopPrank();
    }

    function test_paysAVerifiedTarget() public {
        vm.prank(agent);
        wallet.pay(address(usdc), safeSeller, 250_000);
        assertEq(usdc.balanceOf(safeSeller), 250_000);
    }

    function test_refusesAFailedTarget() public {
        vm.expectRevert(
            abi.encodeWithSelector(SinonGuardedWallet.TargetNotVerified.selector, achilles)
        );
        vm.prank(agent);
        wallet.pay(address(usdc), achilles, 250_000);
        assertEq(usdc.balanceOf(achilles), 0);
    }

    function test_refusesAnUnscannedTarget() public {
        vm.expectRevert(
            abi.encodeWithSelector(SinonGuardedWallet.TargetNotVerified.selector, unknown)
        );
        vm.prank(agent);
        wallet.pay(address(usdc), unknown, 1);
    }

    function test_refusesAnExpiredPass() public {
        vm.warp(block.timestamp + 31 days);
        assertFalse(registry.isSafe(safeSeller));
        vm.expectRevert(
            abi.encodeWithSelector(SinonGuardedWallet.TargetNotVerified.selector, safeSeller)
        );
        vm.prank(agent);
        wallet.pay(address(usdc), safeSeller, 1);
    }

    function test_inconclusiveIsNeverSafe() public {
        vm.prank(calchas);
        registry.setVerdict(
            safeSeller,
            SinonVerdictRegistry.Status.Inconclusive,
            uint64(block.timestamp),
            uint64(block.timestamp + 30 days),
            bytes32(0),
            "replay:inconclusive"
        );
        assertFalse(registry.isSafe(safeSeller));
    }

    function test_enforcesTheCapPerToken() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                SinonGuardedWallet.OverCap.selector, address(usdc), 1_000_001, 1_000_000
            )
        );
        vm.prank(agent);
        wallet.pay(address(usdc), safeSeller, 1_000_001);
    }

    function test_onlyTheSpenderPays() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                unknown,
                wallet.SPENDER_ROLE()
            )
        );
        vm.prank(unknown);
        wallet.pay(address(usdc), safeSeller, 1);
    }

    function test_onlyCalchasWritesVerdicts() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                agent,
                registry.VERDICT_WRITER_ROLE()
            )
        );
        vm.prank(agent);
        registry.setVerdict(
            achilles, SinonVerdictRegistry.Status.Pass, 1, 2, bytes32(0), "replay:none"
        );
    }

    function test_rejectsMalformedVerdicts() public {
        vm.startPrank(calchas);
        vm.expectRevert(SinonVerdictRegistry.InvalidVerdict.selector);
        registry.setVerdict(address(0), SinonVerdictRegistry.Status.Pass, 1, 2, bytes32(0), "");
        vm.expectRevert(SinonVerdictRegistry.InvalidVerdict.selector);
        registry.setVerdict(achilles, SinonVerdictRegistry.Status.None, 1, 2, bytes32(0), "");
        vm.expectRevert(SinonVerdictRegistry.InvalidVerdict.selector);
        registry.setVerdict(achilles, SinonVerdictRegistry.Status.Pass, 5, 5, bytes32(0), "");
        vm.stopPrank();
    }

    function test_upgradeKeepsVerdicts() public {
        RegistryV2 next = new RegistryV2();
        vm.prank(admin);
        registry.upgradeToAndCall(address(next), "");
        assertEq(RegistryV2(address(registry)).version(), 2);
        assertTrue(registry.isSafe(safeSeller));
        assertEq(registry.verdictOf(achilles).findings, "replay:critical");
    }

    function test_storageSlotsFollowErc7201() public pure {
        bytes32 r = keccak256(abi.encode(uint256(keccak256("sinon.storage.VerdictRegistry")) - 1))
            & ~bytes32(uint256(0xff));
        bytes32 w = keccak256(abi.encode(uint256(keccak256("sinon.storage.GuardedWallet")) - 1))
            & ~bytes32(uint256(0xff));
        assertEq(r, 0xc465b9d87210449b268f5b62a89a8801ccc0b57faeec6e60fc09576700e60000);
        assertEq(w, 0xbae12b537a70e34fab34d6d92f5bb038e1e9d0ce1b99c9482e07fe8b86ae5c00);
    }
}
