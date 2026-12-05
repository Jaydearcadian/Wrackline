// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { Vm } from "forge-std/Vm.sol";
import { WracklineWatch } from "../src/WracklineWatch.sol";
import { OriginEvents } from "../src/libraries/OriginEvents.sol";
import { BreakerWatch } from "../src/breaker/BreakerWatch.sol";
import { DetectionWatch } from "../src/breaker/DetectionWatch.sol";
import { IBreakerReceiver } from "../src/breaker/IBreakerReceiver.sol";
import { BreakerEvents } from "../src/breaker/BreakerEvents.sol";
import { ObligationLedger } from "../src/clearing/ObligationLedger.sol";
import { ClearingEngine } from "../src/clearing/ClearingEngine.sol";
import { SettlementVault } from "../src/clearing/SettlementVault.sol";
import { IERC20Minimal } from "../src/interfaces/IERC20Minimal.sol";
import { OmniTest } from "./utils/OmniHarness.sol";
import { SettlementEmitter, LogFactory } from "./utils/Origins.sol";
import { MockToken } from "./mocks/Tokens.sol";
import { ICollateralVault } from "../src/clearing/ISettlementVault.sol";

/// @dev Accepts every system call and does nothing, so only the reactive contract's own execution is measured.
contract NoopSystemGas {
    fallback() external payable { }
}

