// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice The callback the clearing engine targets to apply a cleared epoch's net payments.
interface ISettlementVault {
    /// @param rvmId_ Reserved: Reactive Network overwrites the first 160 bits with the engine's address, which the
    ///        vault authenticates. The engine passes address(0).
    /// @param epoch The ledger epoch these payments settle. Used to reject replays.
    /// @param from Net payers, parallel to `to` and `amount`.
    /// @param to Net receivers.
    /// @param amount Net amounts to move inside the vault.
    function applyNetting(
        address rvmId_,
        uint256 epoch,
        address[] calldata from,
        address[] calldata to,
        uint256[] calldata amount
    ) external;
}
