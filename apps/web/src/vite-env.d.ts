/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WRACKLINE_RPC_SEPOLIA?: string;
  readonly VITE_WRACKLINE_RPC_BASE_SEPOLIA?: string;
  readonly VITE_WRACKLINE_RPC_LASNA?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
