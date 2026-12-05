// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Vm } from "forge-std/Vm.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";

/// @notice Emits `SettlementDesk.SettlementExecuted` with the exact signature, so tests use logs whose encoding the
///         compiler generated rather than bytes typed by hand.
contract SettlementEmitter {
    event SettlementExecuted(
        bytes32 indexed obligationId, address indexed debtor, address indexed creditor, address token, uint256 amount
    );

    function emitSettlement(bytes32 obligationId, uint256 amount) external {
        emit SettlementExecuted(
            obligationId, address(0xD3B7), address(0xC4ED), address(0xA98Aab287246b8484168Aa7538BE911FB45172F5), amount
        );
    }
}

/// @notice Emits `SagaDesk` outcome events with the exact signatures (plus an unwatched event of a similar shape).
contract SagaEmitter {
    event SagaRecovered(bytes32 indexed sagaId, address indexed agent, uint256 amount, string faultReason);
    event SagaRolledBack(bytes32 indexed sagaId, address indexed agent, uint256 amount, string faultReason);
    event SagaContained(bytes32 indexed sagaId, uint256 unresolvedAmount, string faultReason);

    function emitRecovered(bytes32 sagaId, uint256 amount, string calldata reason) external {
        emit SagaRecovered(sagaId, address(0x67B87E9a20F6D08D575b5dB775840296a84bcddb), amount, reason);
    }

    function emitRolledBack(bytes32 sagaId, uint256 amount, string calldata reason) external {
        emit SagaRolledBack(sagaId, address(0x67B87E9a20F6D08D575b5dB775840296a84bcddb), amount, reason);
    }

    function emitContained(bytes32 sagaId, uint256 amount, string calldata reason) external {
        emit SagaContained(sagaId, amount, reason);
    }
}

library LogFactory {
    /// @notice Convert a recorded EVM log into the `LogRecord` Reactive Network delivers to `react()`.
    /// @dev `opCode` is the original topic count. Unused topic positions are zero. `txHash` and `blockHash` are
    ///      `uint256` on the network side.
    function toRecord(Vm.Log memory l, uint256 chainId, uint256 txHash, uint256 logIndex)
        internal
        view
        returns (IReactive.LogRecord memory r)
    {
        r.chainId = chainId;
        r.contractAddress = l.emitter;
        r.topic0 = uint256(l.topics[0]);
        if (l.topics.length > 1) r.topic1 = uint256(l.topics[1]);
        if (l.topics.length > 2) r.topic2 = uint256(l.topics[2]);
        if (l.topics.length > 3) r.topic3 = uint256(l.topics[3]);
        r.data = l.data;
        r.opCode = l.topics.length;
        r.txHash = txHash;
        r.logIndex = logIndex;
        r.blockNumber = block.number;
    }
}

/// @notice A saga-recovered log recorded on Base Sepolia (tx 0xd80de353..., block 45415067, log index 48), byte for
///         byte, used as a regression fixture: the watch must decode a log produced by a real chain, not only logs
///         built in tests.
library RecordedSagaLog {
    address internal constant VAULT = 0xF161e01Ff698b0ACF5A0471E0b058dF047E46294;
    uint256 internal constant CHAIN_ID = 84_532;
    bytes32 internal constant TX_HASH = 0xd80de353b8550a25e46baa6924d9901df5f1034b476e8b75b627b4831759729d;
    bytes32 internal constant SAGA_ID = 0xebc32f7e67e85db157de0811c6b7cf3eb9beb9af12c18c2682fcfd4d0526053e;
    uint256 internal constant LOG_INDEX = 48;
    uint256 internal constant AMOUNT = 119_400_000;

    function record() internal pure returns (IReactive.LogRecord memory r) {
        r.chainId = CHAIN_ID;
        r.contractAddress = VAULT;
        r.topic0 = 0x0f94649b9b4367096beb79b587e2a042b7a0497d63d0a4d0abf04b483b9e04a0;
        r.topic1 = uint256(SAGA_ID);
        r.topic2 = uint256(uint160(0x67B87E9a20F6D08D575b5dB775840296a84bcddb));
        r.data = hex"00000000000000000000000000000000000000000000000000000000071de640"
            hex"0000000000000000000000000000000000000000000000000000000000000040"
            hex"000000000000000000000000000000000000000000000000000000000000002a"
            hex"646570656e64656e74206c6567206661696c7572653a20696e6a65637465642073746174757320353030"
            hex"000000000000000000000000000000000000000000000000000000";
        r.opCode = 3;
        r.txHash = uint256(TX_HASH);
        r.logIndex = LOG_INDEX;
        r.blockNumber = 45_415_067;
    }
}
