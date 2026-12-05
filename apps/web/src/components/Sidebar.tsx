import { useEffect, useState } from "react";
import { LINKS, WHATS_NEW } from "../config";
import { useApp } from "../lib/context";
import { useGateData } from "../lib/data";
import { href, ROUTES, type RouteInfo } from "../routes";
import { Badge, ExtMark, Icon, type IconName } from "./art";
import { PaletteShortcut } from "./Shortcut";

const GROUPS: { id: "release" | "freeze" | "net"; label: string; icon: IconName }[] = [
  { id: "release", label: "Release", icon: "release" },
  { id: "freeze", label: "Freeze", icon: "freeze" },
  { id: "net", label: "Net", icon: "net" },
];

/**
 * The sidebar, expanded or as an icon rail. Sections: General (Overview), Uses (Release, Freeze, Net, each expandable),
 * Other (Evidence). At the top: the logo and the collapse toggle (a square panel icon, at the top right; in the rail it
 * sits under the mark). Below: a search field that opens the command palette, then Docs and What's new. The wallet is in
 * the main panel's top bar, not here.
 */
export function Sidebar(props: { route: RouteInfo; collapsed: boolean; onToggle: () => void; onSearch: () => void; mobileOpen: boolean; onNavigate: () => void }) {
  const { route, collapsed } = props;
  const { account } = useApp();
  const gate = useGateData();
  const mineCount = account && gate.index ? gate.mine(account).length : undefined;
  const [open, setOpen] = useState<Record<string, boolean>>({ release: true, freeze: route.group === "freeze", net: route.group === "net" });
  useEffect(() => { if (route.group) setOpen((o) => ({ ...o, [route.group!]: true })); }, [route.group]);

  const item = (r: RouteInfo, child = false) => {
    const current = r.path === route.path;
    const badge = r.path === "release/mine" && mineCount !== undefined ? <span className="count" aria-label={`${mineCount} commitments`}>{mineCount}</span> : r.soon ? <span className="soon">Soon</span> : null;
    return (
      <li key={r.path}>
        <a href={href(r.path)} className={`nav-item${current ? " current" : ""}${child ? " child" : ""}`} aria-current={current ? "page" : undefined} onClick={props.onNavigate}
          title={collapsed ? r.label : undefined} aria-label={collapsed ? r.label : undefined}>
          {(!child || collapsed) && <Icon name={r.icon} />}
          {!collapsed && <span className="nav-label">{r.label}</span>}
          {!collapsed && badge}
        </a>
      </li>
    );
  };

  return (
    <aside className={`sidebar${collapsed ? " collapsed" : ""}${props.mobileOpen ? " mobile-open" : ""}`} aria-label="Sidebar">
      <div className="side-top">
        <a className="brand" href={href("overview")} onClick={props.onNavigate} aria-label={collapsed ? "Wrackline, overview" : undefined}>
          <Badge size={36} />
          {!collapsed && (
            <span className="brand-text">
              <span className="brand-name">Wrackline</span>
              <span className="brand-tag" title="When it happens there, it happens here.">When it happens there, it happens here.</span>
            </span>
          )}
        </a>
        <button type="button" className="icon-btn collapse-btn" onClick={props.onToggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          <Icon name={collapsed ? "expand" : "collapse"} />
        </button>
      </div>

      <button className={`search-field${collapsed ? " icon-only" : ""}`} onClick={props.onSearch} aria-label={collapsed ? "Search and actions" : undefined} aria-keyshortcuts="Control+K Meta+K /">
        <Icon name="search" size={18} />
        {!collapsed && <><span className="search-text">Search</span><PaletteShortcut /></>}
      </button>

      <nav className="side-nav" aria-label="Main">
        {!collapsed && <p className="side-h">General</p>}
        <ul>{item(ROUTES[0]!)}</ul>

        {!collapsed && <p className="side-h">Uses</p>}
        <ul>
          {GROUPS.map((g) => {
            const kids = ROUTES.filter((r) => r.group === g.id);
            const inGroup = route.group === g.id;
            if (collapsed) {
              const first = kids[0]!;
              return (
                <li key={g.id}>
                  <a href={href(first.path)} className={`nav-item${inGroup ? " current" : ""}`} aria-current={inGroup ? "page" : undefined} title={g.label} aria-label={g.label} onClick={props.onNavigate}>
                    <Icon name={g.icon} />
                  </a>
                </li>
              );
            }
            const isOpen = !!open[g.id];
            const listId = `group-${g.id}`;
            return (
              <li key={g.id} className={`group${inGroup ? " in" : ""}`}>
                <button className="nav-item group-btn" aria-expanded={isOpen} aria-controls={listId} onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}>
                  <Icon name={g.icon} />
                  <span className="nav-label">{g.label}</span>
                  {g.id === "release" && mineCount !== undefined && !isOpen && <span className="count">{mineCount}</span>}
                  <Icon name="chevron" size={16} className={`chev${isOpen ? " open" : ""}`} />
                </button>
                <ul id={listId} className="children" hidden={!isOpen}>
                  {kids.map((k) => item(k, true))}
                </ul>
              </li>
            );
          })}
        </ul>

        {!collapsed && <p className="side-h">Other</p>}
        <ul>{item(ROUTES.find((r) => r.path === "evidence")!)}</ul>
      </nav>

      <div className="side-bottom">
        <a className="nav-item" href={LINKS.docs} target="_blank" rel="noreferrer" title={collapsed ? "Docs (opens in a new tab)" : undefined} aria-label={collapsed ? "Docs (opens in a new tab)" : undefined}>
          <Icon name="docs" />
          {!collapsed && <><span className="nav-label">Docs<span className="sr-only"> (opens in a new tab)</span></span><ExtMark /></>}
        </a>
        {!collapsed && (
          <section className="whats-new" aria-labelledby="whats-new-h">
            <h2 id="whats-new-h">What's new <span className="new">New</span></h2>
            <ul>{WHATS_NEW.map((w) => <li key={w}>{w}</li>)}</ul>
          </section>
        )}
      </div>
    </aside>
  );
}
