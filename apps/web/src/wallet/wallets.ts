import { connectorsForWallets, type WalletList } from "@rainbow-me/rainbowkit";
import { coinbaseWallet, injectedWallet, metaMaskWallet, rainbowWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import type { CreateConnectorFn } from "wagmi";

export const APP_NAME = "Wrackline (testnet)";

/**
 * Coinbase Smart Wallet: RainbowKit's `coinbaseWallet` with the SDK's `smartWalletOnly` preference, so it opens
 * Coinbase's passkey smart wallet (a popup at keys.coinbase.com) and never the extension or the mobile app. Someone
 * with no wallet signs up there with a passkey and has a wallet at once; no app id, no project id. RainbowKit forces the
 * SDK's telemetry off. The preference is a static property of RainbowKit's wallet function (its documented API).
 *
 * Chains: Coinbase lists Base Sepolia for the smart wallet. Reactive Lasna (5318007) is not a smart-wallet chain, so
 * steps on Lasna (REACT top-ups) need a browser wallet; the runner says so when the switch fails.
 */
coinbaseWallet.preference = "smartWalletOnly";
const coinbaseSmartWallet: WalletList[number]["wallets"][number] = (params) => ({
  ...coinbaseWallet(params),
  // No wallet accent: RainbowKit would draw "Learn More" in Coinbase blue (#0052ff), 3.0:1 on the dark modal. The
  // theme accent (--blue) passes in both themes.
  iconAccent: undefined,
  name: "Coinbase Smart Wallet",
  shortName: "Smart Wallet",
});

/**
 * The generic injected wallet (window.ethereum, for extensions that do not announce themselves through EIP-6963). It
 * is listed only when such a provider exists: RainbowKit would otherwise show "Browser Wallet" to everyone and fail
 * when it is picked.
 */
const browserWallet: WalletList[number]["wallets"][number] = () => ({
  ...injectedWallet(),
  installed: typeof window !== "undefined" && !!(window as { ethereum?: unknown }).ethereum,
});

/**
 * The wallet list RainbowKit shows (connectorsForWallets):
 *  - "Create a wallet": Coinbase Smart Wallet (passkey, no extension needed).
 *  - "Installed": the generic injected wallet (window.ethereum). Every extension that announces itself through
 *    EIP-6963 (MetaMask, Rabby, Coinbase's extension, ...) is added to this group by RainbowKit from wagmi's
 *    multi-injected discovery, by its own name and icon. RainbowKit puts announced wallets first, so someone with an
 *    extension sees "Installed" above "Create a wallet".
 *  - "Other wallets": WalletConnect, MetaMask (mobile) and Rainbow, ONLY when the build has a WalletConnect (Reown)
 *    project id. Without one they are left out, and nothing that needs WalletConnect is in the wallet list.
 */
export function walletGroups(walletConnectProjectId = ""): WalletList {
  const groups: WalletList = [
    { groupName: "Create a wallet", wallets: [coinbaseSmartWallet] },
    { groupName: "Installed", wallets: [browserWallet] },
  ];
  if (walletConnectProjectId) groups.push({ groupName: "Other wallets", wallets: [walletConnectWallet, metaMaskWallet, rainbowWallet] });
  return groups;
}

/** The wagmi connectors for that list. The project id is only read by the WalletConnect wallets. */
export function walletConnectors(walletConnectProjectId = ""): CreateConnectorFn[] {
  return connectorsForWallets(walletGroups(walletConnectProjectId), { appName: APP_NAME, projectId: walletConnectProjectId });
}
