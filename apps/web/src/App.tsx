import { useCallback, useEffect, useState } from "react";
import { Badge, Icon } from "./components/art";
import { Backdrop } from "./components/Backdrop";
import { CommandPalette, typingIn } from "./components/CommandPalette";
import { Sidebar } from "./components/Sidebar";
import { WalletWidget } from "./components/WalletWidget";
import { GateDataProvider } from "./lib/data";
import { useTheme } from "./lib/theme";
import { EvidencePage } from "./pages/Evidence";
import { FreezePage } from "./pages/Freeze";
import { NetPage } from "./pages/Net";
import { OverviewPage } from "./pages/Overview";
import { GuidePage } from "./pages/Guide";
import { HelpPage } from "./pages/Help";
import { MyPayoutsPage } from "./pages/payouts/MyPayouts";
import { NewPayoutPage } from "./pages/payouts/NewPayout";
import { href, routeOf, type RoutePath } from "./routes";

export { ROUTES } from "./routes";

const PAGES: Record<RoutePath, () => React.ReactElement> = {
  home: OverviewPage,
  "payouts/new": NewPayoutPage,
  payouts: MyPayoutsPage,
  freeze: FreezePage,
  net: NetPage,
  evidence: EvidencePage,
  help: HelpPage,
  guide: GuidePage,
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

/** The theme toggle in the top bar: dark (default) or light, shared with the site (src/lib/theme.ts). */
function ThemeToggle() {
  const [theme, toggle] = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" className="icon-btn theme-btn" onClick={toggle} aria-label={`Switch to the ${next} theme`} title={`Switch to the ${next} theme`}>
      <Icon name={theme === "dark" ? "sun" : "moon"} />
    </button>
  );
}

/**
 * The app shell: sidebar (or icon rail), the main panel over the night-beach backdrop with its top bar (theme toggle
 * and the connect-wallet widget at the top right; on phones also the logo, search and the menu), the palette. The app
 * has no footer: the landing and the docs keep theirs.
 */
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
        <div id="sidebar" className="sidebar-slot">
          <Sidebar route={route} collapsed={collapsed && !mobileOpen} onToggle={toggle} onSearch={() => setPalette(true)} mobileOpen={mobileOpen} onNavigate={() => setMobileOpen(false)} />
        </div>
        {mobileOpen && <div className="scrim" onClick={() => setMobileOpen(false)} aria-hidden="true" />}
        <div className="panel">
          <Backdrop />
          <header className="appbar">
            <div className="appbar-phone">
              <button type="button" className="icon-btn" onClick={() => setMobileOpen((o) => !o)} aria-expanded={mobileOpen} aria-controls="sidebar" aria-label={mobileOpen ? "Close the menu" : "Open the menu"}>
                <Icon name={mobileOpen ? "close" : "menu"} />
              </button>
              <a className="brand" href={href("home")} aria-label="Wrackline, home"><Badge size={30} /></a>
              <button type="button" className="icon-btn" onClick={() => setPalette(true)} aria-label="Search and actions"><Icon name="search" /></button>
            </div>
            <div className="appbar-end">
              <ThemeToggle />
              <WalletWidget />
            </div>
          </header>
          <div className="panel-scroll" id="scroller">
            <main id="main" className="page" tabIndex={-1} aria-labelledby="page-title">
              <Page />
            </main>
          </div>
        </div>
        <CommandPalette open={palette} onClose={() => setPalette(false)} onToggleSidebar={toggle} />
      </div>
    </GateDataProvider>
  );
}
