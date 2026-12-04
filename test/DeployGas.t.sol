// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineWatch } from "../src/WracklineWatch.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { OriginEvents } from "../src/libraries/OriginEvents.sol";
import { BreakerWatch } from "../src/breaker/BreakerWatch.sol";
import { DetectionWatch } from "../src/breaker/DetectionWatch.sol";
import { BreakerReceiver } from "../src/breaker/BreakerReceiver.sol";
import { IBreakerReceiver } from "../src/breaker/IBreakerReceiver.sol";
import { FreezableVault } from "../src/breaker/FreezableVault.sol";
import { GuardianController } from "../src/breaker/GuardianController.sol";
import { ObligationLedger } from "../src/clearing/ObligationLedger.sol";
import { ClearingEngine } from "../src/clearing/ClearingEngine.sol";
import { SettlementVault } from "../src/clearing/SettlementVault.sol";
import { MetricEmitter } from "../src/harness/MetricEmitter.sol";
import { WracklineEmitter } from "../src/harness/WracklineEmitter.sol";
import { IERC20Minimal } from "../src/interfaces/IERC20Minimal.sol";
import { OmniTest } from "./utils/OmniHarness.sol";
import { MockToken } from "./mocks/Tokens.sol";

/// @notice Reports the gas of each deployment as the CREATE frame measures it (constructor execution, the 32,000 CREATE
///         charge and the 200 gas per runtime byte code deposit). A real deploy adds 21,000 plus the calldata charge
///         for the initcode (up to 16 gas per byte) plus 2 gas per initcode word. Reported, not asserted. The system
///         contract is a no-op here, so Lasna's own `subscribe` cost is NOT included.
contract NoopSystemDeploy {
    fallback() external payable { }
}

contract DeployGasTest is OmniTest {
    function _report(string memory name, uint256 g) internal {
        emit log_named_uint(name, g);
    }

    function test_deployGas() public {
        uint256 g;
        MockToken token = new MockToken();
        vm.etch(SYSTEM_ADDR, address(new NoopSystemDeploy()).code);

        WracklineWatch.Origin[] memory o = new WracklineWatch.Origin[](3);
        for (uint256 i; i < 3; ++i) {
            o[i] = WracklineWatch.Origin(
                SEPOLIA,
                address(uint160(0xE000 + i)),
                OriginEvents.CLEARA_SETTLEMENT_EXECUTED,
                OriginEvents.KIND_CLEARA_SETTLEMENT,
                1
            );
        }
        g = gasleft();
        WracklineWatch w = new WracklineWatch(o, BASE_SEPOLIA, 400_000);
        _report("deploy WracklineWatch (3 origins)", g - gasleft());

        g = gasleft();
        new WracklineGate(IPayable(payable(address(proxy))), address(w), 1 hours);
        _report("deploy WracklineGate", g - gasleft());

        g = gasleft();
        new BreakerWatch(SEPOLIA, address(0xC047), 400_000);
        _report("deploy BreakerWatch", g - gasleft());

        g = gasleft();
        new DetectionWatch(
            SEPOLIA, address(0x4E71C), 1, keccak256("s"), DetectionWatch.Rule(100, 1000, 1 hours), 400_000
        );
        _report("deploy DetectionWatch", g - gasleft());

        g = gasleft();
        BreakerReceiver r =
            new BreakerReceiver(IPayable(payable(address(proxy))), address(0xB4), address(this), 1 hours);
        _report("deploy BreakerReceiver", g - gasleft());

        g = gasleft();
        new FreezableVault(IBreakerReceiver(address(r)), keccak256("s"), address(token));
        _report("deploy FreezableVault", g - gasleft());

        g = gasleft();
        new GuardianController(address(this));
        _report("deploy GuardianController", g - gasleft());

        g = gasleft();
        ObligationLedger l = new ObligationLedger(address(token), address(this), 16, 8, 1);
        _report("deploy ObligationLedger", g - gasleft());

        g = gasleft();
        ClearingEngine e = new ClearingEngine(SEPOLIA, address(l), BASE_SEPOLIA, address(0xFA17), 600_000, 8);
        _report("deploy ClearingEngine", g - gasleft());

        g = gasleft();
        new SettlementVault(
            IPayable(payable(address(proxy))), address(e), IERC20Minimal(address(token)), address(l), 1 hours
        );
        _report("deploy SettlementVault", g - gasleft());

        g = gasleft();
        new MetricEmitter();
        _report("deploy MetricEmitter", g - gasleft());

        g = gasleft();
        new WracklineEmitter();
        _report("deploy WracklineEmitter", g - gasleft());
    }
}
