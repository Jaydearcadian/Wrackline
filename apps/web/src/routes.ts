import type { IconName } from "./components/art";

/** Hash routes. Hash routing keeps the build a plain static site: it works from any host or subpath, no rewrites. */
export type RoutePath = "home" | "guide" | "payouts/new" | "payouts" | "freeze" | "net" | "evidence" | "help";

export interface RouteInfo { path: RoutePath; label: string; title: string; group?: "release" | "freeze" | "net"; icon: IconName; soon?: boolean }

export const ROUTES: RouteInfo[] = [
  { path: "home", label: "Home", title: "Home", icon: "overview" },
  { path: "payouts/new", label: "Create a payout", title: "Create a payout", group: "release", icon: "lock" },
  { path: "payouts", label: "My payouts", title: "My payouts", group: "release", icon: "list" },
  { path: "freeze", label: "Freeze", title: "Freeze", group: "freeze", icon: "freeze" },
  { path: "net", label: "Net", title: "Net", group: "net", icon: "net" },
  { path: "guide", label: "Guide", title: "Guide: use it end to end", icon: "list" },
  { path: "evidence", label: "Proofs", title: "Recorded runs", icon: "evidence" },
  { path: "help", label: "Help", title: "Help", icon: "docs" },
];

/** Old routes from earlier versions of the app keep working. */
const ALIASES: Record<string, RoutePath> = {
  "": "home", overview: "home", monitor: "home", release: "payouts/new", "release/lock": "payouts/new", "release/mine": "payouts", "release/find": "payouts",
};

export function routeOf(hash: string): RouteInfo {
  const p = hash.replace(/^#\/?/, "").replace(/\/$/, "");
  const path = (ALIASES[p] ?? p) as RoutePath;
  return ROUTES.find((r) => r.path === path) ?? ROUTES[0]!;
}

export const href = (p: RoutePath) => `#/${p}`;
