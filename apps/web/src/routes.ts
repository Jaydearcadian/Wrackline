import type { IconName } from "./components/art";

/** Hash routes. Hash routing keeps the build a plain static site: it works from any host or subpath, no rewrites. */
export type RoutePath = "overview" | "release/lock" | "release/mine" | "release/find" | "freeze" | "net" | "evidence";

export interface RouteInfo { path: RoutePath; label: string; title: string; group?: "release" | "freeze" | "net"; icon: IconName; soon?: boolean }

export const ROUTES: RouteInfo[] = [
  { path: "overview", label: "Overview", title: "Overview", icon: "overview" },
  { path: "release/lock", label: "Lock a payout", title: "Lock a payout", group: "release", icon: "lock" },
  { path: "release/mine", label: "My commitments", title: "My commitments", group: "release", icon: "list" },
  { path: "release/find", label: "Find a proof", title: "Find a proof", group: "release", icon: "search" },
  { path: "freeze", label: "Status", title: "Freeze status", group: "freeze", icon: "freeze" },
  { path: "net", label: "Clearing", title: "Net: clearing", group: "net", icon: "net", soon: true },
  { path: "evidence", label: "Recorded runs", title: "Evidence", icon: "evidence" },
];

/** Old routes from the first version of the app keep working. */
const ALIASES: Record<string, RoutePath> = { monitor: "overview", release: "release/lock", "": "overview" };

export function routeOf(hash: string): RouteInfo {
  const p = hash.replace(/^#\/?/, "").replace(/\/$/, "");
  const path = (ALIASES[p] ?? p) as RoutePath;
  return ROUTES.find((r) => r.path === path) ?? ROUTES[0]!;
}

export const href = (p: RoutePath) => `#/${p}`;
