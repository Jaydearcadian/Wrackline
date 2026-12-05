import { useEffect, useId, useMemo, useRef, useState } from "react";
import { LINKS } from "../config";
import { useApp } from "../lib/context";
import { useTheme } from "../lib/theme";
import { href, ROUTES } from "../routes";
import { Icon, type IconName } from "./art";

export interface Command { id: string; label: string; hint: string; icon: IconName; run: () => void }

/** True when a key press is meant for a text field, so "/" types a slash there instead of opening the palette. */
export function typingIn(el: EventTarget | null): boolean {
  const e = el as HTMLElement | null;
  if (!e || !e.tagName) return false;
  return e.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.tagName);
}

/**
 * The command palette: navigation and actions. Opened by Cmd+K, Ctrl+K or "/" (outside text fields). A modal dialog
 * holding an ARIA 1.2 combobox over a listbox: ArrowUp/ArrowDown move the active option (aria-activedescendant), Enter
 * runs it, Escape closes and returns focus to whatever had it.
 */
export function CommandPalette(props: { open: boolean; onClose: () => void; onToggleSidebar: () => void }) {
  const { account, connect, disconnect } = useApp();
  const [theme, toggleTheme] = useTheme();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const id = useId();

  const commands = useMemo<Command[]>(() => {
    const go = (p: (typeof ROUTES)[number]["path"]) => () => { window.location.hash = href(p); };
    const list: Command[] = ROUTES.map((r) => ({ id: `go-${r.path}`, label: r.title, hint: "Go to", icon: r.icon, run: go(r.path) }));
    if (!account) {
      list.push({ id: "wallet", label: "Connect a wallet", hint: "Account", icon: "wallet", run: connect });
    } else {
      list.push({ id: "copy", label: "Copy my address", hint: "Account", icon: "copy", run: () => void navigator.clipboard?.writeText(account).catch(() => undefined) });
      list.push({ id: "signout", label: "Disconnect the wallet", hint: "Account", icon: "signout", run: () => void disconnect() });
    }
    list.push({ id: "sidebar", label: "Collapse or expand the sidebar", hint: "View", icon: "collapse", run: props.onToggleSidebar });
    list.push({ id: "theme", label: theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme", hint: "View", icon: theme === "dark" ? "sun" : "moon", run: toggleTheme });
    list.push({ id: "docs", label: "Open the docs", hint: "Link", icon: "docs", run: () => window.open(LINKS.docs, "_blank", "noopener,noreferrer") });
    list.push({ id: "landing", label: "Open the landing page", hint: "Link", icon: "external", run: () => { window.location.href = LINKS.landing; } });
    return list;
  }, [account, connect, disconnect, props.onToggleSidebar, theme, toggleTheme]);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter((c) => words.every((w) => `${c.label} ${c.hint}`.toLowerCase().includes(w)));
  }, [commands, q]);

  useEffect(() => {
    if (props.open) {
      returnTo.current = document.activeElement as HTMLElement | null;
      setQ("");
      setActive(0);
      queueMicrotask(() => inputRef.current?.focus());
    } else {
      returnTo.current?.focus?.();
    }
  }, [props.open]);
  useEffect(() => setActive(0), [q]);

  if (!props.open) return null;

  const pick = (c?: Command) => {
    if (!c) return;
    props.onClose();
    c.run();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); props.onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (shown.length ? (a + 1) % shown.length : 0)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (shown.length ? (a - 1 + shown.length) % shown.length : 0)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(Math.max(0, shown.length - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(shown[active]); }
    else if (e.key === "Tab") e.preventDefault(); // focus stays in the dialog: the input is its only stop
  };
  const listId = `${id}-list`;
  const optId = (i: number) => `${id}-opt-${i}`;

  return (
    <div className="palette-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) props.onClose(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} onKeyDown={onKey}>
        <h2 id={`${id}-title`} className="sr-only">Search and actions</h2>
        <div className="palette-input">
          <Icon name="search" size={18} />
          <input
            ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Go to a page or run an action"
            role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list" aria-label="Search pages and actions"
            aria-activedescendant={shown[active] ? optId(active) : undefined} spellCheck={false} autoComplete="off"
          />
          <kbd className="kbd">Esc</kbd>
        </div>
        <ul className="palette-list" role="listbox" id={listId} aria-label="Results">
          {shown.map((c, i) => (
            <li key={c.id} id={optId(i)} role="option" aria-selected={i === active} className={i === active ? "active" : ""}
              onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(c); }}>
              <Icon name={c.icon} size={18} /> <span className="p-label">{c.label}</span> <span className="p-hint">{c.hint}</span>
            </li>
          ))}
        </ul>
        {!shown.length && <p className="muted small palette-empty">Nothing matches “{q}”.</p>}
        <p className="sr-only" role="status" aria-live="polite">{shown.length} results</p>
      </div>
    </div>
  );
}
