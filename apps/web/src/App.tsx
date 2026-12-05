import { useCallback, useEffect, useState } from "react";
import { Badge, Icon } from "./components/art";
import { Backdrop } from "./components/Backdrop";
import { CommandPalette, typingIn } from "./components/CommandPalette";
import { Footer } from "./components/Footer";
import { Sidebar } from "./components/Sidebar";
import { GateDataProvider } from "./lib/data";
import { EvidencePage } from "./pages/Evidence";
import { FreezePage } from "./pages/Freeze";
import { NetPage } from "./pages/Net";
import { OverviewPage } from "./pages/Overview";
import { FindProofPage, LockPage, MinePage } from "./pages/release";
import { href, routeOf, type RoutePath } from "./routes";

export { ROUTES } from "./routes";

const PAGES: Record<RoutePath, () => React.ReactElement> = {
  overview: OverviewPage,
  "release/lock": LockPage,
  "release/mine": MinePage,
  "release/find": FindProofPage,
  freeze: FreezePage,
  net: NetPage,
  evidence: EvidencePage,
};

const SIDEBAR_KEY = "wrackline.sidebar.collapsed";
function readCollapsed(): boolean {
  try { return window.localStorage.getItem(SIDEBAR_KEY) === "1"; } catch { return false; }
}
function writeCollapsed(v: boolean) {
  try { window.localStorage.setItem(SIDEBAR_KEY, v ? "1" : "0"); } catch { /* not remembered */ }
}

export function useHashRoute() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return routeOf(hash);
}

/** The app shell: sidebar (or icon rail), the main panel over the night-beach backdrop, the footer, the palette. */
export function App({ gateData = true }: { gateData?: boolean }) {
  const route = useHashRoute();
  const Page = PAGES[route.path];
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [palette, setPalette] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggle = useCallback(() => setCollapsed((c) => { writeCollapsed(!c); return !c; }), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); }
      else if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !typingIn(e.target) && !palette) { e.preventDefault(); setPalette(true); }
      else if (e.key === "Escape" && mobileOpen) setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [palette, mobileOpen]);

  // Each page starts at the top, and its heading gets focus so a screen reader announces the new page.
  useEffect(() => {
    document.title = `${route.title} · Wrackline (testnet)`;
    document.getElementById("scroller")?.scrollTo?.({ top: 0 });
    setMobileOpen(false);
  }, [route.path, route.title]);

  return (
    <GateDataProvider enabled={gateData}>
      <div className={`shell${collapsed ? " rail" : ""}`}>
        <a className="skip" href="#main">Skip to content</a>
        <header className="topbar">
          <a className="brand" href={href("overview")} aria-label="Wrackline, overview"><Badge size={32} /><span className="brand-name">Wrackline</span></a>
          <button className="icon-btn" onClick={() => setPalette(true)} aria-label="Search and actions"><Icon name="search" /></button>
          <button className="icon-btn" onClick={() => setMobileOpen((o) => !o)} aria-expanded={mobileOpen} aria-controls="sidebar" aria-label={mobileOpen ? "Close the menu" : "Open the menu"}>
            <Icon name={mobileOpen ? "close" : "menu"} />
          </button>
        </header>
        <div id="sidebar" className="sidebar-slot">
          <Sidebar route={route} collapsed={collapsed && !mobileOpen} onToggle={toggle} onSearch={() => setPalette(true)} mobileOpen={mobileOpen} onNavigate={() => setMobileOpen(false)} />
        </div>
        {mobileOpen && <div className="scrim" onClick={() => setMobileOpen(false)} aria-hidden="true" />}
        <div className="panel">
          <Backdrop />
          <div className="panel-scroll" id="scroller">
            <main id="main" className="page" tabIndex={-1} aria-labelledby="page-title">
              <Page />
            </main>
            <Footer />
          </div>
        </div>
        <CommandPalette open={palette} onClose={() => setPalette(false)} onToggleSidebar={toggle} />
      </div>
    </GateDataProvider>
  );
}
