/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WRACKLINE_RPC_SEPOLIA?: string;
  readonly VITE_WRACKLINE_RPC_BASE_SEPOLIA?: string;
  readonly VITE_WRACKLINE_RPC_LASNA?: string;
  /** Privy app id from dashboard.privy.io. Absent: GitHub sign-in is off and browser wallets are used directly. */
  readonly VITE_PRIVY_APP_ID?: string;
  readonly VITE_PRIVY_CLIENT_ID?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
