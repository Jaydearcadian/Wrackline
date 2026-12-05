import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { PRIVY_APP_ID, PRIVY_CLIENT_ID } from "./config";
import { AppProvider } from "./lib/context";
import { PlainWalletRoot } from "./wallet/plain";
import "./styles.css";

declare const __PRIVY_ENABLED__: boolean;

/**
 * A wallet-connected app must not run inside another site's frame (clickjacking). Hosts should send
 * `frame-ancestors 'none'` (public/_headers), but a <meta> CSP cannot, so refuse to render when framed as well.
 */
function isFramed(w: Window = window): boolean {
  try {
    return w.self !== w.top;
  } catch {
    return true; // reading top threw: a cross-origin parent
  }
}

const root = document.getElementById("root")!;
const app = <AppProvider><App /></AppProvider>;
const render = (tree: ReactNode) => createRoot(root).render(<StrictMode>{tree}</StrictMode>);

if (isFramed()) {
  root.textContent = "Wrackline does not run inside a frame. Open it directly in its own tab.";
} else if (__PRIVY_ENABLED__ && PRIVY_APP_ID) {
  // Privy is large, so it is its own chunk, and builds without an app id do not contain it at all (vite.config.ts).
  import("./wallet/privy").then(
    ({ PrivyWalletRoot }) => render(<PrivyWalletRoot appId={PRIVY_APP_ID} clientId={PRIVY_CLIENT_ID || undefined}>{app}</PrivyWalletRoot>),
    () => render(<PlainWalletRoot note="GitHub sign-in could not load. Browser wallets still work.">{app}</PlainWalletRoot>),
  );
} else {
  render(<PlainWalletRoot>{app}</PlainWalletRoot>);
}
