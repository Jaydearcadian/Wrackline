import { useEffect, useState } from "react";
import { LimitsFooter, WalletBar } from "./components/Chrome";
import { FreezePage } from "./pages/Freeze";
import { MonitorPage } from "./pages/Monitor";
import { NetPage } from "./pages/Net";
import { ReleasePage } from "./pages/Release";

export const ROUTES = [
  { path: "monitor", label: "Monitor", page: MonitorPage },
  { path: "release", label: "Release", page: ReleasePage },
  { path: "freeze", label: "Freeze", page: FreezePage },
  { path: "net", label: "Net", page: NetPage },
] as const;

const routeOf = (hash: string) => ROUTES.find((r) => `#/${r.path}` === hash) ?? ROUTES[0];

/** Hash routing keeps the build a plain static site: it works from any host or subpath with no server rewrites. */
export function App() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const route = routeOf(hash);
  const Page = route.page;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <h1>Wrackline</h1>
          <span className="tag">testnet · unaudited</span>
        </div>
        <nav>
          {ROUTES.map((r) => (
            <a key={r.path} href={`#/${r.path}`} className={r.path === route.path ? "active" : ""} aria-current={r.path === route.path ? "page" : undefined}>
              {r.label}
            </a>
          ))}
        </nav>
        <WalletBar />
      </header>
      <main>
        <Page />
      </main>
      <LimitsFooter />
    </div>
  );
}
