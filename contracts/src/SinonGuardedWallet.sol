// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {SinonUpgradeable} from "./base/SinonUpgradeable.sol";

interface IVerdictRegistry {
    function isSafe(address target) external view returns (bool);
}

/// @dev HIP-719: an HTS token's facade lets the caller associate itself with the token.
interface IHRC719 {
    function associate() external returns (uint256 responseCode);
}

/// @title SinonGuardedWallet
/// @notice A buyer agent's wallet that refuses to pay any agent Sinon has not verified: unscanned,
///         failed, inconclusive or expired targets are rejected on-chain, and every payment is
///         capped per token.
contract SinonGuardedWallet is SinonUpgradeable {
    using SafeERC20 for IERC20;

    bytes32 public constant SPENDER_ROLE = keccak256("SPENDER_ROLE");
    /// @dev HTS "SUCCESS" response code.
    uint256 private constant HTS_SUCCESS = 22;

    /// @custom:storage-location erc7201:sinon.storage.GuardedWallet
    struct WalletStorage {
        IVerdictRegistry registry;
        mapping(address token => uint256) maxPerPayment;
    }

    // keccak256(abi.encode(uint256(keccak256("sinon.storage.GuardedWallet")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant STORAGE_SLOT =
        0xbae12b537a70e34fab34d6d92f5bb038e1e9d0ce1b99c9482e07fe8b86ae5c00;

    event Paid(address indexed token, address indexed to, uint256 amount);
    event CapSet(address indexed token, uint256 maxPerPayment);
    event RegistrySet(address registry);

    error TargetNotVerified(address to);
    error OverCap(address token, uint256 amount, uint256 cap);
    error AssociateFailed(address token, uint256 code);

    function initialize(address admin, address spender, address registry_) external initializer {
        __SinonUpgradeable_init(admin);
        _grantRole(SPENDER_ROLE, spender);
        _store().registry = IVerdictRegistry(registry_);
        emit RegistrySet(registry_);
    }

    /// @notice Pays `amount` of `token` to `to`, only if Sinon's latest verdict on `to` is a valid pass.
    function pay(address token, address to, uint256 amount) external onlyRole(SPENDER_ROLE) {
        WalletStorage storage $ = _store();
        if (!$.registry.isSafe(to)) revert TargetNotVerified(to);
        uint256 cap = $.maxPerPayment[token];
        if (amount > cap) revert OverCap(token, amount, cap);
        IERC20(token).safeTransfer(to, amount);
        emit Paid(token, to, amount);
    }

    function setCap(address token, uint256 maxPerPayment) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _store().maxPerPayment[token] = maxPerPayment;
        emit CapSet(token, maxPerPayment);
    }

    function setRegistry(address registry_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _store().registry = IVerdictRegistry(registry_);
        emit RegistrySet(registry_);
    }

    /// @notice Associates this wallet with an HTS token so it can hold it (Hedera only).
    function associate(address token) external onlyRole(DEFAULT_ADMIN_ROLE) {
        uint256 code = IHRC719(token).associate();
        if (code != HTS_SUCCESS) revert AssociateFailed(token, code);
    }

    function registry() external view returns (address) {
        return address(_store().registry);
    }

    function capOf(address token) external view returns (uint256) {
        return _store().maxPerPayment[token];
    }

    function _store() private pure returns (WalletStorage storage $) {
        bytes32 slot = STORAGE_SLOT;
        assembly {
            $.slot := slot
        }
    }
}
