/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WRACKLINE_RPC_SEPOLIA?: string;
  readonly VITE_WRACKLINE_RPC_BASE_SEPOLIA?: string;
  readonly VITE_WRACKLINE_RPC_LASNA?: string;
  /** WalletConnect (Reown) project id from dashboard.reown.com. Absent: no WalletConnect wallets, no WalletConnect CSP. */
  readonly VITE_WALLETCONNECT_PROJECT_ID?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
