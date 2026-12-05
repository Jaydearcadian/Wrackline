// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { Vm } from "forge-std/Vm.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";
import { WracklineWatch } from "../../src/WracklineWatch.sol";
import { IWracklineGate } from "../../src/interfaces/IWracklineGate.sol";
import { OriginEvents } from "../../src/libraries/OriginEvents.sol";
import { Config } from "../../script/Config.sol";
import { RecordedSagaLog } from "../utils/Origins.sol";

/// @notice Runs the real `WracklineWatch` against the REAL Reactive Lasna system contract (0x8888...) on a fork.
///         The mocks in the other suites model the system contract from documentation. This suite checks that
///         model against the live thing: that real `subscribe` accepts our six arguments from a constructor, that
///         real `requestCallbackV_1_0` accepts our struct, and that the emitted `CallbackRequest` carries what the
///         docs say it does.
///
///         Skipped unless LASNA_RPC is set, so the default `forge test` stays offline and deterministic.
///           LASNA_RPC=https://lasna-rpc.rnk.dev/ forge test --match-path "test/fork/*" -vv
contract LasnaForkTest is Test {
    /// @dev keccak256("CallbackRequest(uint256,address,address,uint8,bytes)"), per the documented event shape.
    bytes32 internal constant CALLBACK_REQUEST_TOPIC =
        keccak256("CallbackRequest(uint256,address,address,uint8,bytes)");

    address internal constant GATE = address(0x6A7E);
    WracklineWatch internal watch;
    bool internal forked;

    function setUp() public {
        string memory rpc = vm.envOr("LASNA_RPC", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        forked = true;

        assertEq(block.chainid, Config.LASNA, "not Lasna");
        assertGt(Config.SYSTEM.code.length, 0, "no system contract at 0x8888 on this fork");

        vm.deal(address(this), 100 ether);
        watch = new WracklineWatch{ value: 10 ether }(
            Config.realOrigins(address(0x5E77), RecordedSagaLog.VAULT, 1000, 1000), Config.BASE_SEPOLIA, 400_000
        );
        watch.setGate(GATE);
    }

    modifier onlyFork() {
        if (!forked) {
            vm.skip(true, "LASNA_RPC not set");
            return;
        }
        _;
    }

    /// @notice The constructor calls the real `SYSTEM.subscribe` three times. If the real contract rejected our
    ///         arguments this would have reverted in setUp().
    function test_realSystemAcceptsOurSubscriptions() public onlyFork {
        assertTrue(watch.active());
        assertEq(watch.originCount(), 3);
        assertEq(address(watch).balance, 10 ether, "funded at deployment");
    }

    function test_realSystemReportsZeroDebtForAFundedFreshContract() public onlyFork {
        (bool ok, bytes memory ret) = Config.SYSTEM.staticcall(abi.encodeWithSignature("debt(address)", address(watch)));
        assertTrue(ok, "debt(address) readable on the real system contract");
        assertEq(abi.decode(ret, (uint256)), 0);
    }

    /// @notice Drive `react()` as the system contract and let our contract call the real `requestCallbackV_1_0`.
    function test_realRequestCallbackEmitsCallbackRequest() public onlyFork {
        vm.recordLogs();
        vm.prank(Config.SYSTEM);
        watch.react(RecordedSagaLog.record());
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertEq(watch.requested(), 1, "our contract requested a callback");

        bool found;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == Config.SYSTEM && logs[i].topics[0] == CALLBACK_REQUEST_TOPIC) {
                found = true;
                // Three indexed fields: destination chain, requesting reactive contract, recipient.
                assertEq(uint256(logs[i].topics[1]), Config.BASE_SEPOLIA, "indexed destination chain");
                assertEq(address(uint160(uint256(logs[i].topics[2]))), address(watch), "indexed requester");
                assertEq(address(uint160(uint256(logs[i].topics[3]))), GATE, "indexed recipient");

                (uint8 version, bytes memory configuration) = abi.decode(logs[i].data, (uint8, bytes));
                assertEq(version, 0, "CallbackVersion.V_1_0");
                ISystemContract.CallbackConfiguration_V_1_0 memory cfg =
                    abi.decode(configuration, (ISystemContract.CallbackConfiguration_V_1_0));
                assertEq(cfg.chainId, Config.BASE_SEPOLIA);
                assertEq(cfg.recipient, GATE);
                assertEq(cfg.gasLimit, 400_000);
                assertEq(bytes4(cfg.payload), IWracklineGate.route.selector);
            }
        }
        assertTrue(found, "the REAL system contract emitted CallbackRequest");
    }

    /// @notice `react()` is `onlySystem` on the real network too.
    function test_realReactRejectsOutsiders() public onlyFork {
        vm.expectRevert();
        watch.react(RecordedSagaLog.record());
    }

    /// @notice `pause()` goes through the real `unsubscribe`. A mismatched argument would be a silent no-op on the
    ///         real network, which the mock also models, so this at least proves the call itself is accepted.
    function test_realPauseAndResumeAreAccepted() public onlyFork {
        watch.pause();
        assertFalse(watch.active());
        watch.resume();
        assertTrue(watch.active());
    }
}
