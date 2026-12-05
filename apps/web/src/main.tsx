import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { AppProvider } from "./lib/context";
import { guardStorage } from "./lib/storage";
import { readStoredTheme } from "./lib/theme";
import { WalletRoot } from "./wallet/root";
import "./styles.css";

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

guardStorage();
// public/theme-init.js set the stored theme before the first paint; set it again in case that file did not run.
document.documentElement.setAttribute("data-theme", readStoredTheme());

const root = document.getElementById("root")!;
if (isFramed()) {
  root.textContent = "Wrackline does not run inside a frame. Open it directly in its own tab.";
} else {
  createRoot(root).render(
    <StrictMode>
      <WalletRoot>
        <AppProvider><App /></AppProvider>
      </WalletRoot>
    </StrictMode>,
  );
}
