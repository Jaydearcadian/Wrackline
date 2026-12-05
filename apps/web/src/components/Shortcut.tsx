import { CmdGlyph } from "./art";

/**
 * True on Apple platforms, where the palette shortcut is Command-K; elsewhere it is Ctrl-K. Reads the User-Agent Client
 * Hints platform when the browser has it, else `navigator.platform`, else the user agent. iPadOS reports "MacIntel"
 * and uses Command too.
 */
export function isApplePlatform(nav: Pick<Navigator, "platform" | "userAgent"> & { userAgentData?: { platform?: string } } | undefined = typeof navigator === "undefined" ? undefined : navigator): boolean {
  if (!nav) return false;
  const p = nav.userAgentData?.platform || nav.platform || nav.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(p);
}

/**
 * The palette shortcut as a key cap: ⌘K on Apple platforms (the ⌘ drawn, Geist has no glyph for it), "Ctrl K"
 * elsewhere. Decorative: the button it sits in carries `aria-keyshortcuts`.
 */
export function PaletteShortcut({ apple = isApplePlatform() }: { apple?: boolean }) {
  return apple
    ? <kbd className="kbd kbd-combo" aria-hidden="true" data-platform="apple"><CmdGlyph /><span>K</span></kbd>
    : <kbd className="kbd kbd-combo" aria-hidden="true" data-platform="other"><span>Ctrl</span><span>K</span></kbd>;
}
