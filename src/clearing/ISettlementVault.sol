// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice The callback the clearing engine targets to apply a cleared epoch's net payments.
interface ISettlementVault {
    /// @param rvmId_ Reserved: Reactive Network overwrites the first 160 bits with the engine's address, which the
    ///        vault authenticates. The engine passes address(0).
    /// @param epoch The ledger epoch these payments settle. Used to reject replays.
    /// @param from Net payers, parallel to `to` and `amount`.
    /// @param to Net receivers.
    /// @param amount Net amounts to move inside the vault. Empty arrays settle the epoch with no payments, which
    ///        releases every participant's locked collateral.
    function applyNetting(
        address rvmId_,
        uint256 epoch,
        address[] calldata from,
        address[] calldata to,
        uint256[] calldata amount
    ) external;
}

/// @notice The collateral hooks the ObligationLedger drives. Only the bound ledger may call `lock` and `close`.
interface ICollateralVault {
    /// @notice The ledger this vault takes locks from. Immutable.
    function LEDGER() external view returns (address);

    /// @notice The token deposits and locks are denominated in.
    function TOKEN() external view returns (address);

    /// @notice Seconds after an epoch closes before anyone may unwind it if settlement has not landed.
    function SETTLEMENT_TIMEOUT() external view returns (uint64);

    /// @notice Move `amount` of `account`'s free balance into the lock for `epoch`. Reverts if the balance is short.
    function lock(uint256 epoch, address account, uint256 amount) external;

    /// @notice Record that `epoch` is closed. Starts the settlement deadline. No more locks for it after this.
    function close(uint256 epoch) external;
}
