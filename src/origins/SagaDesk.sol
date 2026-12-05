// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IERC20Minimal } from "../interfaces/IERC20Minimal.sol";

/// @title SagaDesk
/// @notice Wrackline's saga origin on Base Sepolia. An agent opens a saga by escrowing funds for a multi-step job. The
///         saga ends one of three ways:
///         - `complete`: the job finished; the escrow goes to the recipient (`SagaCompleted`, not watched).
///         - `recover`: the job failed and was recovered; the escrow returns to the agent (`SagaRecovered`).
///         - `rollBack`: the job was abandoned cleanly; the escrow returns to the agent (`SagaRolledBack`).
///         A Wrackline watch on Reactive Lasna hears `SagaRecovered` and `SagaRolledBack` and proves them on Base
///         Sepolia, where a payout committed to the saga, and optionally to one of the two outcomes, is released.
///
///         The saga id is derived from the agent and a label: `sagaIdOf(agent, label)`. Only that agent can open it
///         and end it, so nobody else can produce an outcome event for it.
contract SagaDesk {
    enum Status {
        None,
        Open,
        Completed,
        Recovered,
        RolledBack
    }

    struct Saga {
        address agent;
        address token;
        uint128 amount;
        uint64 deadline;
        Status status;
    }

    event SagaOpened(bytes32 indexed sagaId, address indexed agent, address token, uint256 amount, uint64 deadline);
    event SagaCompleted(bytes32 indexed sagaId, address indexed recipient, uint256 amount);
    /// @dev LOG3. Data: amount, then the reason string. Watched.
    event SagaRecovered(bytes32 indexed sagaId, address indexed agent, uint256 amount, string reason);
    /// @dev LOG3. Same shape as `SagaRecovered`. Watched.
    event SagaRolledBack(bytes32 indexed sagaId, address indexed agent, uint256 amount, string reason);

    /// @notice Longest a saga may stay open: 30 days.
    uint64 public constant MAX_TIMEOUT = 30 days;

    mapping(bytes32 sagaId => Saga) private _sagas;

    error InvalidSaga();
    error AlreadyOpened(bytes32 sagaId);
    error NotOpen(bytes32 sagaId);
    error NotAgent(address caller);
    error TransferFailed();
    error ReasonTooLong();

    /// @notice The saga id `agent` opens under `label` on this contract and chain.
    function sagaIdOf(address agent, bytes32 label) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), agent, label));
    }

    function sagaOf(bytes32 sagaId) external view returns (Saga memory) {
        return _sagas[sagaId];
    }

    /// @notice Escrow `amount` of `token` for a saga that must end within `timeout` seconds. The sender is the agent.
    function open(bytes32 label, address token, uint128 amount, uint64 timeout) external returns (bytes32 sagaId) {
        if (amount == 0 || token.code.length == 0 || timeout == 0 || timeout > MAX_TIMEOUT) revert InvalidSaga();
        sagaId = sagaIdOf(msg.sender, label);
        Saga storage s = _sagas[sagaId];
        if (s.status != Status.None) revert AlreadyOpened(sagaId);
        // forge-lint: disable-next-line(unsafe-typecast)
        uint64 deadline = uint64(block.timestamp) + timeout;
        s.agent = msg.sender;
        s.token = token;
        s.amount = amount;
        s.deadline = deadline;
        s.status = Status.Open;

        uint256 before = IERC20Minimal(token).balanceOf(address(this));
        _call(token, abi.encodeCall(IERC20Minimal.transferFrom, (msg.sender, address(this), amount)));
        if (IERC20Minimal(token).balanceOf(address(this)) - before != amount) revert TransferFailed();
        emit SagaOpened(sagaId, msg.sender, token, amount, deadline);
    }

    /// @notice The job finished: pay the escrow to `recipient`.
    function complete(bytes32 sagaId, address recipient) external {
        if (recipient == address(0)) revert InvalidSaga();
        Saga storage s = _end(sagaId, Status.Completed);
        _call(s.token, abi.encodeCall(IERC20Minimal.transfer, (recipient, s.amount)));
        emit SagaCompleted(sagaId, recipient, s.amount);
    }

    /// @notice The job failed and was recovered: return the escrow to the agent and emit `SagaRecovered`.
    function recover(bytes32 sagaId, string calldata reason) external {
        Saga storage s = _endWithReason(sagaId, Status.Recovered, reason);
        emit SagaRecovered(sagaId, s.agent, s.amount, reason);
    }

    /// @notice The job was abandoned cleanly: return the escrow to the agent and emit `SagaRolledBack`. The agent may call
    ///         it at any time; anyone may call it once the deadline has passed.
    function rollBack(bytes32 sagaId, string calldata reason) external {
        Saga storage s = _endWithReason(sagaId, Status.RolledBack, reason);
        emit SagaRolledBack(sagaId, s.agent, s.amount, reason);
    }

    function _endWithReason(bytes32 sagaId, Status to, string calldata reason) private returns (Saga storage s) {
        if (bytes(reason).length > 256) revert ReasonTooLong();
        s = _end(sagaId, to);
        _call(s.token, abi.encodeCall(IERC20Minimal.transfer, (s.agent, s.amount)));
    }

    function _end(bytes32 sagaId, Status to) private returns (Saga storage s) {
        s = _sagas[sagaId];
        if (s.status != Status.Open) revert NotOpen(sagaId);
        // The agent ends its saga. After the deadline anyone may roll it back, so an escrow can never be stuck.
        if (msg.sender != s.agent && !(to == Status.RolledBack && block.timestamp > s.deadline)) {
            revert NotAgent(msg.sender);
        }
        s.status = to;
    }

    function _call(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }
}