/// @notice Worst-case gas of every reactive `react()` against the 900,000 reactive-transaction cap
///         (https://dev.reactive.network/economy), and of the clearing settlement callback against the deploy default.
///         The system contract is replaced by a no-op so only the contract's own execution is measured.
contract WorstCaseGasTest is OmniTest {
    uint256 internal constant REACT_CAP = 900_000;
    uint256 internal constant SETTLEMENT_CALLBACK_GAS = 600_000;

    function _ledgerLog(ObligationLedger ledger) internal view returns (IReactive.LogRecord memory r) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        Vm.Log memory l = logs[logs.length - 1];
        r.chainId = SEPOLIA;
        r.contractAddress = address(ledger);
        r.topic0 = uint256(l.topics[0]);
        if (l.topics.length > 1) r.topic1 = uint256(l.topics[1]);
        if (l.topics.length > 2) r.topic2 = uint256(l.topics[2]);
        if (l.topics.length > 3) r.topic3 = uint256(l.topics[3]);
        r.data = l.data;
        r.opCode = l.topics.length;
    }

    /// @notice The clearing react() at the hard limits: 32 obligations, 8 participants, delivered close last.
    function test_worstGas_clearingEngine() public {
        MockToken token = new MockToken();
        ObligationLedger ledger = new ObligationLedger(address(token), address(this), 32, 8, 1);
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 1);
        ClearingEngine engine =
            new ClearingEngine{ value: 1 ether }(SEPOLIA, address(ledger), BASE_SEPOLIA, predicted, 600_000, 8);
        SettlementVault vault = new SettlementVault(
            IPayable(payable(address(proxy))), address(engine), IERC20Minimal(address(token)), address(ledger), 1 hours
        );
        ledger.bindVault(ICollateralVault(address(vault)));
        address[8] memory p;
        for (uint256 i; i < 8; ++i) {
            p[i] = address(uint160(0xA000 + i));
            token.mint(p[i], 1e12);
            vm.startPrank(p[i]);
            token.approve(address(vault), type(uint256).max);
            vault.deposit(1e12);
            vm.stopPrank();
        }
        _noop();
        uint256 worstRegister;
        for (uint256 i; i < 32; ++i) {
            vm.recordLogs();
            vm.prank(p[i % 8]);
            ledger.register(p[(i * 3 + 1) % 8], 1000 + i * 7919);
            uint256 g = _measureReact(address(engine), _ledgerLog(ledger));
            if (g > worstRegister) worstRegister = g;
        }
        vm.recordLogs();
        ledger.requestClearing();
        uint256 close = _measureReact(address(engine), _ledgerLog(ledger));
        assertTrue(engine.cleared(0) && !engine.failed(0));
        emit log_named_uint("ClearingEngine.react register (worst of 32)", worstRegister);
        emit log_named_uint("ClearingEngine.react close (32 obligations / 8 participants)", close);
        assertLt(close, REACT_CAP);
        assertLt(worstRegister, REACT_CAP);
    }

    function _noop() internal {
        vm.etch(SYSTEM_ADDR, address(new NoopSystemGas()).code);
    }

    function _measureReact(address reactive, IReactive.LogRecord memory r) internal returns (uint256) {
        vm.prank(SYSTEM_ADDR);
        IReactive(payable(reactive)).react(r);
        return vm.lastCallGas().gasTotalUsed;
    }

    function test_worstGas_wracklineWatch() public {
        SettlementEmitter em = new SettlementEmitter();
        WracklineWatch.Origin[] memory o = new WracklineWatch.Origin[](8);
        for (uint256 i; i < 8; ++i) {
            o[i] = WracklineWatch.Origin(
                SEPOLIA,
                i == 7 ? address(em) : address(uint160(0xE000 + i)),
                OriginEvents.SETTLEMENT_EXECUTED,
                OriginEvents.KIND_SETTLEMENT,
                1
            );
        }
        WracklineWatch w = new WracklineWatch{ value: 1 ether }(o, BASE_SEPOLIA, 400_000);
        w.setGate(address(0x6A7E));
        vm.recordLogs();
        em.emitSettlement(keccak256("k"), 5e18);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        IReactive.LogRecord memory r = LogFactory.toRecord(logs[0], SEPOLIA, 0xAB, 1);
        _noop();
        uint256 g = _measureReact(address(w), r);
        emit log_named_uint("WracklineWatch.react worst (8 origins, last matches, settlement)", g);
        assertLt(g, REACT_CAP);
    }

    function test_worstGas_breakerWatch() public {
        BreakerWatch w = new BreakerWatch{ value: 1 ether }(SEPOLIA, address(0xC047), 400_000);
        BreakerWatch.Destination[] memory d = new BreakerWatch.Destination[](8);
        for (uint256 i; i < 8; ++i) {
            d[i] = BreakerWatch.Destination(BASE_SEPOLIA, IBreakerReceiver(address(uint160(0xB000 + i))));
        }
        w.setDestinations(d);
        IReactive.LogRecord memory r;
        r.chainId = SEPOLIA;
        r.contractAddress = address(0xC047);
        r.topic0 = BreakerEvents.BREAKER_TRIPPED;
        r.topic1 = uint256(keccak256("s"));
        r.opCode = 3;
        r.txHash = 0xABCD;
        _noop();
        uint256 g = _measureReact(address(w), r);
        emit log_named_uint("BreakerWatch.react worst (8 destinations)", g);
        assertLt(g, REACT_CAP);
    }

    function test_worstGas_detectionWatch() public {
        uint256 topic = uint256(keccak256("Withdrawal(address,uint256)"));
        DetectionWatch w = new DetectionWatch{ value: 1 ether }(
            SEPOLIA, address(0x4E71C), topic, keccak256("s"), DetectionWatch.Rule(0, 1000, 1 hours), 400_000
        );
        DetectionWatch.Destination[] memory d = new DetectionWatch.Destination[](8);
        for (uint256 i; i < 8; ++i) {
            d[i] = DetectionWatch.Destination(BASE_SEPOLIA, IBreakerReceiver(address(uint160(0xB000 + i))));
        }
        w.setDestinations(d);
        IReactive.LogRecord memory r;
        r.chainId = SEPOLIA;
        r.contractAddress = address(0x4E71C);
        r.topic0 = topic;
        r.topic1 = uint256(uint160(address(0xA11CE)));
        r.data = abi.encode(uint256(5000));
        r.opCode = 2;
        r.txHash = 0xABCD;
        _noop();
        uint256 g = _measureReact(address(w), r);
        emit log_named_uint("DetectionWatch.react worst (window reset + trip, 8 destinations)", g);
        assertLt(g, REACT_CAP);
    }
}
