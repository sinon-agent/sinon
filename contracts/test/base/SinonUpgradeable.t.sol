// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Test} from "forge-std/Test.sol";
import {SinonUpgradeable} from "../../src/base/SinonUpgradeable.sol";

contract MockV1 is SinonUpgradeable {
    function initialize(address admin) external initializer {
        __SinonUpgradeable_init(admin);
    }

    function version() external pure virtual returns (uint256) {
        return 1;
    }
}

contract MockV2 is MockV1 {
    function version() external pure override returns (uint256) {
        return 2;
    }
}

contract SinonUpgradeableTest is Test {
    address internal admin = makeAddr("admin");
    address internal stranger = makeAddr("stranger");
    MockV1 internal proxied;

    function setUp() public {
        MockV1 impl = new MockV1();
        proxied = MockV1(
            address(new ERC1967Proxy(address(impl), abi.encodeCall(MockV1.initialize, (admin))))
        );
    }

    function test_implementationCannotBeInitialized() public {
        MockV1 impl = new MockV1();
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        impl.initialize(admin);
    }

    function test_proxyCannotBeInitializedTwice() public {
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        proxied.initialize(stranger);
    }

    function test_upgraderCanUpgrade() public {
        MockV2 next = new MockV2();
        vm.prank(admin);
        proxied.upgradeToAndCall(address(next), "");
        assertEq(proxied.version(), 2);
    }

    function test_strangerCannotUpgrade() public {
        MockV2 next = new MockV2();
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                stranger,
                proxied.UPGRADER_ROLE()
            )
        );
        vm.prank(stranger);
        proxied.upgradeToAndCall(address(next), "");
    }
}
