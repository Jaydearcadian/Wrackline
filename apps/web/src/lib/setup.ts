import { DEPLOYMENTS, getTestUsdBalance } from "@wrackline/sdk";
import { useApp } from "./context";
import { useAsync } from "./useAsync";

/** Enough tUSD to try every flow once: 10 tUSD. */
export const ENOUGH_TUSD = 10_000_000n;

/** The connected account's gas and tUSD on both chains, read every 30 s. Undefined fields could not be read. */
export function useSetupState() {
  const { clients, account } = useApp();
  return useAsync(async () => {
    if (!account) return undefined;
    const [ethS, ethB, usdS, usdB] = await Promise.all([
      clients.sepolia.getBalance({ address: account }).catch(() => undefined),
      clients.baseSepolia.getBalance({ address: account }).catch(() => undefined),
      getTestUsdBalance(clients, "sepolia", DEPLOYMENTS.live.sepolia.testUsd, account).catch(() => undefined),
      getTestUsdBalance(clients, "baseSepolia", DEPLOYMENTS.live.baseSepolia.testUsd, account).catch(() => undefined),
    ]);
    return { ethS, ethB, usdS, usdB };
  }, [clients, account], { intervalMs: 30_000 });
}
