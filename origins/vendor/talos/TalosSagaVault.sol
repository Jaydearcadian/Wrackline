// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IERC20Minimal {
    function balanceOf(address account) external view returns (uint256);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

/// @notice Bounded escrow state machine for the TALOS STN recovery proof.
/// @dev This contract does not claim cross-venue atomicity or arbitrary DEX
/// unwinding. Forward effects are represented by exact, precommitted token
/// transfers to an approved route. A production venue adapter must provide the
/// external execution evidence that accompanies those transfers.
contract TalosSagaVault {
    bytes32 private constant COVENANT_DOMAIN = keccak256("TALOS_RECOVERY_COVENANT_V1");

    enum SagaState {
        NON_EXISTENT,
        ESCROWED,
        DISPATCHED,
        CONFIRMED,
        UNWINDING,
        ROLLED_BACK,
        CONTAINED,
        RECOVERED
    }

    struct Saga {
        address agent;
        address collateralToken;
        uint256 collateralAmount; // exact amount still held by the vault
        uint256 reservedAmount; // exact amount received at initiation
        uint256 forwardEffect;
        uint256 validFees;
        uint256 deadline;
        address recoveryRecipient;
        address settlementRecipient;
        address forwardRecipient;
        address feeRecipient;
        bytes32 recoveryRouteId;
        bytes32 routeCommitment;
        bytes32 covenantId;
        uint256 maxCompensation;
        bytes32 forwardEvidenceHash;
        SagaState state;
    }

    mapping(bytes32 => Saga) private sagas;
    mapping(address => bool) public isRelayer;
    address public immutable owner;
    uint256 private _guard = 1;

    error Unauthorized();
    error InvalidSagaState();
    error SagaAlreadyExists();
    error DeadlineNotExceeded();
    error InvalidAmount();
    error InvalidRoute();
    error InvalidToken();
    error InvalidRecipient();
    error EvidenceRequired();
    error ForwardEffectExceedsEscrow();
    error UnexpectedTokenAmount();
    error InvalidUnwindParams();
    error TransferFailed();
    error Reentrancy();

    event RelayerUpdated(address indexed relayer, bool enabled);
    event SagaEscrowed(bytes32 indexed sagaId, address indexed agent, uint256 amount, uint256 deadline, bytes32 recoveryRouteId);
    event SagaRoutesCommitted(
        bytes32 indexed sagaId,
        address indexed settlementRecipient,
        address forwardRecipient,
        address feeRecipient,
        bytes32 routeCommitment
    );
    event RecoveryCovenantCommitted(
        bytes32 indexed sagaId,
        bytes32 indexed covenantId,
        uint256 maxCompensation,
        uint256 deadline,
        bytes32 routeCommitment,
        bytes32 recoveryRouteId
    );
    event SagaDispatched(bytes32 indexed sagaId);
    event SagaForwardEffect(
        bytes32 indexed sagaId,
        uint256 forwardAmount,
        uint256 feeAmount,
        uint256 remainingAmount,
        bytes32 evidenceHash
    );
    event SagaConfirmed(bytes32 indexed sagaId, address indexed marketVault, uint256 amount);
    event SagaRolledBack(bytes32 indexed sagaId, address indexed agent, uint256 amount, string faultReason);
    event SagaRecovered(bytes32 indexed sagaId, address indexed agent, uint256 amount, string faultReason);
    event SagaContained(bytes32 indexed sagaId, uint256 unresolvedAmount, string faultReason);

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    modifier onlyRelayer() {
        if (!isRelayer[msg.sender]) revert Unauthorized();
        _;
    }

    modifier nonReentrant() {
        if (_guard != 1) revert Reentrancy();
        _guard = 2;
        _;
        _guard = 1;
    }

    constructor() {
        owner = msg.sender;
        isRelayer[msg.sender] = true;
    }

    function setRelayer(address relayer, bool enabled) external onlyOwner {
        if (relayer == address(0)) revert InvalidRecipient();
        isRelayer[relayer] = enabled;
        emit RelayerUpdated(relayer, enabled);
    }

    /// @notice Read-only reconciliation surface for KeeperHub and indexers.
    /// @dev The original six-field shape is preserved for existing workflow
    /// consumers. Extended accounting is available through getSagaAccounting.
    function getSagaState(bytes32 sagaId) external view returns (
        SagaState state,
        uint256 remainingAmount,
        uint256 deadline,
        address agent,
        address recoveryRecipient,
        bytes32 recoveryRouteId
    ) {
        Saga memory saga = sagas[sagaId];
        return (saga.state, saga.collateralAmount, saga.deadline, saga.agent, saga.recoveryRecipient, saga.recoveryRouteId);
    }

    /// @notice Full accounting and route commitment surface for reconciliation.
    function getSagaAccounting(bytes32 sagaId) external view returns (
        SagaState state,
        uint256 reservedAmount,
        uint256 remainingAmount,
        uint256 forwardEffect,
        uint256 validFees,
        uint256 deadline
    ) {
        Saga memory saga = sagas[sagaId];
        return (
            saga.state,
            saga.reservedAmount,
            saga.collateralAmount,
            saga.forwardEffect,
            saga.validFees,
            saga.deadline
        );
    }

    /// @notice Route and evidence commitments for independent reconciliation.
    function getSagaRoutes(bytes32 sagaId) external view returns (
        address settlementRecipient,
        address forwardRecipient,
        address feeRecipient,
        bytes32 recoveryRouteId,
        bytes32 routeCommitment,
        bytes32 forwardEvidenceHash
    ) {
        Saga memory saga = sagas[sagaId];
        return (
            saga.settlementRecipient,
            saga.forwardRecipient,
            saga.feeRecipient,
            saga.recoveryRouteId,
            saga.routeCommitment,
            saga.forwardEvidenceHash
        );
    }

    /// @notice The explicit Recovery Covenant committed for a Saga.
    /// @dev The route commitment binds the asset, amount, deadline, and all
    /// destinations. The covenant ID is supplied by the typed client when the
    /// caller uses initiateSagaWithCovenant, or derived here for legacy calls.
    function getRecoveryCovenant(bytes32 sagaId) external view returns (
        bytes32 covenantId,
        bytes32 boundSagaId,
        address agent,
        address collateralToken,
        uint256 reservedAmount,
        uint256 maxCompensation,
        uint256 deadline,
        bytes32 recoveryRouteId,
        bytes32 routeCommitment
    ) {
        Saga memory saga = sagas[sagaId];
        return (
            saga.covenantId,
            sagaId,
            saga.agent,
            saga.collateralToken,
            saga.reservedAmount,
            saga.maxCompensation,
            saga.deadline,
            saga.recoveryRouteId,
            saga.routeCommitment
        );
    }

    /// @notice Safe default: all routes return to the initiating agent.
    function initiateSaga(bytes32 sagaId, address token, uint256 amount, uint256 timeoutSeconds) external nonReentrant {
        _initiateSaga(sagaId, bytes32(0), token, amount, timeoutSeconds, msg.sender, msg.sender, msg.sender);
    }

    /// @notice Initiate a Saga with all destinations committed before dispatch.
    function initiateSagaWithRoutes(
        bytes32 sagaId,
        address token,
        uint256 amount,
        uint256 timeoutSeconds,
        address settlementRecipient,
        address forwardRecipient,
        address feeRecipient
    ) external nonReentrant {
        _initiateSaga(sagaId, bytes32(0), token, amount, timeoutSeconds, settlementRecipient, forwardRecipient, feeRecipient);
    }

    /// @notice Initiate a Saga while explicitly committing the offchain
    /// Recovery Covenant identifier produced by the typed TALOS client.
    /// @dev The route commitment is still computed onchain and binds the
    /// actual asset, amount, deadline, and destinations. The supplied ID is
    /// an identity link, not permission to alter those bounds.
    function initiateSagaWithCovenant(
        bytes32 sagaId,
        bytes32 covenantId,
        address token,
        uint256 amount,
        uint256 timeoutSeconds,
        address settlementRecipient,
        address forwardRecipient,
        address feeRecipient
    ) external nonReentrant {
        if (covenantId == bytes32(0)) revert InvalidRoute();
        _initiateSaga(sagaId, covenantId, token, amount, timeoutSeconds, settlementRecipient, forwardRecipient, feeRecipient);
    }

    function _initiateSaga(
        bytes32 sagaId,
        bytes32 covenantId,
        address token,
        uint256 amount,
        uint256 timeoutSeconds,
        address settlementRecipient,
        address forwardRecipient,
        address feeRecipient
    ) internal {
        if (sagas[sagaId].state != SagaState.NON_EXISTENT) revert SagaAlreadyExists();
        if (token == address(0) || amount == 0 || timeoutSeconds == 0) revert InvalidAmount();
        if (token.code.length == 0) revert InvalidToken();
        if (
            settlementRecipient == address(0) ||
            forwardRecipient == address(0) ||
            feeRecipient == address(0) ||
            settlementRecipient == address(this) ||
            forwardRecipient == address(this) ||
            feeRecipient == address(this)
        ) revert InvalidRecipient();

        uint256 deadline = block.timestamp + timeoutSeconds;
        Saga storage saga = sagas[sagaId];
        saga.agent = msg.sender;
        saga.collateralToken = token;
        // Provisional accounting is written before the token call. The exact
        // balance check below reverts the whole transaction if the promised
        // amount is not received, restoring this state atomically.
        saga.collateralAmount = amount;
        saga.reservedAmount = amount;
        saga.forwardEffect = 0;
        saga.validFees = 0;
        saga.deadline = deadline;
        saga.recoveryRecipient = msg.sender;
        saga.settlementRecipient = settlementRecipient;
        saga.forwardRecipient = forwardRecipient;
        saga.feeRecipient = feeRecipient;
        saga.recoveryRouteId = keccak256(abi.encode(sagaId, msg.sender, token, amount, settlementRecipient));
        saga.routeCommitment = keccak256(abi.encode(
            sagaId,
            msg.sender,
            token,
            amount,
            deadline,
            settlementRecipient,
            forwardRecipient,
            feeRecipient
        ));
        saga.covenantId = covenantId == bytes32(0)
            ? keccak256(abi.encode(COVENANT_DOMAIN, sagaId, msg.sender, token, amount, deadline, saga.routeCommitment))
            : covenantId;
        saga.maxCompensation = amount;
        saga.forwardEvidenceHash = bytes32(0);
        saga.state = SagaState.ESCROWED;

        uint256 received = _safeTransferFromExact(token, msg.sender, address(this), amount);
        if (received != amount) revert UnexpectedTokenAmount();

        emit SagaEscrowed(sagaId, msg.sender, received, deadline, saga.recoveryRouteId);
        emit SagaRoutesCommitted(sagaId, settlementRecipient, forwardRecipient, feeRecipient, saga.routeCommitment);
        emit RecoveryCovenantCommitted(sagaId, saga.covenantId, saga.maxCompensation, deadline, saga.routeCommitment, saga.recoveryRouteId);
    }

    function dispatchSaga(bytes32 sagaId) external onlyRelayer nonReentrant {
        Saga storage saga = sagas[sagaId];
        if (saga.state != SagaState.ESCROWED || block.timestamp > saga.deadline) revert InvalidSagaState();
        saga.state = SagaState.DISPATCHED;
        emit SagaDispatched(sagaId);
    }

    /// @notice Move an exact, precommitted forward effect out of escrow and
    /// record the evidence commitment used by the offchain reconciliation plane.
    function executeForwardEffect(
        bytes32 sagaId,
        uint256 forwardAmount,
        uint256 feeAmount,
        bytes32 evidenceHash
    ) external onlyRelayer nonReentrant {
        Saga storage saga = sagas[sagaId];
        if (saga.state != SagaState.DISPATCHED || block.timestamp > saga.deadline) revert InvalidSagaState();
        if (forwardAmount == 0 && feeAmount == 0) revert InvalidAmount();
        if (evidenceHash == bytes32(0)) revert EvidenceRequired();

        uint256 total = forwardAmount + feeAmount;
        if (total < forwardAmount || total > saga.collateralAmount) revert ForwardEffectExceedsEscrow();

        // Update accounting before interacting with the token. Any transfer
        // failure reverts the whole transaction and restores the prior state.
        saga.collateralAmount -= total;
        saga.forwardEffect += forwardAmount;
        saga.validFees += feeAmount;
        saga.forwardEvidenceHash = keccak256(abi.encode(saga.forwardEvidenceHash, evidenceHash, forwardAmount, feeAmount));

        if (forwardAmount > 0) _safeTransferExact(saga.collateralToken, saga.forwardRecipient, forwardAmount);
        if (feeAmount > 0) _safeTransferExact(saga.collateralToken, saga.feeRecipient, feeAmount);
        emit SagaForwardEffect(sagaId, forwardAmount, feeAmount, saga.collateralAmount, evidenceHash);
    }

    function confirmSaga(bytes32 sagaId, address marketVault) external onlyRelayer nonReentrant {
        Saga storage saga = sagas[sagaId];
        if (saga.state != SagaState.DISPATCHED || block.timestamp > saga.deadline) revert InvalidSagaState();
        if (marketVault == address(0) || marketVault != saga.settlementRecipient) revert InvalidRoute();

        uint256 amount = saga.collateralAmount;
        saga.collateralAmount = 0;
        saga.state = SagaState.CONFIRMED;
        if (amount > 0) _safeTransferExact(saga.collateralToken, saga.settlementRecipient, amount);
        emit SagaConfirmed(sagaId, saga.settlementRecipient, amount);
    }

    /// @notice Return a bounded STN Delta to the precommitted recovery recipient.
    /// @param unwindParams ABI encoding of (uint256 deltaAmount, bytes32 recoveryRouteId).
    function triggerRollback(bytes32 sagaId, bytes calldata unwindParams, string calldata faultReason) external onlyRelayer nonReentrant {
        Saga storage saga = sagas[sagaId];
        if (saga.state != SagaState.ESCROWED && saga.state != SagaState.DISPATCHED && saga.state != SagaState.UNWINDING) revert InvalidSagaState();
        // (uint256,bytes32) is a fixed-width ABI tuple. Reject short or
        // trailing bytes explicitly so a legacy caller cannot rely on
        // decoder-specific permissiveness for the route commitment.
        if (unwindParams.length != 64) revert InvalidUnwindParams();
        (uint256 deltaAmount, bytes32 routeId) = abi.decode(unwindParams, (uint256, bytes32));
        _triggerRollback(sagaId, saga, deltaAmount, routeId, faultReason);
    }

    /// @notice KeeperHub-friendly rollback path that uses the route committed
    /// during initiation, avoiding caller-supplied ABI-encoded route bytes.
    /// @dev The amount remains bounded by the exact escrow still held by the
    /// vault. The legacy triggerRollback(bytes,...) entrypoint remains for
    /// integrations that already encode and submit the route commitment.
    function triggerRollbackByCommittedRoute(bytes32 sagaId, uint256 deltaAmount, string calldata faultReason) external onlyRelayer nonReentrant {
        Saga storage saga = sagas[sagaId];
        if (saga.state != SagaState.ESCROWED && saga.state != SagaState.DISPATCHED && saga.state != SagaState.UNWINDING) revert InvalidSagaState();
        _triggerRollback(sagaId, saga, deltaAmount, saga.recoveryRouteId, faultReason);
    }

    function _triggerRollback(
        bytes32 sagaId,
        Saga storage saga,
        uint256 deltaAmount,
        bytes32 routeId,
        string calldata faultReason
    ) internal {
        if (routeId != saga.recoveryRouteId || deltaAmount == 0 || deltaAmount > saga.collateralAmount || deltaAmount > saga.maxCompensation) revert InvalidRoute();

        // Move the saga to its post-recovery state before the token call so a
        // callback cannot observe an externally-recoverable intermediate
        // balance. A failed transfer reverts these effects atomically.
        saga.state = SagaState.UNWINDING;
        saga.collateralAmount -= deltaAmount;
        bool complete = saga.collateralAmount == 0;
        bool cleanRollback = saga.forwardEffect == 0 && saga.validFees == 0;
        if (complete) {
            saga.state = cleanRollback ? SagaState.ROLLED_BACK : SagaState.RECOVERED;
        } else {
            saga.state = SagaState.CONTAINED;
        }

        _safeTransferExact(saga.collateralToken, saga.recoveryRecipient, deltaAmount);
        if (complete) {
            if (cleanRollback) {
                emit SagaRolledBack(sagaId, saga.recoveryRecipient, deltaAmount, faultReason);
            } else {
                emit SagaRecovered(sagaId, saga.recoveryRecipient, deltaAmount, faultReason);
            }
        } else {
            emit SagaContained(sagaId, saga.collateralAmount, faultReason);
        }
    }

    function emergencyAgentWithdraw(bytes32 sagaId) external nonReentrant {
        Saga storage saga = sagas[sagaId];
        if (msg.sender != saga.agent) revert Unauthorized();
        if (block.timestamp <= saga.deadline) revert DeadlineNotExceeded();
        if (saga.state != SagaState.ESCROWED && saga.state != SagaState.DISPATCHED && saga.state != SagaState.UNWINDING && saga.state != SagaState.CONTAINED) revert InvalidSagaState();

        uint256 amount = saga.collateralAmount;
        saga.collateralAmount = 0;
        bool cleanRollback = saga.forwardEffect == 0 && saga.validFees == 0;
        saga.state = cleanRollback ? SagaState.ROLLED_BACK : SagaState.CONTAINED;

        _safeTransferExact(saga.collateralToken, saga.recoveryRecipient, amount);
        if (cleanRollback) {
            emit SagaRolledBack(sagaId, saga.recoveryRecipient, amount, "deadline emergency withdrawal");
        } else {
            emit SagaContained(sagaId, saga.forwardEffect, "deadline emergency withdrawal; external effect remains");
        }
    }

    function _safeTransferFromExact(address token, address from, address to, uint256 amount) internal returns (uint256 received) {
        if (token.code.length == 0) revert InvalidToken();
        uint256 fromBefore = _balanceOf(token, from);
        uint256 toBefore = _balanceOf(token, to);
        (bool ok, bytes memory data) = token.call(abi.encodeCall(IERC20Minimal.transferFrom, (from, to, amount)));
        if (!ok || (data.length != 0 && (data.length != 32 || !abi.decode(data, (bool))))) revert TransferFailed();
        uint256 fromAfter = _balanceOf(token, from);
        uint256 toAfter = _balanceOf(token, to);
        if (fromAfter > fromBefore || toAfter < toBefore) revert UnexpectedTokenAmount();
        if (fromBefore - fromAfter != amount || toAfter - toBefore != amount) revert UnexpectedTokenAmount();
        return toAfter - toBefore;
    }

    function _safeTransferExact(address token, address to, uint256 amount) internal {
        if (token.code.length == 0) revert InvalidToken();
        uint256 fromBefore = _balanceOf(token, address(this));
        uint256 toBefore = _balanceOf(token, to);
        (bool ok, bytes memory data) = token.call(abi.encodeCall(IERC20Minimal.transfer, (to, amount)));
        if (!ok || (data.length != 0 && (data.length != 32 || !abi.decode(data, (bool))))) revert TransferFailed();
        uint256 fromAfter = _balanceOf(token, address(this));
        uint256 toAfter = _balanceOf(token, to);
        if (fromAfter > fromBefore || toAfter < toBefore) revert UnexpectedTokenAmount();
        if (fromBefore - fromAfter != amount || toAfter - toBefore != amount) revert UnexpectedTokenAmount();
    }

    function _balanceOf(address token, address account) internal view returns (uint256 balance) {
        (bool ok, bytes memory data) = token.staticcall(abi.encodeCall(IERC20Minimal.balanceOf, (account)));
        if (!ok || data.length != 32) revert TransferFailed();
        return abi.decode(data, (uint256));
    }
}
