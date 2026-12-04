import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { AppProvider } from "./lib/context";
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

const root = document.getElementById("root")!;
if (isFramed()) {
  root.textContent = "Wrackline does not run inside a frame. Open it directly in its own tab.";
} else {
  createRoot(root).render(
    <StrictMode>
      <AppProvider>
        <App />
      </AppProvider>
    </StrictMode>,
  );
}
