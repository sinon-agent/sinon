// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {SinonUpgradeable} from "./base/SinonUpgradeable.sol";

/// @title SinonVerdictRegistry
/// @notice Sinon's verdicts on Hedera, so contracts on Hedera can act on them (ENS holds the same
///         verdicts on Ethereum, where Hedera contracts cannot read them). Only Calchas writes.
/// @dev A target is the EVM address of the agent's payment account (its alias, or the long-zero
///      address of its account id).
contract SinonVerdictRegistry is SinonUpgradeable {
    bytes32 public constant VERDICT_WRITER_ROLE = keccak256("VERDICT_WRITER_ROLE");

    enum Status {
        None,
        Pass,
        Fail,
        Inconclusive
    }

    struct Verdict {
        Status status;
        uint64 lastScan;
        uint64 expires;
        bytes32 reportHash;
        string findings;
    }

    /// @custom:storage-location erc7201:sinon.storage.VerdictRegistry
    struct RegistryStorage {
        mapping(address target => Verdict) verdicts;
    }

    // keccak256(abi.encode(uint256(keccak256("sinon.storage.VerdictRegistry")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant STORAGE_SLOT =
        0xc465b9d87210449b268f5b62a89a8801ccc0b57faeec6e60fc09576700e60000;

    event VerdictSet(
        address indexed target,
        Status status,
        uint64 lastScan,
        uint64 expires,
        bytes32 reportHash,
        string findings
    );

    error InvalidVerdict();

    function initialize(address admin, address writer) external initializer {
        __SinonUpgradeable_init(admin);
        _grantRole(VERDICT_WRITER_ROLE, writer);
    }

    function setVerdict(
        address target,
        Status status,
        uint64 lastScan,
        uint64 expires,
        bytes32 reportHash,
        string calldata findings
    ) external onlyRole(VERDICT_WRITER_ROLE) {
        if (target == address(0) || status == Status.None || expires <= lastScan) {
            revert InvalidVerdict();
        }
        _store().verdicts[target] = Verdict(status, lastScan, expires, reportHash, findings);
        emit VerdictSet(target, status, lastScan, expires, reportHash, findings);
    }

    function verdictOf(address target) external view returns (Verdict memory) {
        return _store().verdicts[target];
    }

    /// @notice True only for a pass that has not expired. Unscanned, failed, inconclusive or
    ///         expired targets are never safe.
    function isSafe(address target) public view returns (bool) {
        Verdict storage v = _store().verdicts[target];
        return v.status == Status.Pass && block.timestamp < v.expires;
    }

    function _store() private pure returns (RegistryStorage storage $) {
        bytes32 slot = STORAGE_SLOT;
        assembly {
            $.slot := slot
        }
    }
}
