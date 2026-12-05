// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {
    AccessControlUpgradeable
} from "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

/// @title SinonUpgradeable
/// @notice Base for every Sinon contract: UUPS proxy, role based access, upgrades gated by
///         UPGRADER_ROLE. Implementations lock their own initializers in the constructor.
/// @dev Each child keeps its state in its own ERC-7201 namespace. New state is appended to the
///      end of that struct, never inserted between existing fields.
abstract contract SinonUpgradeable is Initializable, AccessControlUpgradeable, UUPSUpgradeable {
    bytes32 public constant UPGRADER_ROLE = keccak256("UPGRADER_ROLE");

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /// @param admin receives DEFAULT_ADMIN_ROLE and UPGRADER_ROLE (the team multisig, not a hot key)
    function __SinonUpgradeable_init(address admin) internal onlyInitializing {
        __AccessControl_init();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(UPGRADER_ROLE, admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(UPGRADER_ROLE) {}
}
