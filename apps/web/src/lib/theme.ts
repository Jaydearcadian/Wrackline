import { useCallback, useSyncExternalStore } from "react";

/**
 * The site-wide theme, shared with the landing, the docs and the moodboard: `<html data-theme="dark|light">`, default
 * "dark", remembered in localStorage under "wl-theme". public/theme-init.js applies the stored value before the first
 * paint (an external file: the CSP forbids inline scripts); this module keeps it in step afterwards, also when another
 * tab of the site changes it.
 */
export type Theme = "dark" | "light";
export const THEME_KEY = "wl-theme";
export const DEFAULT_THEME: Theme = "dark";

const isTheme = (v: unknown): v is Theme => v === "dark" || v === "light";

/** The stored theme, or the default. Storage may be blocked (private mode, policies): then it is the default. */
export function readStoredTheme(): Theme {
  try {
    const v = window.localStorage.getItem(THEME_KEY);
    return isTheme(v) ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** The theme on the page right now (the attribute on <html>). */
export function currentTheme(): Theme {
  const v = typeof document !== "undefined" ? document.documentElement.getAttribute("data-theme") : null;
  return isTheme(v) ? v : DEFAULT_THEME;
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** Put `theme` on <html> and remember it. */
export function setTheme(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* not remembered: the page still switches */
  }
  notify();
}

function subscribe(l: () => void) {
  listeners.add(l);
  // Another tab of the site changed it: follow.
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_KEY && isTheme(e.newValue) && e.newValue !== currentTheme()) {
      document.documentElement.setAttribute("data-theme", e.newValue);
      notify();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

/** The current theme and a toggle. */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => DEFAULT_THEME);
  const toggle = useCallback(() => setTheme(currentTheme() === "dark" ? "light" : "dark"), []);
  return [theme, toggle];
}
