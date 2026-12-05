import { createContext, useContext, type ReactNode } from "react";

/**
 * How the visitor signs in, independent of the wallet library behind it. Two implementations:
 *  - Privy (src/wallet/privy.tsx): "Sign in with GitHub" creates or restores the user's embedded wallet; browser
 *    wallets connect through Privy's own picker.
 *  - Plain (src/wallet/plain.tsx): no Privy app id in this build, so browser wallets only, found by wagmi's EIP-6963
 *    discovery.
 * Either way wagmi holds the active wallet, and the transaction runner talks to wagmi only.
 */
export interface BrowserWalletChoice { id: string; name: string }

export interface Auth {
  mode: "privy" | "plain";
  /** False while Privy is starting. */
  ready: boolean;
  /** Shown in the account area when GitHub sign-in is not available, in plain words. */
  note?: string;
  /** True when signed in with Privy (GitHub). */
  signedIn: boolean;
  /** The GitHub handle, when signed in with GitHub. */
  github?: string;
  /**
   * The GitHub avatar, when signed in with GitHub: https://avatars.githubusercontent.com/u/<numeric id>, from the
   * GitHub account's subject. Only the Privy build's CSP allows that origin (img-src); the plain build has no avatar.
   */
  githubAvatar?: string;
  /** True when the active wallet is the user's Privy embedded wallet. */
  embedded: boolean;
  /** Undefined when GitHub sign-in is off in this build. */
  signInWithGitHub?: () => void;
  /** Privy: opens Privy's wallet picker. Plain: use `browserWallets` and `connectBrowserWallet(id)`. */
  connectBrowserWallet: (id?: string) => Promise<void>;
  /** Plain mode: the browser wallets wagmi discovered (EIP-6963), or the legacy injected one when none announced. */
  browserWallets?: BrowserWalletChoice[];
  signOut: () => Promise<void>;
  /** The last sign-in or connect failure, as a sentence. */
  error?: string;
}

const AuthCtx = createContext<Auth | null>(null);

export function AuthProvider({ value, children }: { value: Auth; children: ReactNode }) {
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth(): Auth {
  const v = useContext(AuthCtx);
  if (!v) throw new Error("useAuth outside an auth provider (src/wallet/plain.tsx or privy.tsx)");
  return v;
}

export const NO_PRIVY_NOTE = "GitHub sign-in is off in this build (no Privy app id)";
